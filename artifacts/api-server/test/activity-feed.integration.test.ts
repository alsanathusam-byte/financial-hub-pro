import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { inArray } from "drizzle-orm";
import app from "../src/app.ts";
import {
  db,
  logsTable,
  pool,
  sessionsTable,
  usersTable,
} from "@workspace/db";

type JsonBody = Record<string, any> | any[];

let server: Server;
let baseUrl: string;
let managerId: number;
let accountantId: number;
let managerToken: string;
let accountantToken: string;

async function requestAs(token: string, path: string): Promise<{
  status: number;
  body: JsonBody | null;
}> {
  const response = await fetch(`${baseUrl}${path}`, {
    headers: { authorization: `Bearer ${token}` },
  });
  const text = await response.text();
  return {
    status: response.status,
    body: text ? JSON.parse(text) as JsonBody : null,
  };
}

describe("manager activity feed", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `activity-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Activity manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [accountant] = await db.insert(usersTable).values({
      username: `activity-accountant-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Activity accountant",
      role: "accountant",
      active: true,
    }).returning({ id: usersTable.id });
    accountantId = accountant!.id;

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
    if (server) {
      server.close();
      await once(server, "close");
    }
    await db.delete(logsTable).where(inArray(logsTable.userId, [managerId, accountantId]));
    await db.delete(sessionsTable).where(inArray(sessionsTable.userId, [managerId, accountantId]));
    await db.delete(usersTable).where(inArray(usersTable.id, [managerId, accountantId]));
    await pool.end();
  });

  test("is manager-only, skips the initial history, and returns only create/update events", async () => {
    assert.equal((await requestAs("", "/api/activity-feed")).status, 401);
    assert.equal((await requestAs(accountantToken, "/api/activity-feed")).status, 403);

    const initial = await requestAs(managerToken, "/api/activity-feed");
    assert.equal(initial.status, 200);
    assert.deepEqual((initial.body as any).events, []);
    const baselineCursor = (initial.body as any).cursor as number;

    await db.insert(logsTable).values([
      {
        userId: accountantId,
        action: "create",
        entityType: "project",
        entityId: 901,
        description: "إنشاء مشروع للاختبار",
      },
      {
        userId: accountantId,
        action: "delete",
        entityType: "project",
        entityId: 902,
        description: "حذف مشروع للاختبار",
      },
      {
        userId: managerId,
        action: "update",
        entityType: "project",
        entityId: 903,
        description: "تعديل مشروع للاختبار",
      },
    ]);

    const feed = await requestAs(
      managerToken,
      `/api/activity-feed?afterId=${baselineCursor}&limit=100`,
    );
    assert.equal(feed.status, 200);
    const events = (feed.body as any).events as Array<Record<string, any>>;
    assert.equal(events.some((event) => event.action === "delete"), false);
    assert.equal(events.some((event) => event.description === "إنشاء مشروع للاختبار"), true);
    assert.equal(events.some((event) => event.description === "تعديل مشروع للاختبار"), true);
    assert.equal(events.every((event) => event.userName.length > 0), true);
    assert.equal((feed.body as any).cursor >= baselineCursor, true);

    const repeated = await requestAs(
      managerToken,
      `/api/activity-feed?afterId=${(feed.body as any).cursor}&limit=100`,
    );
    assert.equal(repeated.status, 200);
    const repeatedEvents = (repeated.body as any).events as Array<Record<string, any>>;
    assert.equal(
      repeatedEvents.some((event) => event.description === "إنشاء مشروع للاختبار" ||
        event.description === "تعديل مشروع للاختبار"),
      false,
    );

    assert.equal((await requestAs(managerToken, "/api/activity-feed?afterId=-1")).status, 400);
    assert.equal((await requestAs(managerToken, "/api/activity-feed?limit=101")).status, 400);
  });
});