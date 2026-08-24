import { Router, type IRouter, type Response } from "express";
import { and, desc, eq } from "drizzle-orm";
import { db, usersTable, whatsappReportDeliveriesTable, whatsappReportSettingsTable } from "@workspace/db";
import { SaveWhatsAppReportSettingsBody } from "@workspace/api-zod";
import { requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import {
  sendWhatsAppReport,
  toApiWhatsAppDelivery,
  toApiWhatsAppSettings,
} from "../lib/whatsapp-reports";

const router: IRouter = Router();
const DEFAULT_SETTINGS = {
  recipientPhone: "",
  reportType: "formwork_supervisor",
  reportUserId: 0,
  enabled: false,
  scheduleType: "monthly",
  scheduleDay: 1,
  sendHour: 8,
  sendMinute: 0,
  periodType: "days",
  periodDays: 7,
  timezone: "Asia/Amman",
} as const;

async function getOrCreateSettings(managerId: number) {
  const [existing] = await db.select().from(whatsappReportSettingsTable).where(eq(whatsappReportSettingsTable.managerId, managerId));
  if (existing) return existing;
  const [created] = await db.insert(whatsappReportSettingsTable).values({ managerId, ...DEFAULT_SETTINGS }).returning();
  return created!;
}

router.use("/whatsapp", requireAuth, requireRole("manager"));

router.get("/whatsapp/report-settings", async (req: AuthedRequest, res: Response): Promise<void> => {
  const settings = await getOrCreateSettings(req.user!.id);
  res.json(toApiWhatsAppSettings(settings));
});

router.put("/whatsapp/report-settings", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = SaveWhatsAppReportSettingsBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات إعدادات واتساب غير صالحة" });
    return;
  }
  const data = parsed.data;
  const phone = data.recipientPhone.replace(/[\s()-]/g, "");
  if (!/^\+[1-9]\d{7,14}$/.test(phone)) {
    res.status(400).json({ message: "رقم واتساب يجب أن يكون بصيغة دولية مثل +9627XXXXXXXX" });
    return;
  }
  const scheduleDayValid =
    (data.scheduleType === "weekly" && data.scheduleDay >= 0 && data.scheduleDay <= 6) ||
    (data.scheduleType === "monthly" && data.scheduleDay >= 1 && data.scheduleDay <= 28) ||
    (data.scheduleType === "daily" && data.scheduleDay === 0);
  if (!scheduleDayValid || data.sendHour < 0 || data.sendHour > 23 || data.sendMinute < 0 || data.sendMinute > 59) {
    res.status(400).json({ message: "موعد الإرسال غير صالح" });
    return;
  }
  const [selectedUser] = await db.select({ id: usersTable.id }).from(usersTable).where(and(
    eq(usersTable.id, data.reportUserId),
    eq(usersTable.role, data.reportType),
    eq(usersTable.active, true),
  ));
  if (!selectedUser) {
    res.status(400).json({ message: "يجب اختيار مستخدم نشط من الدور المحدد" });
    return;
  }
  const existing = await getOrCreateSettings(req.user!.id);
  const [saved] = await db.update(whatsappReportSettingsTable).set({
    recipientPhone: phone,
    reportType: data.reportType,
    reportUserId: data.reportUserId,
    enabled: data.enabled,
    scheduleType: data.scheduleType,
    scheduleDay: data.scheduleDay,
    sendHour: data.sendHour,
    sendMinute: data.sendMinute,
    periodType: data.periodType,
    periodDays: data.periodDays,
    timezone: "Asia/Amman",
    updatedAt: new Date(),
  }).where(eq(whatsappReportSettingsTable.id, existing.id)).returning();
  res.json(toApiWhatsAppSettings(saved!));
});

router.post("/whatsapp/report-settings/test", async (req: AuthedRequest, res: Response): Promise<void> => {
  const settings = await getOrCreateSettings(req.user!.id);
  try {
    const result = await sendWhatsAppReport(settings, { manual: true });
    res.json({ ok: true, message: "تم إرسال التقرير إلى واتساب", delivery: toApiWhatsAppDelivery(result.delivery) });
  } catch (error) {
    const delivery = error && typeof error === "object" && "delivery" in error ? error.delivery : undefined;
    const message = error instanceof Error ? error.message : "تعذر إرسال تقرير واتساب";
    res.status(502).json({
      message,
      delivery: delivery && typeof delivery === "object" ? toApiWhatsAppDelivery(delivery as never) : null,
    });
  }
});

router.get("/whatsapp/report-deliveries", async (req: AuthedRequest, res: Response): Promise<void> => {
  const settings = await getOrCreateSettings(req.user!.id);
  const rows = await db.select().from(whatsappReportDeliveriesTable)
    .where(eq(whatsappReportDeliveriesTable.settingsId, settings.id))
    .orderBy(desc(whatsappReportDeliveriesTable.attemptedAt))
    .limit(30);
  res.json(rows.map(toApiWhatsAppDelivery));
});

export default router;