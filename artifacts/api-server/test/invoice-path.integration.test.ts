import assert from "node:assert/strict";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { and, eq } from "drizzle-orm";
import app from "../src/app.ts";
import {
  costsTable,
  db,
  logsTable,
  pool,
  projectsTable,
  sessionsTable,
  usersTable,
} from "@workspace/db";
import { ai } from "@workspace/integrations-gemini-ai";

type JsonRecord = Record<string, any>;

const singleImage = "c2luZ2xlLWltYWdl";
const missingTotalImage = "bWlzc2luZy10b3RhbA==";
const firstMultiImage = "bXVsdGktb25l";
const secondMultiImage = "bXVsdGktdHdv";

let server: Server;
let baseUrl: string;
let authToken: string;
let testUserId: number;
let testProjectId: number;
let originalGenerateContent: typeof ai.models.generateContent;

async function jsonRequest(path: string, init: RequestInit = {}): Promise<{
  status: number;
  body: JsonRecord;
}> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${authToken}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  return {
    status: response.status,
    body: await response.json() as JsonRecord,
  };
}

function setGeminiResponse(
  responseForImage: (imageBase64: string) => JsonRecord,
): void {
  originalGenerateContent = ai.models.generateContent;
  ai.models.generateContent = (async (request: Parameters<typeof originalGenerateContent>[0]) => {
    const parts = request.contents?.[0]?.parts ?? [];
    const imagePart = parts.find((part) => "inlineData" in part);
    const imageBase64 = imagePart && "inlineData" in imagePart
      ? imagePart.inlineData?.data ?? ""
      : "";
    return {
      text: JSON.stringify(responseForImage(imageBase64)),
    } as Awaited<ReturnType<typeof originalGenerateContent>>;
  }) as typeof ai.models.generateContent;
}

function restoreGemini(): void {
  ai.models.generateContent = originalGenerateContent;
}

