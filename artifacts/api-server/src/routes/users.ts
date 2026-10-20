import { Router, type IRouter, type Response } from "express";
import { and, eq, ne } from "drizzle-orm";
import { db, usersTable, userProjectsTable } from "@workspace/db";
import { CreateUserBody, UpdateUserBody } from "@workspace/api-zod";
import { hashPassword, requireAuth, requireRole, toApiUser, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();

function isUniqueConstraintViolation(error: unknown): boolean {
  let current = error;
  while (current && typeof current === "object") {
    if ("code" in current && current.code === "23505") return true;
    current = "cause" in current ? current.cause : undefined;
  }
  return false;
}

// GET /users: managers + accountants can read the user list
router.get("/users", requireAuth, requireRole("manager", "accountant"), async (_req: AuthedRequest, res: Response): Promise<void> => {
  const users = await db.select().from(usersTable)
    .where(ne(usersTable.role, "supplier"))
    .orderBy(usersTable.id);
  res.json(await Promise.all(users.map(toApiUser)));
});

router.post("/users", requireAuth, requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة — كلمة المرور 6 خانات على الأقل" });
    return;
  }
  const username = parsed.data.username.trim();
  const name = parsed.data.name.trim();
  if (!username || !name) {
    res.status(400).json({ message: "الاسم واسم المستخدم مطلوبان" });
    return;
  }
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, username));
  if (existing) {
    res.status(400).json({ message: "اسم المستخدم موجود مسبقاً" });
    return;
  }

  const user = await db.transaction(async (tx) => {
    // Read the inserted row back by its unique username instead of relying on
    // INSERT ... RETURNING, which was yielding no row in the failing runtime.
    await tx.insert(usersTable).values({
      username,
      passwordHash: hashPassword(parsed.data.password),
      name,
      role: parsed.data.role,
      profitMargin: parsed.data.role === "owner" ? String(parsed.data.profitMargin ?? 0) : "0",
      active: true,
    });

    const [createdUser] = await tx
      .select()
      .from(usersTable)
      .where(eq(usersTable.username, username));

    if (!createdUser) {
      throw new Error("تعذر قراءة المستخدم بعد حفظه");
    }

    if (parsed.data.projectIds?.length) {
      await tx
        .insert(userProjectsTable)
        .values(parsed.data.projectIds.map((projectId) => ({ userId: createdUser.id, projectId })));
    }

    return createdUser;
  });

  await addLog(req.user!.id, "create", "user", user.id, `إضافة مستخدم: ${user.name}`);
  res.status(201).json(await toApiUser(user));
});

router.patch("/users/:id", requireAuth, requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateUserBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const [existingUser] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!existingUser) {
    res.status(404).json({ message: "المستخدم غير موجود" });
    return;
  }
  if (existingUser.role === "supplier") {
    res.status(403).json({ message: "تُدار حسابات الموردين من شاشة المورد المرتبط" });
    return;
  }
  const { password, projectIds, profitMargin, ...rest } = parsed.data;
  const username = rest.username?.trim();
  if (username !== undefined && !username) {
    res.status(400).json({ message: "اسم المستخدم مطلوب" });
    return;
  }
  if (username !== undefined) {
    const [usernameOwner] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(eq(usersTable.username, username), ne(usersTable.id, id)));
    if (usernameOwner) {
      res.status(409).json({ message: "اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر" });
      return;
    }
  }

  const update: Record<string, unknown> = {
    ...rest,
    ...(username !== undefined ? { username } : {}),
  };
  if (password) update["passwordHash"] = hashPassword(password);
  if (rest.role !== undefined || profitMargin !== undefined) {
    const role = rest.role ?? existingUser.role;
    update["profitMargin"] = role === "owner"
      ? String(profitMargin ?? existingUser.profitMargin ?? 0)
      : "0";
  }

  let user: typeof usersTable.$inferSelect | undefined;
  if (Object.keys(update).length > 0) {
    try {
      const [updated] = await db.update(usersTable).set(update).where(eq(usersTable.id, id)).returning();
      user = updated;
    } catch (error) {
      // The pre-check provides a friendly error; this also handles simultaneous
      // edits that race between the check and the unique database constraint.
      if (username !== undefined && isUniqueConstraintViolation(error)) {
        res.status(409).json({ message: "اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر" });
        return;
      }
      throw error;
    }
  } else {
    // Only projectIds was sent — fetch existing user without touching usersTable
    const [existing] = await db.select().from(usersTable).where(eq(usersTable.id, id));
    user = existing;
  }

  if (projectIds) {
    await db.delete(userProjectsTable).where(eq(userProjectsTable.userId, id));
    if (projectIds.length) {
      await db
        .insert(userProjectsTable)
        .values(projectIds.map((projectId) => ({ userId: id, projectId })));
    }
  }
  await addLog(req.user!.id, "update", "user", id, `تعديل مستخدم: ${user.name}`);
  res.json(await toApiUser(user));
});

router.delete("/users/:id", requireAuth, requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [existingUser] = await db.select().from(usersTable).where(eq(usersTable.id, id));
  if (!existingUser) {
    res.status(404).json({ message: "المستخدم غير موجود" });
    return;
  }
  if (existingUser.role === "supplier") {
    res.status(403).json({ message: "تُدار حسابات الموردين من شاشة المورد المرتبط" });
    return;
  }
  const [user] = await db
    .update(usersTable)
    .set({ active: false })
    .where(eq(usersTable.id, id))
    .returning();
  if (!user) {
    res.status(404).json({ message: "المستخدم غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "user", id, `تعطيل مستخدم: ${user.name}`);
  res.json({ ok: true });
});

export default router;
