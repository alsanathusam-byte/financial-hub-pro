import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import { hashPassword } from "../src/lib/auth.ts";
import { db, logsTable, pool, projectsTable, sessionsTable, userProjectsTable, usersTable } from "@workspace/db";

let server: Server;
let baseUrl: string;
const userIds: number[] = [];
let projectId = 0;
let managerToken = "";
let supplierToken = "";
let accountantId = 0;
let accountantUsername = "";

async function call(path: string, init: { method?: string; token?: string; body?: unknown } = {}) {
  const response = await fetch(`${baseUrl}/api${path}`, {
    method: init.method ?? "GET",
    headers: {
      ...(init.token ? { authorization: `Bearer ${init.token}` } : {}),
      "content-type": "application/json",
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
  });
  return { status: response.status, body: await response.json() as any };
}

async function makeUser(role: string, password = "not-used") {
  const username = `sv-${role}-${randomUUID()}`;
  const [user] = await db.insert(usersTable).values({
    username,
    passwordHash: hashPassword(password),
    name: `sessions ${role}`,
    role,
    active: true,
  }).returning({ id: usersTable.id });
  userIds.push(user!.id);
  const token = randomUUID();
  await db.insert(sessionsTable).values({ token, userId: user!.id });
  return { id: user!.id, username, token };
}

describe("sessions, project visibility and voice transcription guards", () => {
  before(async () => {
    managerToken = (await makeUser("manager")).token;
    supplierToken = (await makeUser("supplier")).token;
    const accountant = await makeUser("accountant", "secret-123");
    accountantId = accountant.id;
    accountantUsername = accountant.username;
    const [project] = await db.insert(projectsTable).values({ name: `sv-project-${randomUUID()}` }).returning({ id: projectsTable.id });
    projectId = project!.id;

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
    await db.delete(userProjectsTable).where(inArray(userProjectsTable.userId, userIds));
    await db.delete(logsTable).where(inArray(logsTable.userId, userIds));
    await db.delete(sessionsTable).where(inArray(sessionsTable.userId, userIds));
    await db.delete(usersTable).where(inArray(usersTable.id, userIds));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("suppliers do not see projects they are not linked to", async () => {
    const managerView = await call("/projects", { token: managerToken });
    assert.ok(managerView.body.some((project: { id: number }) => project.id === projectId));
    const supplierView = await call("/projects", { token: supplierToken });
    assert.equal(supplierView.status, 200);
    assert.ok(!supplierView.body.some((project: { id: number }) => project.id === projectId));
  });

  test("logout ends the session on the server", async () => {
    const login = await call("/auth/login", { method: "POST", body: { username: accountantUsername, password: "secret-123" } });
    assert.equal(login.status, 200);
    const token = login.body.token as string;
    assert.equal((await call("/auth/me", { token })).status, 200);
    assert.equal((await call("/auth/logout", { method: "POST", token })).status, 200);
    assert.equal((await call("/auth/me", { token })).status, 401);
  });

  test("changing a password signs out other devices but keeps the current one", async () => {
    const first = (await call("/auth/login", { method: "POST", body: { username: accountantUsername, password: "secret-123" } })).body.token as string;
    const second = (await call("/auth/login", { method: "POST", body: { username: accountantUsername, password: "secret-123" } })).body.token as string;
    const changed = await call("/auth/change-password", {
      method: "POST",
      token: first,
      body: { currentPassword: "secret-123", newPassword: "secret-456" },
    });
    assert.equal(changed.status, 200);
    assert.equal((await call("/auth/me", { token: first })).status, 200);
    assert.equal((await call("/auth/me", { token: second })).status, 401);
  });

  test("a manager password reset signs the user out everywhere", async () => {
    const token = (await call("/auth/login", { method: "POST", body: { username: accountantUsername, password: "secret-456" } })).body.token as string;
    const reset = await call(`/users/${accountantId}`, { method: "PATCH", token: managerToken, body: { password: "secret-789" } });
    assert.equal(reset.status, 200);
    assert.equal((await call("/auth/me", { token })).status, 401);
  });

  test("repeated wrong passwords are refused for a while", async () => {
    let last = 0;
    for (let attempt = 0; attempt < 9; attempt += 1) {
      last = (await call("/auth/login", { method: "POST", body: { username: accountantUsername, password: "wrong-pass" } })).status;
    }
    assert.equal(last, 429);
    const correct = await call("/auth/login", { method: "POST", body: { username: accountantUsername, password: "secret-789" } });
    assert.equal(correct.status, 429);
  });

  test("voice transcription is for managers and validates the audio", async () => {
    const audio = Buffer.alloc(1000, 1).toString("base64");
    const notManager = await call("/assistant/transcribe", {
      method: "POST",
      token: supplierToken,
      body: { audioBase64: audio, mimeType: "audio/m4a" },
    });
    assert.equal(notManager.status, 403);
    const badType = await call("/assistant/transcribe", {
      method: "POST",
      token: managerToken,
      body: { audioBase64: audio, mimeType: "video/mp4" },
    });
    assert.equal(badType.status, 400);
    const tooShort = await call("/assistant/transcribe", {
      method: "POST",
      token: managerToken,
      body: { audioBase64: "AAAA", mimeType: "audio/m4a" },
    });
    assert.equal(tooShort.status, 400);
  });
});