describe("invoice analysis and persistence paths", () => {
  before(async () => {
    const [user] = await db.insert(usersTable).values({
      username: `invoice-test-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Invoice integration test",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    testUserId = user!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Invoice integration test ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    testProjectId = project!.id;

    authToken = randomUUID();
    await db.insert(sessionsTable).values({
      token: authToken,
      userId: testUserId,
    });

    server = createServer(app);
    server.listen(0, "127.0.0.1");
    await once(server, "listening");
    const address = server.address();
    assert(address && typeof address !== "string");
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    restoreGemini();
    if (server) {
      server.close();
      await once(server, "close");
    }
    await db.delete(costsTable).where(eq(costsTable.createdBy, testUserId));
    await db.delete(logsTable).where(eq(logsTable.userId, testUserId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, testUserId));
    await db.delete(usersTable).where(eq(usersTable.id, testUserId));
    await db.delete(projectsTable).where(eq(projectsTable.id, testProjectId));
    await pool.end();
  });

  test("preserves a printed line total when it differs from quantity times unit price", async () => {
    setGeminiResponse((imageBase64) => {
      assert.equal(imageBase64, singleImage);
      return {
        invoices: [{
          imageIndex: 0,
          invoiceTotal: 25,
          items: [{
            itemName: "حديد",
            quantity: 2,
            unitPrice: 5,
            totalPrice: 15,
          }],
        }],
      };
    });

    const analysis = await jsonRequest("/api/uploads/invoice/analyze", {
      method: "POST",
      body: JSON.stringify({
        images: [{ imageBase64: singleImage, mimeType: "image/png" }],
      }),
    });
    assert.equal(analysis.status, 200);
    const analyzedItem = analysis.body.invoiceGroups[0].items[0];
    assert.deepEqual(
      {
        totalPrice: analyzedItem.totalPrice,
        printedTotal: analyzedItem.printedTotal,
        calculatedTotal: analyzedItem.calculatedTotal,
        difference: analyzedItem.difference,
        hasMismatch: analyzedItem.hasMismatch,
      },
      {
        totalPrice: 10,
        printedTotal: 15,
        calculatedTotal: 10,
        difference: 5,
        hasMismatch: true,
      },
    );

    const saved = await jsonRequest("/api/costs", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-07",
        projectId: testProjectId,
        amount: 999,
        description: "Invoice mismatch test",
        category: "materials",
        invoiceGroups: [{
          invoiceIndex: 0,
          invoicePhotoUrl: "/api/objects/invoices/printed-total.png",
          invoiceTotal: 25,
          items: [analyzedItem],
          subtotal: 10,
        }],
      }),
    });
    assert.equal(saved.status, 201);
    assert.equal(saved.body.amount, 10);
    const savedItem = saved.body.invoiceGroups[0].items[0];
    assert.equal(savedItem.totalPrice, 10);
    assert.equal(savedItem.printedTotal, 15);
    assert.equal(savedItem.calculatedTotal, 10);
    assert.equal(savedItem.difference, 5);

    const [row] = await db
      .select({ invoiceGroups: costsTable.invoiceGroups })
      .from(costsTable)
      .where(eq(costsTable.id, saved.body.id));
    const storedGroup = JSON.parse(row!.invoiceGroups!);
    assert.equal(storedGroup.invoiceGroups[0].items[0].totalPrice, 10);
    assert.equal(storedGroup.invoiceGroups[0].items[0].printedTotal, 15);
  });

  test("keeps the line total empty when the invoice has no readable amount", async () => {
    setGeminiResponse((imageBase64) => {
      assert.equal(imageBase64, missingTotalImage);
      return {
        invoices: [{
          imageIndex: 0,
          invoiceTotal: null,
          items: [{
            itemName: "بند غير واضح",
            quantity: null,
            unitPrice: null,
            totalPrice: null,
          }],
        }],
      };
    });

    const analysis = await jsonRequest("/api/uploads/invoice/analyze", {
      method: "POST",
      body: JSON.stringify({
        images: [{ imageBase64: missingTotalImage, mimeType: "image/jpeg" }],
      }),
    });
    assert.equal(analysis.status, 200);
    const item = analysis.body.invoiceGroups[0].items[0];
    assert.equal(item.totalPrice, null);
    assert.equal(item.printedTotal, null);
    assert.equal(item.calculatedTotal, null);
    assert.equal(item.difference, null);
    assert.equal(item.hasMismatch, false);
    assert.equal(analysis.body.invoiceGroups[0].invoiceTotal, null);
  });

  test("keeps legacy single-photo items and maps every multi-photo item to its group", async () => {
    setGeminiResponse((imageBase64) => {
      if (imageBase64 === firstMultiImage) {
        return {
          invoices: [{
            imageIndex: 0,
            invoiceTotal: 6,
            items: [{
              itemName: "رمل",
              quantity: 1,
              unitPrice: 6,
              totalPrice: 6,
            }],
          }],
        };
      }
      assert.equal(imageBase64, secondMultiImage);
      return {
        invoices: [{
          imageIndex: 0,
          invoiceTotal: 8,
          items: [{
            itemName: "حصى",
            quantity: 2,
            unitPrice: 4,
            totalPrice: 8,
          }],
        }],
      };
    });

    const analysis = await jsonRequest("/api/uploads/invoice/analyze", {
      method: "POST",
      body: JSON.stringify({
        images: [
          { imageBase64: firstMultiImage, mimeType: "image/png" },
          { imageBase64: secondMultiImage, mimeType: "image/png" },
        ],
      }),
    });
    assert.equal(analysis.status, 200);
    assert.deepEqual(
      analysis.body.invoiceGroups.map((group: JsonRecord) => ({
        invoiceIndex: group.invoiceIndex,
        invoiceTotal: group.invoiceTotal,
        itemName: group.items[0].itemName,
      })),
      [
        { invoiceIndex: 0, invoiceTotal: 6, itemName: "رمل" },
        { invoiceIndex: 1, invoiceTotal: 8, itemName: "حصى" },
      ],
    );

    const legacy = await jsonRequest("/api/costs", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-07",
        projectId: testProjectId,
        amount: 6,
        description: "Legacy invoice photo",
        category: "materials",
        invoicePhotoUrl: "/api/objects/invoices/legacy.png",
        items: [{
          itemName: "رمل",
          quantity: 1,
          unitPrice: 6,
          totalPrice: 6,
        }],
      }),
    });
    assert.equal(legacy.status, 201);
    assert.equal(legacy.body.invoiceGroups[0].invoicePhotoUrl, "/api/objects/invoices/legacy.png");
    assert.equal(legacy.body.invoiceGroups[0].items[0].itemName, "رمل");

    const multi = await jsonRequest("/api/costs", {
      method: "POST",
      body: JSON.stringify({
        date: "2026-09-07",
        projectId: testProjectId,
        amount: 14,
        description: "Multiple invoice photos",
        category: "materials",
        invoicePhotoUrls: [
          "/api/objects/invoices/first.png",
          "/api/objects/invoices/second.png",
        ],
        invoiceGroups: analysis.body.invoiceGroups.map((group: JsonRecord) => ({
          ...group,
          invoicePhotoUrl: group.invoiceIndex === 0
            ? "/api/objects/invoices/first.png"
            : "/api/objects/invoices/second.png",
          subtotal: group.items.reduce(
            (sum: number, item: JsonRecord) => sum + (item.totalPrice ?? 0),
            0,
          ),
        })),
      }),
    });
    assert.equal(multi.status, 201);
    assert.deepEqual(
      multi.body.invoiceGroups.map((group: JsonRecord) => ({
        invoiceIndex: group.invoiceIndex,
        invoicePhotoUrl: group.invoicePhotoUrl,
        itemName: group.items[0].itemName,
      })),
      [
        {
          invoiceIndex: 0,
          invoicePhotoUrl: "/api/objects/invoices/first.png",
          itemName: "رمل",
        },
        {
          invoiceIndex: 1,
          invoicePhotoUrl: "/api/objects/invoices/second.png",
          itemName: "حصى",
        },
      ],
    );
  });
});