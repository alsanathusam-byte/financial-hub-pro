import { ReplitConnectors } from "@replit/connectors-sdk";
import { and, desc, eq } from "drizzle-orm";
import {
  db,
  usersTable,
  whatsappReportDeliveriesTable,
  whatsappReportSettingsTable,
  type WhatsAppReportDeliveryRow,
  type WhatsAppReportSettingsRow,
} from "@workspace/db";
import { buildAccountantReport, buildSupervisorReport } from "./reports";
import { buildPdf, type ReportTable } from "./exporters";
import { lookupNames } from "../routes/entries";
import { logger } from "./logger";

const GRAPH_VERSION = process.env["WHATSAPP_GRAPH_VERSION"] ?? "v23.0";
const PHONE_NUMBER_ID = process.env["WHATSAPP_PHONE_NUMBER_ID"]?.trim();
const TEMPLATE_NAME = process.env["WHATSAPP_TEMPLATE_NAME"]?.trim();
const TEMPLATE_LANGUAGE = process.env["WHATSAPP_TEMPLATE_LANGUAGE"]?.trim() ?? "ar";
const AMMAN_TIMEZONE = "Asia/Amman";

export type WhatsAppReportType = "formwork_supervisor" | "pour_supervisor" | "accountant";
export type WhatsAppScheduleType = "daily" | "weekly" | "monthly";
export type WhatsAppPeriodType = "days" | "since_last";

export function isWhatsAppConfigured(): boolean {
  return Boolean(PHONE_NUMBER_ID && TEMPLATE_NAME && TEMPLATE_LANGUAGE);
}

export function toApiWhatsAppSettings(row: WhatsAppReportSettingsRow): Record<string, unknown> {
  return {
    id: row.id,
    managerId: row.managerId,
    recipientPhone: row.recipientPhone,
    reportType: row.reportType,
    reportUserId: row.reportUserId,
    enabled: row.enabled,
    scheduleType: row.scheduleType,
    scheduleDay: row.scheduleDay,
    sendHour: row.sendHour,
    sendMinute: row.sendMinute,
    periodType: row.periodType,
    periodDays: row.periodDays,
    timezone: row.timezone,
    whatsappConfigured: isWhatsAppConfigured(),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toApiWhatsAppDelivery(row: WhatsAppReportDeliveryRow): Record<string, unknown> {
  return {
    id: row.id,
    settingsId: row.settingsId,
    kind: row.kind,
    periodFrom: row.periodFrom,
    periodTo: row.periodTo,
    status: row.status,
    messageId: row.messageId,
    errorMessage: row.errorMessage,
    attemptCount: row.attemptCount,
    attemptedAt: row.attemptedAt.toISOString(),
    completedAt: row.completedAt?.toISOString() ?? null,
  };
}

function localDateParts(now: Date, timezone: string): { date: string; hour: number; minute: number; weekday: number; day: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
    weekday: "short",
  }).formatToParts(now);
  const get = (type: string) => parts.find((part) => part.type === type)?.value ?? "";
  const weekdays: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number(get("hour")),
    minute: Number(get("minute")),
    weekday: weekdays[get("weekday")] ?? 0,
    day: Number(get("day")),
  };
}

