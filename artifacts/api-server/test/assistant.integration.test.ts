import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import { db, pool, projectsTable, sessionsTable, usersTable } from "@workspace/db";
import app from "../src/app.ts";

let server: Server;
let baseUrl: string;
let managerId = 0;
let accountantId = 0;
let projectId = 0;
let managerToken = "";
let accountantToken = "";

async function request(path: string, token: string, body?: unknown) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  let payload: Record<string, unknown>;
  try {
    payload = await response.json() as Record<string, unknown>;
  } catch {
    payload = {};
  }
  return { status: response.status, body: payload };
}

describe("manager Claude cost assistant", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `assistant-manager-${randomUUID()}`,
      passwordHash: "test-hash",
      name: "Assistant test manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [accountant] = await db.insert(usersTable).values({
      username: `assistant-accountant-${randomUUID()}`,
      passwordHash: "test-hash",
      name: "Assistant test accountant",
      role: "accountant",
      active: true,
    }).returning({ id: usersTable.id });
    accountantId = accountant!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Assistant test project ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;

    managerToken = randomUUID();
    accountantToken = randomUUID();
    await db.insert(sessionsTable).values([
      { token: managerToken, userId: managerId },
      { token: accountantToken, userId: accountantId },
    ]);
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
    if (managerId || accountantId) {
      await db.delete(sessionsTable).where(inArray(sessionsTable.token, [managerToken, accountantToken]));
      const ids = [managerId, accountantId].filter((id) => id > 0);
      if (ids.length) await db.delete(usersTable).where(inArray(usersTable.id, ids));
    }
    if (projectId) await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("restricts Claude interpretation to managers and rejects invalid projects before any model call", async () => {
    const anonymousAttempt = await request("/api/assistant/cost-action", "", {
      projectId,
      message: "أضف مصروفًا",
    });
    assert.equal(anonymousAttempt.status, 401);

    const accountantAttempt = await request("/api/assistant/cost-action", accountantToken, {
      projectId,
      message: "أضف مصروفًا",
    });
    assert.equal(accountantAttempt.status, 403);

    const missingProject = await request("/api/assistant/cost-action", managerToken, {
      projectId: 2_147_483_647,
      message: "أضف مصروفًا",
    });
    assert.equal(missingProject.status, 404);

    const invalidBody = await request("/api/assistant/cost-action", managerToken, {
      projectId,
      message: "أ",
    });
    assert.equal(invalidBody.status, 400);
  });
});
