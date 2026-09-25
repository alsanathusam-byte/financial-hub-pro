import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { once } from "node:events";
import { randomUUID } from "node:crypto";
import { createServer, type Server } from "node:http";
import { after, before, describe, test } from "node:test";
import { promisify } from "node:util";
import ExcelJS from "exceljs";
import { and, eq } from "drizzle-orm";
import app from "../src/app.ts";
import {
  db,
  employeePaymentsTable,
  employeesTable,
  logsTable,
  pool,
  sessionsTable,
  usersTable,
} from "@workspace/db";

type JsonBody = Record<string, any> | any[];
const execFileAsync = promisify(execFile);

let server: Server;
let baseUrl: string;
let managerToken: string;
let accountantToken: string;
let managerId: number;
let accountantId: number;
let employeeId: number;
let paymentId: number;
let outOfMonthPaymentId: number;

async function request(path: string, token: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  headers.set("authorization", `Bearer ${token}`);
  if (init.body) headers.set("content-type", "application/json");
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  return { status: response.status, body: await response.json() as JsonBody };
}

function record(body: JsonBody): Record<string, any> {
  assert(!Array.isArray(body));
  return body;
}

function rows(body: JsonBody): any[] {
  assert(Array.isArray(body));
  return body;
}

async function downloadSalaryExport(token: string, format: "pdf" | "xlsx"): Promise<Buffer> {
  const exported = await request("/api/reports/export", token, {
    method: "POST",
    body: JSON.stringify({ reportType: "employee_salary", format, month: "2026-09" }),
  });
  assert.equal(exported.status, 200);
  const fileResponse = await fetch(String(record(exported.body).url));
  assert.equal(fileResponse.status, 200);
  assert.match(fileResponse.headers.get("content-type") ?? "", format === "pdf" ? /pdf/ : /spreadsheet/);
  return Buffer.from(await fileResponse.arrayBuffer());
}