function shiftDate(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

async function getPeriod(row: WhatsAppReportSettingsRow, asOfDate?: string): Promise<{ from: string; to: string }> {
  const today = asOfDate ?? localDateParts(new Date(), row.timezone || AMMAN_TIMEZONE).date;
  if (row.periodType === "since_last") {
    const [last] = await db
      .select({ periodTo: whatsappReportDeliveriesTable.periodTo })
      .from(whatsappReportDeliveriesTable)
      .where(and(
        eq(whatsappReportDeliveriesTable.settingsId, row.id),
        eq(whatsappReportDeliveriesTable.kind, "scheduled"),
        eq(whatsappReportDeliveriesTable.status, "sent"),
      ))
      .orderBy(desc(whatsappReportDeliveriesTable.periodTo), desc(whatsappReportDeliveriesTable.id))
      .limit(1);
    return { from: last ? shiftDate(last.periodTo, 1) : shiftDate(today, -(row.periodDays - 1)), to: today };
  }
  return { from: shiftDate(today, -(row.periodDays - 1)), to: today };
}

function scheduledOccurrenceDate(row: WhatsAppReportSettingsRow, now = new Date()): string {
  const local = localDateParts(now, row.timezone || AMMAN_TIMEZONE);
  const beforeTime = local.hour < row.sendHour || (local.hour === row.sendHour && local.minute < row.sendMinute);
  if (row.scheduleType === "daily") return beforeTime ? shiftDate(local.date, -1) : local.date;
  if (row.scheduleType === "weekly") {
    let diff = (local.weekday - row.scheduleDay + 7) % 7;
    if (diff === 0 && beforeTime) diff = 7;
    return shiftDate(local.date, -diff);
  }
  const [year, month] = local.date.split("-").map(Number) as [number, number];
  if (local.day > row.scheduleDay || (local.day === row.scheduleDay && !beforeTime)) {
    return `${year}-${String(month).padStart(2, "0")}-${String(row.scheduleDay).padStart(2, "0")}`;
  }
  const previousMonth = new Date(Date.UTC(year, month - 2, 1));
  return `${previousMonth.getUTCFullYear()}-${String(previousMonth.getUTCMonth() + 1).padStart(2, "0")}-${String(row.scheduleDay).padStart(2, "0")}`;
}

function reportTitle(type: string): string {
  if (type === "formwork_supervisor") return "تقرير مسؤول الطوبار";
  if (type === "pour_supervisor") return "تقرير مسؤول الصب";
  return "تقرير المحاسب";
}

async function buildScheduledPdf(row: WhatsAppReportSettingsRow, from: string, to: string): Promise<Buffer> {
  const names = await lookupNames();
  const tables: ReportTable[] = [];
  const range = `${from} - ${to}`;
  if (row.reportType === "accountant") {
    const report = (await buildAccountantReport({ from, to, userId: row.reportUserId }, names)) as {
      budgets: Record<string, unknown>[];
      accountantPayments: Record<string, unknown>[];
      payments: Record<string, unknown>[];
      costs: Record<string, unknown>[];
      totalReceived: number;
      totalSpent: number;
      remaining: number;
    };
    tables.push({
      title: `${reportTitle(row.reportType)} ${range}`,
      headers: ["التاريخ", "النوع", "الجهة", "الوصف", "المبلغ"],
      rows: [
        ...report.budgets.map((item) => [String(item["date"]), "ميزانية مستلمة", String(item["createdByName"]), String(item["notes"] ?? ""), `${Number(item["amount"]).toFixed(3)} د.أ`]),
        ...report.accountantPayments.map((item) => [String(item["date"]), item["source"] === "manager_payment" ? "دفعة من المدير" : "مبلغ مستلم", String(item["createdByName"]), String(item["notes"] ?? ""), `${Number(item["amount"]).toFixed(3)} د.أ`]),
        ...report.payments.map((item) => [String(item["date"]), "دفعة", String(item["craftsmanName"] ?? item["payeeUserName"] ?? ""), String(item["notes"] ?? ""), `${Number(item["amount"]).toFixed(3)} د.أ`]),
        ...report.costs.map((item) => [
          String(item["date"]),
          item["isReturned"] ? "مصروف مرتجع" : "مصروف",
          String(item["projectName"]),
          String(item["description"]),
          `${((item["isReturned"] ? -1 : 1) * Number(item["amount"])).toFixed(3)} د.أ`,
        ]),
      ],
      summary: [
        ["إجمالي المقبوضات", `${report.totalReceived.toFixed(3)} د.أ`],
        ["إجمالي المصروفات", `${report.totalSpent.toFixed(3)} د.أ`],
        ["المتبقي", `${report.remaining.toFixed(3)} د.أ`],
      ],
    });
  } else {
    const report = (await buildSupervisorReport({ from, to, userId: row.reportUserId }, names)) as {
      formworkEntries: Record<string, unknown>[];
      pourEntries: Record<string, unknown>[];
      costs: Record<string, unknown>[];
      totalWork: number;
      totalPaid: number;
      remaining: number;
    };
    if (row.reportType === "formwork_supervisor") {
      tables.push({
        title: `${reportTitle(row.reportType)} ${range}`,
        headers: ["التاريخ", "المشروع", "الصنايعي", "اليوميات", "اليومية", "إضافي", "المجموع"],
        rows: report.formworkEntries.map((item) => [
          String(item["date"]),
          String(item["projectName"]),
          String(item["craftsmanName"]),
          Number(item["days"]),
          `${Number(item["dailyWage"]).toFixed(3)} د.أ`,
          `${Number(item["extraAmount"]).toFixed(3)} د.أ`,
          `${(Number(item["days"]) * Number(item["dailyWage"]) + Number(item["extraAmount"])).toFixed(3)} د.أ`,
        ]),
      });
    } else {
      tables.push({
        title: `${reportTitle(row.reportType)} ${range}`,
        headers: ["التاريخ", "المشروع", "الأيام", "العمال", "الوصف", "التكلفة"],
        rows: report.pourEntries.map((item) => [
          String(item["date"]),
          String(item["projectName"]),
          Number(item["numDays"]),
          Number(item["numWorkers"]),
          String(item["description"]),
          `${Number(item["cost"]).toFixed(3)} د.أ`,
        ]),
      });
    }
    if (report.costs.length) {
      tables.push({
        title: `مصروفات ${reportTitle(row.reportType)} ${range}`,
        headers: ["التاريخ", "المشروع", "الوصف", "المبلغ"],
        rows: report.costs.map((item) => [
          String(item["date"]),
          String(item["projectName"]),
          `${item["isReturned"] ? "مرتجع — " : ""}${String(item["description"])}`,
          `${((item["isReturned"] ? -1 : 1) * Number(item["amount"])).toFixed(3)} د.أ`,
        ]),
      });
    }
    tables[0]!.summary = [
      ["إجمالي الأعمال والمصروفات", `${report.totalWork.toFixed(3)} د.أ`],
      ["المدفوع", `${report.totalPaid.toFixed(3)} د.أ`],
      ["المتبقي", `${report.remaining.toFixed(3)} د.أ`],
    ];
  }
  return buildPdf(tables);
}

async function graphRequest(
  path: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown },
): Promise<Record<string, unknown>> {
  const connectors = new ReplitConnectors();
  const response = await connectors.proxy("whatsapp-business", `/${GRAPH_VERSION}/${path}`, init);
  const payload = (await response.json()) as Record<string, unknown>;
  if (!response.ok) {
    const error = payload["error"];
    const message = error && typeof error === "object" ? String((error as Record<string, unknown>)["message"] ?? "فشل اتصال واتساب") : "فشل اتصال واتساب";
    throw new Error(message);
  }
  return payload;
}

