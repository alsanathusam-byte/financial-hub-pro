import { Router, type IRouter, type Response } from "express";
import { and, eq, ne } from "drizzle-orm";
import { db, sessionsTable, usersTable } from "@workspace/db";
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

// Simple in-memory brake on password guessing: after too many failed attempts for
// the same username from the same address, refuse further attempts for a while.
const MAX_FAILED_LOGINS = 8;
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const failedLogins = new Map<string, { count: number; firstAt: number }>();

function loginKey(ip: string | undefined, username: string): string {
  return `${ip ?? "unknown"}|${username.toLowerCase()}`;
}

function isLoginBlocked(key: string): boolean {
  const entry = failedLogins.get(key);
  if (!entry) return false;
  if (Date.now() - entry.firstAt > LOGIN_WINDOW_MS) {
    failedLogins.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILED_LOGINS;
}

function recordFailedLogin(key: string): void {
  const now = Date.now();
  const entry = failedLogins.get(key);
  if (!entry || now - entry.firstAt > LOGIN_WINDOW_MS) {
    failedLogins.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
  if (failedLogins.size > 10_000) {
    for (const [k, v] of failedLogins) {
      if (now - v.firstAt > LOGIN_WINDOW_MS) failedLogins.delete(k);
    }
  }
}

function bearerToken(header: string | undefined): string | undefined {
  return header?.startsWith("Bearer ") ? header.slice(7) : undefined;
}

router.post("/auth/login", async (req, res): Promise<void> => {
  const parsed = LoginBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const username = parsed.data.username.trim();
  const key = loginKey(req.ip, username);
  if (isLoginBlocked(key)) {
    res.status(429).json({ message: "محاولات دخول خاطئة كثيرة. انتظر ربع ساعة ثم حاول مجددًا." });
    return;
  }
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, username));
  if (!user || !user.active || !verifyPassword(parsed.data.password, user.passwordHash)) {
    recordFailedLogin(key);
    res.status(401).json({ message: "اسم المستخدم أو كلمة المرور غير صحيحة" });
    return;
  }
  failedLogins.delete(key);
  const token = await createSession(user.id);
  res.json({ token, user: await toApiUser(user) });
});

router.post("/auth/logout", requireAuth, async (req: AuthedRequest, res: Response): Promise<void> => {
  const token = bearerToken(req.headers.authorization);
  if (token) await db.delete(sessionsTable).where(eq(sessionsTable.token, token));
  res.json({ ok: true });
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
    // Sign out every other device; the device that changed the password stays signed in.
    const token = bearerToken(req.headers.authorization) ?? "";
    await db
      .delete(sessionsTable)
      .where(and(eq(sessionsTable.userId, req.user!.id), ne(sessionsTable.token, token)));
    res.json({ ok: true });
  },
);

export default router;
