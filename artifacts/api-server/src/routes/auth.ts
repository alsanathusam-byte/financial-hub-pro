import { Router, type IRouter, type Response } from "express";
import { eq } from "drizzle-orm";
import { db, usersTable } from "@workspace/db";
import { LoginBody, ChangePasswordBody } from "@workspace/api-zod";
import {
  createSession,
  hashPassword,
  requireAuth,
  toApiUser,
  verifyPassword,
  type AuthedRequest,
} from "../lib/auth";

const router: IRouter = Router();

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, parsed.data.username.trim()));
  if (!user || !user.active || !verifyPassword(parsed.data.password, user.passwordHash)) {
    res.status(401).json({ message: "اسم المستخدم أو كلمة المرور غير صحيحة" });
    return;
  }
  const token = await createSession(user.id);
  res.json({ token, user: await toApiUser(user) });
});

router.get("/auth/me", requireAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  res.json(await toApiUser(req.user!));
});

router.post(
  "/auth/change-password",
  requireAuth,
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = ChangePasswordBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "كلمة المرور الجديدة يجب أن تكون 6 خانات على الأقل" });
      return;
    }
    if (!verifyPassword(parsed.data.currentPassword, req.user!.passwordHash)) {
      res.status(400).json({ message: "كلمة المرور الحالية غير صحيحة" });
      return;
    }
    await db
      .update(usersTable)
      .set({ passwordHash: hashPassword(parsed.data.newPassword) })
      .where(eq(usersTable.id, req.user!.id));
    res.json({ ok: true });
  },
);

export default router;