async function sendPdfToWhatsApp(row: WhatsAppReportSettingsRow, pdf: Buffer, from: string, to: string): Promise<string> {
  if (!PHONE_NUMBER_ID || !TEMPLATE_NAME) {
    throw new Error("لم يكتمل إعداد رقم الإرسال أو قالب WhatsApp Business في إعدادات الخادم");
  }
  const filename = `aldoctor-${row.reportType}-${to}.pdf`;
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", "application/pdf");
  form.append("file", new Blob([new Uint8Array(pdf)], { type: "application/pdf" }), filename);
  const media = await graphRequest(`${PHONE_NUMBER_ID}/media`, { method: "POST", body: form });
  const mediaId = String(media["id"] ?? "");
  if (!mediaId) throw new Error("لم يُرجع واتساب معرف ملف PDF");

  const sent = await graphRequest(`${PHONE_NUMBER_ID}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: row.recipientPhone.replace(/^\+/, ""),
      type: "template",
      template: {
        name: TEMPLATE_NAME,
        language: { code: TEMPLATE_LANGUAGE },
        components: [
          { type: "header", parameters: [{ type: "document", document: { id: mediaId, filename } }] },
          { type: "body", parameters: [{ type: "text", text: `${from} - ${to}` }, { type: "text", text: reportTitle(row.reportType) }] },
        ],
      },
    }),
  });
  const messages = sent["messages"];
  if (!Array.isArray(messages) || !messages[0] || typeof messages[0] !== "object") throw new Error("لم يُرجع واتساب معرف الرسالة");
  return String((messages[0] as Record<string, unknown>)["id"] ?? "");
}

export async function sendWhatsAppReport(
  row: WhatsAppReportSettingsRow,
  options: { manual?: boolean; occurrenceDate?: string } = {},
): Promise<{ delivery: WhatsAppReportDeliveryRow; sentNow: boolean }> {
  if (!row.recipientPhone) throw new Error("أدخل رقم واتساب المستلم أولاً");
  if (!isWhatsAppConfigured()) throw new Error("لم يكتمل إعداد WhatsApp Business على الخادم");
  const period = await getPeriod(row, options.occurrenceDate);
  const dedupeKey = options.manual
    ? `manual:${row.id}:${Date.now()}`
    : `scheduled:${row.id}:${options.occurrenceDate ?? period.to}`;
  let delivery: WhatsAppReportDeliveryRow | undefined;
  const claimToken = crypto.randomUUID();
  const [existing] = await db
    .select()
    .from(whatsappReportDeliveriesTable)
    .where(eq(whatsappReportDeliveriesTable.dedupeKey, dedupeKey));
  // Never retry a claimed delivery automatically: an interrupted Graph request can
  // be ambiguous, and retrying it could deliver the same PDF twice.
  if (existing) {
    return { delivery: existing, sentNow: false };
  }
  try {
    [delivery] = await db.insert(whatsappReportDeliveriesTable).values({
      settingsId: row.id,
      dedupeKey,
      kind: options.manual ? "manual" : "scheduled",
      periodFrom: period.from,
      periodTo: period.to,
      status: "pending",
      claimToken,
    }).returning();
  } catch {
    const [raced] = await db.select().from(whatsappReportDeliveriesTable).where(eq(whatsappReportDeliveriesTable.dedupeKey, dedupeKey));
    if (!raced) throw new Error("تعذر إنشاء سجل التسليم");
    return { delivery: raced, sentNow: false };
  }
  try {
    const pdf = await buildScheduledPdf(row, period.from, period.to);
    const messageId = await sendPdfToWhatsApp(row, pdf, period.from, period.to);
    const [updated] = await db.update(whatsappReportDeliveriesTable).set({
      status: "sent",
      messageId,
      completedAt: new Date(),
      errorMessage: null,
    }).where(and(
      eq(whatsappReportDeliveriesTable.id, delivery!.id),
      eq(whatsappReportDeliveriesTable.claimToken, claimToken),
    )).returning();
    if (!updated) throw new Error("انتهت صلاحية محاولة الإرسال قبل تأكيدها");
    return { delivery: updated, sentNow: true };
  } catch (error) {
    const message = error instanceof Error ? error.message : "تعذر إرسال تقرير واتساب";
    const [updated] = await db.update(whatsappReportDeliveriesTable).set({
      status: "failed",
      errorMessage: message,
      completedAt: new Date(),
    }).where(and(
      eq(whatsappReportDeliveriesTable.id, delivery!.id),
      eq(whatsappReportDeliveriesTable.claimToken, claimToken),
    )).returning();
    throw Object.assign(new Error(message), { delivery: updated });
  }
}

export async function runScheduledWhatsAppReports(now = new Date()): Promise<void> {
  const settings = await db.select().from(whatsappReportSettingsTable).where(eq(whatsappReportSettingsTable.enabled, true));
  for (const row of settings) {
    try {
      const occurrenceDate = scheduledOccurrenceDate(row, now);
      const result = await sendWhatsAppReport(row, { occurrenceDate });
      if (result.sentNow) logger.info({ settingsId: row.id, occurrenceDate }, "Scheduled WhatsApp report sent");
    } catch (error) {
      logger.error({ err: error, settingsId: row.id }, "Scheduled WhatsApp report failed");
    }
  }
}

export function startWhatsAppReportScheduler(): void {
  const explicitlyEnabledInProduction = process.env["ENABLE_WHATSAPP_REPORT_SCHEDULER"] === "true";
  if (process.env["NODE_ENV"] === "production" && !explicitlyEnabledInProduction) {
    logger.info("WhatsApp report scheduler disabled in production");
    return;
  }
  if (!isWhatsAppConfigured()) {
    logger.info("WhatsApp report scheduler disabled because WhatsApp Business is not configured");
    return;
  }
  const interval = setInterval(() => void runScheduledWhatsAppReports(), 60_000);
  interval.unref();
  void runScheduledWhatsAppReports();
}
