import assert from "node:assert/strict";
import { once } from "node:events";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import ExcelJS from "exceljs";
import { eq, inArray } from "drizzle-orm";
import app from "../src/app.ts";
import {
  craftsmenTable,
  costsTable,
  db,
  formworkEntriesTable,
  logsTable,
  pool,
  pourEntriesTable,
  projectsTable,
  sessionsTable,
  supplierPaymentsTable,
  suppliersTable,
  userProjectsTable,
  usersTable,
} from "@workspace/db";

const execFileAsync = promisify(execFile);

type JsonRecord = Record<string, any>;

let server: Server;
let baseUrl: string;
let authToken: string;
let ownerAuthToken: string;
let managerId: number;
let ownerId: number;
let projectId: number;
let craftsmanId: number;
let supplierId: number;
let costIds: number[] = [];

async function jsonRequest(pathname: string, init: RequestInit = {}, token = authToken): Promise<{
  status: number;
  body: JsonRecord;
}> {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${pathname}`, { ...init, headers });
  return {
    status: response.status,
    body: await response.json() as JsonRecord,
  };
}

async function downloadExport(
  reportType: "owner_costs" | "project" | "project_costs",
  format: "pdf" | "xlsx",
  token = authToken,
): Promise<Buffer> {
  const response = await jsonRequest("/api/reports/export", {
    method: "POST",
    body: JSON.stringify({
      reportType,
      projectId,
      format,
    }),
  }, token);
  assert.equal(response.status, 200);
  assert.equal(typeof response.body.url, "string");
  const fileResponse = await fetch(response.body.url);
  assert.equal(fileResponse.status, 200);
  return Buffer.from(await fileResponse.arrayBuffer());
}

async function extractPdfText(pdf: Buffer): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "project-costs-export-"));
  const pdfPath = path.join(directory, "report.pdf");
  try {
    await writeFile(pdfPath, pdf);
    const result = await execFileAsync("pdftotext", [pdfPath, "-"]);
    return result.stdout;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

function findRowContaining(
  sheet: ExcelJS.Worksheet,
  value: string,
  predicate: (row: ExcelJS.Row) => boolean = () => true,
): ExcelJS.Row {
  const row = sheet.getRows(1, sheet.rowCount)?.find((candidate) =>
    candidate.values.some((cell) => typeof cell === "string" && cell.includes(value)) && predicate(candidate),
  );
  assert(row, `Expected a row containing ${value}`);
  return row;
}

function findNumericAmountRow(sheet: ExcelJS.Worksheet, value: string): ExcelJS.Row {
  return findRowContaining(sheet, value, (row) =>
    typeof row.getCell(4).value === "number",
  );
}

describe("project costs export", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `export-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Export manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;
    const [owner] = await db.insert(usersTable).values({
      username: `export-owner-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Export owner",
      role: "owner",
      profitMargin: "10",
      active: true,
    }).returning({ id: usersTable.id });
    ownerId = owner!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Project costs export ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;
    await db.insert(userProjectsTable).values({ userId: ownerId, projectId });

    const [craftsman] = await db.insert(craftsmenTable).values({
      name: `Export test craftsman ${randomUUID()}`,
      category: "formwork_worker",
      active: true,
    }).returning({ id: craftsmenTable.id });
    craftsmanId = craftsman!.id;
    const [supplier] = await db.insert(suppliersTable).values({
      name: `Export test supplier ${randomUUID()}`,
    }).returning({ id: suppliersTable.id });
    supplierId = supplier!.id;

    const costs = await db.insert(costsTable).values([
      {
        date: "2026-09-12",
        projectId,
        amount: "8",
        description: "regular export cost",
        category: "materials",
        createdBy: managerId,
      },
      {
        date: "2026-09-13",
        projectId,
        amount: "7",
        description: "returned export cost",
        category: "invoice",
        isReturned: true,
        createdBy: managerId,
      },
      {
        date: "2026-09-14",
        projectId,
        amount: "22",
        description: "multi invoice export",
        category: "invoice",
        invoiceGroups: JSON.stringify({
          invoiceGroups: [
            {
              invoiceIndex: 0,
              invoiceTotal: 6,
              items: [{ itemName: "sand item", quantity: 2, unitPrice: 3, totalPrice: 6 }],
              subtotal: 6,
            },
            {
              invoiceIndex: 1,
              invoiceTotal: 16,
              items: [{ itemName: "cement item", quantity: 4, unitPrice: 4, totalPrice: 16 }],
              subtotal: 16,
            },
          ],
        }),
        createdBy: managerId,
      },
      {
        date: "2026-09-15",
        projectId,
        amount: "5",
        description: "legacy flat export",
        category: "materials",
        invoiceItems: JSON.stringify([
          { itemName: "legacy item", quantity: 1, unitPrice: 5, totalPrice: 5 },
        ]),
        createdBy: managerId,
      },
    ]).returning({ id: costsTable.id });
    costIds = costs.map((cost) => cost.id);

    await db.insert(formworkEntriesTable).values({
      date: "2026-09-14",
      projectId,
      craftsmanId,
      days: "1",
      dailyWage: "100",
      extraAmount: "0",
      status: "submitted",
      createdBy: managerId,
    });
    await db.insert(pourEntriesTable).values({
      date: "2026-09-15",
      projectId,
      numDays: "1",
      numWorkers: "3",
      cost: "200",
      description: "pour only - must not be exported",
      status: "submitted",
      createdBy: managerId,
    });
    await db.insert(supplierPaymentsTable).values([
      {
        supplierId,
        projectId,
        date: "2026-09-16",
        amount: "45",
        notes: "linked supplier payment",
        createdBy: managerId,
      },
      {
        supplierId,
        projectId: null,
        date: "2026-09-17",
        amount: "99",
        notes: "general supplier payment - must not be exported",
        createdBy: managerId,
      },
    ]);

    authToken = randomUUID();
    await db.insert(sessionsTable).values({
      token: authToken,
      userId: managerId,
    });
    ownerAuthToken = randomUUID();
    await db.insert(sessionsTable).values({
      token: ownerAuthToken,
      userId: ownerId,
    });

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
    await db.delete(costsTable).where(inArray(costsTable.id, costIds));
    await db.delete(formworkEntriesTable).where(eq(formworkEntriesTable.projectId, projectId));
    await db.delete(pourEntriesTable).where(eq(pourEntriesTable.projectId, projectId));
    await db.delete(supplierPaymentsTable).where(eq(supplierPaymentsTable.supplierId, supplierId));
    await db.delete(logsTable).where(eq(logsTable.userId, managerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, managerId));
    await db.delete(userProjectsTable).where(eq(userProjectsTable.userId, ownerId));
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, ownerId));
    await db.delete(craftsmenTable).where(eq(craftsmenTable.id, craftsmanId));
    await db.delete(suppliersTable).where(eq(suppliersTable.id, supplierId));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await db.delete(usersTable).where(eq(usersTable.id, ownerId));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("exports only project costs with returned amounts signed negatively in PDF and Excel", async () => {
    const [pdf, xlsx] = await Promise.all([
      downloadExport("project_costs", "pdf"),
      downloadExport("project_costs", "xlsx"),
    ]);

    const pdfText = await extractPdfText(pdf);
    assert.match(pdfText, /sand item/);
    assert.match(pdfText, /cement item/);
    assert.match(pdfText, /legacy item/);
    assert.doesNotMatch(pdfText, /فاتورة 1 —/);
    assert.doesNotMatch(pdfText, /pour only - must not be exported/);
    // PDF table values keep their numeric order; RTL summary text can be extracted in reverse.
    assert.match(pdfText, /000\.8/);
    assert.match(pdfText, /-7\.000|000\.7-/);
    assert.match(pdfText, /6\.000/);
    assert.match(pdfText, /16\.000/);
    assert.match(pdfText, /5\.000/);
    assert.match(pdfText, /000\.82/);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx);
    const sheet = workbook.worksheets[0];
    assert(sheet);
    assert.deepEqual(sheet.getRow(3).values.slice(1), [
      "اسم البند",
      "الكمية",
      "السعر الإفرادي",
      "المجموع",
    ]);
    const cellText = sheet.getSheetValues()
      .flat()
      .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
      .map(String)
      .join("\n");
    assert.match(cellText, /regular export cost/);
    assert.match(cellText, /returned export cost/);
    assert.match(cellText, /sand item/);
    assert.match(cellText, /cement item/);
    assert.match(cellText, /legacy item/);
    assert.doesNotMatch(cellText, /pour only - must not be exported/);

    const sandRow = findRowContaining(sheet, "sand item");
    assert.equal(sandRow.getCell(2).value, 2);
    assert.equal(typeof sandRow.getCell(2).value, "number");
    assert.equal(sandRow.getCell(3).value, 3);
    assert.equal(typeof sandRow.getCell(3).value, "number");
    assert.equal(sandRow.getCell(4).value, 6);
    assert.equal(typeof sandRow.getCell(4).value, "number");

    const returnedRow = findNumericAmountRow(sheet, "returned export cost");
    assert.equal(returnedRow.getCell(4).value, -7);
    assert.equal(typeof returnedRow.getCell(4).value, "number");

    const summaryRow = findRowContaining(sheet, "إجمالي المصاريف والفواتير");
    assert.equal(summaryRow.getCell(2).value, 28);
    assert.equal(typeof summaryRow.getCell(2).value, "number");

    const sectionTitles = sheet.getColumn(1).values
      .filter((value): value is string => typeof value === "string")
      .filter((value) => value.startsWith("فاتورة "));
    assert.equal(sectionTitles.length, 0);
  });

  test("exports project-linked supplier payments in PDF and Excel without general payments", async () => {
    const [pdf, xlsx] = await Promise.all([
      downloadExport("project", "pdf"),
      downloadExport("project", "xlsx"),
    ]);

    const pdfText = await extractPdfText(pdf);
    assert.doesNotMatch(pdfText, /رقم البند/);
    assert.match(pdfText, /Export test/);
    assert.match(pdfText, /craftsman/);
    assert.match(pdfText, /pour only/);
    assert.match(pdfText, /Export test supplier/);
    assert.match(pdfText, /linked supplier payment/);
    assert.doesNotMatch(pdfText, /general supplier payment - must not be exported/);
    assert.match(pdfText, /45\.000|000\.54/);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx);
    assert.deepEqual(workbook.worksheets[0]?.getRow(3).values.slice(1), [
      "اسم البند",
      "الكمية",
      "السعر الإفرادي",
      "المجموع",
    ]);
    const workbookText = workbook.worksheets
      .flatMap((sheet) => sheet.getSheetValues())
      .flat()
      .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
      .map(String)
      .join("\n");
    assert.match(workbookText, /أعمال الطوبار/);
    assert.match(workbookText, /أعمال الصب/);
    assert.match(workbookText, /pour only - must not be exported/);
    assert.match(workbookText, /دفعات الموردين في مشروع/);
    assert.match(workbookText, /Export test supplier/);
    assert.match(workbookText, /linked supplier payment/);
    assert.doesNotMatch(workbookText, /general supplier payment - must not be exported/);

    const activitySheet = workbook.worksheets[1];
    assert(activitySheet);
    assert.deepEqual(activitySheet.getRow(3).values.slice(1), [
      "وصف البند",
      "الكمية",
      "السعر الإفرادي",
      "المجموع",
      "التاريخ",
    ]);
    const pourRow = findRowContaining(activitySheet, "pour only - must not be exported");
    assert.equal(pourRow.getCell(4).value, 200);
    assert.equal(typeof pourRow.getCell(4).value, "number");
    assert.equal(pourRow.getCell(5).value, "2026-09-15");

    const supplierSheet = workbook.worksheets[2];
    assert(supplierSheet);
    const supplierPaymentRow = findRowContaining(supplierSheet, "linked supplier payment");
    assert.equal(supplierPaymentRow.getCell(3).value, 45);
    assert.equal(typeof supplierPaymentRow.getCell(3).value, "number");
    const supplierSummaryRow = findRowContaining(supplierSheet, "إجمالي دفعات الموردين");
    assert.equal(supplierSummaryRow.getCell(2).value, 45);
    assert.equal(typeof supplierSummaryRow.getCell(2).value, "number");
  });

  test("owner project exports exclude private work and supplier payment sections", async () => {
    for (const reportType of ["project", "project_costs"] as const) {
      const exported = await downloadExport(reportType, "xlsx", ownerAuthToken);
      const workbook = new ExcelJS.Workbook();
      await workbook.xlsx.load(exported as any);
      const text = workbook.worksheets.map((sheet) => JSON.stringify(sheet.getSheetValues())).join("\n");
      assert.doesNotMatch(text, /إجمالي الطوبار|إجمالي الصب|إجمالي دفعات الموردين/);
      assert.match(text, /الإجمالي بعد المرابحة/);
    }
  });

  test("exports owner costs with project context and the shared invoice columns", async () => {
    const [pdf, xlsx] = await Promise.all([
      downloadExport("owner_costs", "pdf", ownerAuthToken),
      downloadExport("owner_costs", "xlsx", ownerAuthToken),
    ]);

    const pdfText = await extractPdfText(pdf);
    assert.match(pdfText, /costs export/);
    assert.match(pdfText, /sand\s+item/);
    assert.match(pdfText, /000\.82/);
    assert.doesNotMatch(pdfText, /د\.أ/);

    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(xlsx);
    const sheet = workbook.worksheets[0];
    assert(sheet);
    assert.deepEqual(sheet.getRow(3).values.slice(1), [
      "اسم البند",
      "الكمية",
      "السعر الإفرادي",
      "المجموع",
    ]);
    const workbookText = sheet.getSheetValues()
      .flat()
      .filter((value): value is string | number => typeof value === "string" || typeof value === "number")
      .map(String)
      .join("\n");
    assert.match(workbookText, /Project costs export.*— sand item/);
    assert.doesNotMatch(workbookText, /د\.أ/);

    const sandRow = findRowContaining(sheet, "sand item");
    assert.equal(sandRow.getCell(2).value, 2);
    assert.equal(typeof sandRow.getCell(2).value, "number");
    assert.equal(sandRow.getCell(3).value, 3);
    assert.equal(typeof sandRow.getCell(3).value, "number");
    assert.equal(sandRow.getCell(4).value, 6);
    assert.equal(typeof sandRow.getCell(4).value, "number");
    const ownerSummaryRow = findRowContaining(sheet, "الإجمالي بعد المرابحة");
    assert.equal(ownerSummaryRow.getCell(2).value, 30.8);
    assert.equal(typeof ownerSummaryRow.getCell(2).value, "number");
  });
});