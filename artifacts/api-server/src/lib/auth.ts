import { randomBytes } from "crypto";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import type { NextFunction, Request, Response } from "express";
import { db, sessionsTable, usersTable, userProjectsTable, type User } from "@workspace/db";

export interface AuthedRequest extends Request {
  user?: User;
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string): boolean {
  return bcrypt.compareSync(password, hash);
}

export async function createSession(userId: number): Promise<string> {
  const token = randomBytes(32).toString("hex");
  await db.insert(sessionsTable).values({ token, userId });
  return token;
}

export async function requireAuth(
  req: AuthedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  const header = req.headers.authorization;
  const token = header?.startsWith("Bearer ") ? header.slice(7) : undefined;
  if (!token) {
    res.status(401).json({ message: "غير مصرح" });
    return;
  }
  const [session] = await db
    .select()
    .from(sessionsTable)
    .where(eq(sessionsTable.token, token));
  if (!session) {
    res.status(401).json({ message: "انتهت الجلسة، سجل الدخول مجدداً" });
    return;
  }
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.id, session.userId));
  if (!user || !user.active) {
    res.status(401).json({ message: "الحساب غير مفعل" });
    return;
  }
  req.user = user;
  next();
}

export function requireRole(...roles: string[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    if (!req.user || !roles.includes(req.user.role)) {
      res.status(403).json({ message: "لا تملك صلاحية لهذه العملية" });
      return;
    }
    next();
  };
}

export async function getUserProjectIds(userId: number): Promise<number[]> {
  const rows = await db
    .select()
    .from(userProjectsTable)
    .where(eq(userProjectsTable.userId, userId));
  return rows.map((r) => r.projectId);
}

export async function toApiUser(user: User): Promise<{
  id: number;
  username: string;
  name: string;
  role: string;
  projectIds: number[];
  profitMargin: number;
  supplierId: number | null;
  active: boolean;
  createdAt: string;
}> {
  const projectIds = await getUserProjectIds(user.id);
  return {
    id: user.id,
    username: user.username,
    name: user.name,
    role: user.role,
    projectIds,
    profitMargin: Number(user.profitMargin ?? 0),
    supplierId: user.supplierId ?? null,
    active: user.active,
    createdAt: user.createdAt.toISOString(),
  };
}

export async function seedManager(): Promise<void> {
  const [existing] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.role, "manager"));
  if (existing) return;
  await db.insert(usersTable).values({
    username: "075461647",
    passwordHash: hashPassword("075461647"),
    name: "المدير",
    role: "manager",
    active: true,
  });
}
