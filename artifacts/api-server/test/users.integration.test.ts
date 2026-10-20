import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { inArray } from "drizzle-orm";
import app from "../src/app.ts";
import { verifyPassword } from "../src/lib/auth.ts";
import { db, logsTable, pool, sessionsTable, usersTable } from "@workspace/db";

let server: Server;
let baseUrl: string;
let managerId = 0;
let userId = 0;
let otherUserId = 0;
let managerToken: string;

async function patchUser(id: number, data: Record<string, unknown>) {
  const response = await fetch(`${baseUrl}/api/users/${id}`, {
    method: "PATCH",
    headers: {
      authorization: `Bearer ${managerToken}`,
      "content-type": "application/json",
    },
    body: JSON.stringify(data),
  });
  return { status: response.status, body: await response.json() as Record<string, any> };
}

describe("manager user updates", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `users-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "User update manager test",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [user] = await db.insert(usersTable).values({
      username: `users-target-${randomUUID()}`,
      passwordHash: "original-hash",
      name: "Original user",
      role: "owner",
      active: true,
    }).returning({ id: usersTable.id });
    userId = user!.id;

    const [otherUser] = await db.insert(usersTable).values({
      username: `users-existing-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Existing username",
      role: "accountant",
      active: true,
    }).returning({ id: usersTable.id });
    otherUserId = otherUser!.id;

    managerToken = randomUUID();
    await db.insert(sessionsTable).values({ token: managerToken, userId: managerId });

    server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    if (server?.listening) {
      server.close();
      await once(server, "close");
    }
    const userIds = [managerId, userId, otherUserId];
    await db.delete(logsTable).where(inArray(logsTable.userId, userIds));
    await db.delete(sessionsTable).where(inArray(sessionsTable.userId, userIds));
    await db.delete(usersTable).where(inArray(usersTable.id, userIds));
    await pool.end();
  });

  test("returns a clear conflict for a taken username and saves valid username/password edits", async () => {
    const [targetBefore] = await db.select().from(usersTable).where(inArray(usersTable.id, [userId]));
    const [otherUser] = await db.select().from(usersTable).where(inArray(usersTable.id, [otherUserId]));
    assert(targetBefore && otherUser);

    const conflict = await patchUser(userId, {
      username: otherUser.username,
      password: "new-password",
      name: "Should not be saved",
    });
    assert.equal(conflict.status, 409);
    assert.equal(conflict.body.message, "اسم المستخدم مستخدم بالفعل، اختر اسمًا آخر");

    const [unchanged] = await db.select().from(usersTable).where(inArray(usersTable.id, [userId]));
    assert.equal(unchanged?.username, targetBefore.username);
    assert.equal(unchanged?.name, targetBefore.name);
    assert.equal(unchanged?.passwordHash, targetBefore.passwordHash);

    const successful = await patchUser(userId, {
      username: `users-renamed-${randomUUID()}`,
      password: "new-password",
      name: "Updated user",
      profitMargin: 20,
    });
    assert.equal(successful.status, 200);
    assert.equal(successful.body.username.startsWith("users-renamed-"), true);
    assert.equal(successful.body.name, "Updated user");
    assert.equal(successful.body.profitMargin, 20);

    const [updated] = await db.select().from(usersTable).where(inArray(usersTable.id, [userId]));
    assert(updated);
    assert.equal(verifyPassword("new-password", updated.passwordHash), true);
  });
});
