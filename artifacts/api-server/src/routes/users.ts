import { Router, type IRouter, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable, userProjectsTable } from "@workspace/db";
import { CreateUserBody, UpdateUserBody } from "@workspace/api-zod";
import { hashPassword, requireAuth, requireRole, toApiUser, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";

const router: IRouter = Router();

// GET /users: managers + accountants can read the user list
router.get("/users", requireAuth, requireRole("manager", "accountant"), async (_req: AuthedRequest, res: Response): Promise<void> => {
  const users = await db.select().from(usersTable).orderBy(usersTable.id);
  res.json(await Promise.all(users.map(toApiUser)));
});

router.post("/users", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateUserBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة — كلمة المرور 6 خانات على الأقل" });
    return;
  }
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, parsed.data.username.trim()));
  if (existing) {
    res.status(400).json({ message: "اسم المستخدم موجود مسبقاً" });
    return;
  }
  const [user] = await db
    .insert(usersTable)
    .values({
      username: parsed.data.username.trim(),
      passwordHash: hashPassword(parsed.data.password),
      name: parsed.data.name,
      role: parsed.data.role,
      active: true,
    })
    .returning();
  if (parsed.data.projectIds?.length) {
    await db
      .insert(userProjectsTable)
      .values(parsed.data.projectIds.map((projectId) => ({ userId: user!.id, projectId })));
  }
  await addLog(req.user!.id, "create", "user", user!.id, `إضافة مستخدم: ${user!.name}`);
  res.status(201).json(await toApiUser(user!));
});

router.patch("/users/:id", requireAuth, requireRole("manager"), async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateUserBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const { password, projectIds, ...rest } = parsed.data;
  const update: Record<string, unknown> = { ...rest };
  if (password) update["passwordHash"] = hashPassword(password);

  let user: typeof usersTable.$inferSelect | undefined;
  if (Object.keys(update).length > 0) {
    // There are user-table fields to update
    const [updated] = await db.update(usersTable).set(update).where(eq(usersTable.id, id)).returning();
    user = updated;
  } else {
    // Only projectIds was sent — fetch existing user without touching usersTable
    const [existing] = await db.select().from(usersTable).where(eq(usersTable.id, id));
    user = existing;
  }

  if (!user) {
    res.status(404).json({ message: "المستخدم غير موجود" });
    return;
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

router.delete("/users/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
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