async function extractPdfText(pdf: Buffer): Promise<string> {
  const directory = await mkdtemp(path.join(os.tmpdir(), "employee-salary-export-"));
  const pdfPath = path.join(directory, "report.pdf");
  try {
    await writeFile(pdfPath, pdf);
    const result = await execFileAsync("pdftotext", [pdfPath, "-"]);
    return result.stdout;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe("employee salary accounting", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `employee-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Employee salary manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    const [accountant] = await db.insert(usersTable).values({
      username: `employee-accountant-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Employee salary accountant",
      role: "accountant",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;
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
    if (employeeId) await db.delete(employeePaymentsTable).where(eq(employeePaymentsTable.employeeId, employeeId));
    await db.delete(logsTable).where(and(eq(logsTable.userId, managerId), eq(logsTable.entityType, "employee")));
    await db.delete(logsTable).where(and(eq(logsTable.userId, accountantId), eq(logsTable.entityType, "employee_payment")));
    if (employeeId) await db.delete(employeesTable).where(eq(employeesTable.id, employeeId));
    await db.delete(sessionsTable).where(and(
      eq(sessionsTable.userId, managerId),
      eq(sessionsTable.token, managerToken),
    ));
    await db.delete(sessionsTable).where(and(
      eq(sessionsTable.userId, accountantId),
      eq(sessionsTable.token, accountantToken),
    ));
    await db.delete(usersTable).where(eq(usersTable.id, managerId));
    await db.delete(usersTable).where(eq(usersTable.id, accountantId));
    await pool.end();
  });

  test("separates roles, computes monthly totals, and protects inactive employees", async () => {
    const employeeName = `Salary export ${randomUUID()}`;
    const createdEmployee = await request("/api/employees", managerToken, {
      method: "POST",
      body: JSON.stringify({ name: employeeName, monthlySalary: 1000.125 }),
    });
    assert.equal(createdEmployee.status, 201);
    employeeId = record(createdEmployee.body).id;

    const accountantCreate = await request("/api/employees", accountantToken, {
      method: "POST",
      body: JSON.stringify({ name: "Should fail", monthlySalary: 500 }),
    });
    assert.equal(accountantCreate.status, 403);

    const payment = await request("/api/employee-payments", accountantToken, {
      method: "POST",
      body: JSON.stringify({
        employeeId,
        date: "2026-10-01",
        month: "2026-09",
        amount: 450.125,
        notes: "paid after month close",
      }),
    });
    assert.equal(payment.status, 201);
    paymentId = record(payment.body).id;
    assert.equal(record(payment.body).outsideMonth, true);
    const paymentCreateLog = await db
      .select({ description: logsTable.description })
      .from(logsTable)
      .where(and(
        eq(logsTable.entityType, "employee_payment"),
        eq(logsTable.entityId, paymentId),
        eq(logsTable.action, "create"),
      ))
      .limit(1);
    assert.match(paymentCreateLog[0]!.description, /450(?:\.125)?\s*د\.أ/);

    const outOfMonthPayment = await request("/api/employee-payments", accountantToken, {
      method: "POST",
      body: JSON.stringify({
        employeeId,
        date: "2026-08-31",
        month: "2026-08",
        amount: 99.999,
      }),
    });
    assert.equal(outOfMonthPayment.status, 201);
    outOfMonthPaymentId = record(outOfMonthPayment.body).id;

    const report = await request("/api/employee-salary-report?month=2026-09", managerToken);
    assert.equal(report.status, 200);
    const reportRow = rows(report.body).find((row) => row.employee.id === employeeId);
    assert(reportRow);
    assert.equal(reportRow.monthlySalary, 1000.125);
    assert.equal(reportRow.totalPaid, 450.125);
    assert.equal(reportRow.remaining, 550);
    assert.equal(reportRow.overpaid, false);
    assert.equal(reportRow.payments[0].outsideMonth, true);
    assert.equal(reportRow.paymentCount, 1);

    const [managerXlsx, managerPdf, accountantXlsx, accountantPdf] = await Promise.all([
      downloadSalaryExport(managerToken, "xlsx"),
      downloadSalaryExport(managerToken, "pdf"),
      downloadSalaryExport(accountantToken, "xlsx"),
      downloadSalaryExport(accountantToken, "pdf"),
    ]);
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(managerXlsx);
    const summarySheet = workbook.worksheets[0]!;
    const salaryRow = summarySheet.getRows(1, summarySheet.rowCount)?.find(
      (row) => row.getCell(1).value === employeeName,
    );
    assert(salaryRow, "manager export should include the employee summary");
    assert.equal(salaryRow.getCell(3).value, 1000.125);
    assert.equal(salaryRow.getCell(4).value, 450.125);
    assert.equal(salaryRow.getCell(5).value, 550);
    assert.equal(salaryRow.getCell(3).numFmt, "0.000");
    const detailSheet = workbook.worksheets[1]!;
    const paymentRow = detailSheet.getRows(1, detailSheet.rowCount)?.find(
      (row) => row.getCell(2).value === employeeName,
    );
    assert(paymentRow, "manager export should include salary payment details");
    assert.equal(paymentRow.getCell(3).value, 450.125);
    assert.equal(paymentRow.getCell(3).numFmt, "0.000");
    const pdfText = await extractPdfText(managerPdf);
    assert.match(pdfText, /521\.0001/);
    assert.match(pdfText, /521\.054/);
    assert.match(pdfText, /000\.055/);
    assert.match(pdfText, /90-6202/);

    const accountantWorkbook = new ExcelJS.Workbook();
    await accountantWorkbook.xlsx.load(accountantXlsx);
    assert(accountantWorkbook.worksheets[0]!.getRows(1, accountantWorkbook.worksheets[0]!.rowCount)
      ?.some((row) => row.getCell(1).value === employeeName));
    assert.match(await extractPdfText(accountantPdf), /90-6202/);

    const invalidMonthExport = await request("/api/reports/export", managerToken, {
      method: "POST",
      body: JSON.stringify({ reportType: "employee_salary", format: "xlsx", month: "2026-13" }),
    });
    assert.equal(invalidMonthExport.status, 400);

    const accountantReport = await request("/api/reports/accountant", accountantToken);
    assert.equal(accountantReport.status, 200);
    assert.equal(record(accountantReport.body).totalSpent, 550.124);
    assert.equal(record(accountantReport.body).remaining, -550.124);
    assert.equal(record(accountantReport.body).employeePayments[0].amount, 450.125);

    const accountantUpdated = await request(`/api/employee-payments/${paymentId}`, accountantToken, {
      method: "PATCH",
      body: JSON.stringify({ amount: 500, notes: "corrected by accountant" }),
    });
    assert.equal(accountantUpdated.status, 200);

    const updated = await request(`/api/employee-payments/${paymentId}`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ amount: 1200.375 }),
    });
    assert.equal(updated.status, 200);

    const overpaidReport = await request("/api/employee-salary-report?month=2026-09", managerToken);
    const overpaidRow = rows(overpaidReport.body).find((row) => row.employee.id === employeeId);
    assert(overpaidRow);
    assert.equal(overpaidRow.totalPaid, 1200.375);
    assert.equal(overpaidRow.overpaid, true);
    assert.equal(overpaidRow.remaining, -200.25);

    const deactivated = await request(`/api/employees/${employeeId}`, managerToken, {
      method: "PATCH",
      body: JSON.stringify({ active: false }),
    });
    assert.equal(deactivated.status, 200);

    const inactivePayment = await request("/api/employee-payments", accountantToken, {
      method: "POST",
      body: JSON.stringify({ employeeId, date: "2026-09-20", month: "2026-09", amount: 10 }),
    });
    assert.equal(inactivePayment.status, 400);

    const accountantEmployees = await request("/api/employees", accountantToken);
    assert.equal(accountantEmployees.status, 200);
    assert.equal(rows(accountantEmployees.body).some((employee) => employee.id === employeeId), false);

    const managerEmployees = await request("/api/employees", managerToken);
    assert.equal(managerEmployees.status, 200);
    assert.equal(rows(managerEmployees.body).find((employee) => employee.id === employeeId).active, false);

    const [managerInactiveExport, accountantInactiveExport] = await Promise.all([
      downloadSalaryExport(managerToken, "xlsx"),
      downloadSalaryExport(accountantToken, "xlsx"),
    ]);
    const managerInactiveWorkbook = new ExcelJS.Workbook();
    await managerInactiveWorkbook.xlsx.load(managerInactiveExport);
    assert(managerInactiveWorkbook.worksheets[0]!.getRows(1, managerInactiveWorkbook.worksheets[0]!.rowCount)
      ?.some((row) => row.getCell(1).value === employeeName));
    const accountantInactiveWorkbook = new ExcelJS.Workbook();
    await accountantInactiveWorkbook.xlsx.load(accountantInactiveExport);
    assert.equal(accountantInactiveWorkbook.worksheets[0]!.getRows(1, accountantInactiveWorkbook.worksheets[0]!.rowCount)
      ?.some((row) => row.getCell(1).value === employeeName), false);

    const deleted = await request(`/api/employee-payments/${paymentId}`, accountantToken, { method: "DELETE" });
    assert.equal(deleted.status, 200);
    const paymentDeleteLog = await db
      .select({ description: logsTable.description })
      .from(logsTable)
      .where(and(
        eq(logsTable.entityType, "employee_payment"),
        eq(logsTable.entityId, paymentId),
        eq(logsTable.action, "delete"),
      ))
      .limit(1);
    assert.match(paymentDeleteLog[0]!.description, /1200(?:\.375)?\s*د\.أ/);

    const deletedOtherMonthPayment = await request(
      `/api/employee-payments/${outOfMonthPaymentId}`,
      accountantToken,
      { method: "DELETE" },
    );
    assert.equal(deletedOtherMonthPayment.status, 200);
    const accountantReportAfterDelete = await request("/api/reports/accountant", accountantToken);
    assert.equal(accountantReportAfterDelete.status, 200);
    assert.equal(record(accountantReportAfterDelete.body).totalSpent, 0);
  });
});