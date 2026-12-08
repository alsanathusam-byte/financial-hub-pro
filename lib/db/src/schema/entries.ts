import { pgTable, text, serial, integer, timestamp, numeric, date, boolean, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Formwork daily-wage entries (يوميات الطوبار)
export const formworkEntriesTable = pgTable("formwork_entries", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  projectId: integer("project_id").notNull(),
  craftsmanId: integer("craftsman_id").notNull(),
  days: numeric("days", { precision: 8, scale: 2 }).notNull(),
  dailyWage: numeric("daily_wage", { precision: 12, scale: 3 }).notNull(),
  extraAmount: numeric("extra_amount", { precision: 12, scale: 3 }).notNull().default("0"),
  notes: text("notes"),
  status: text("status").notNull().default("submitted"), // draft | submitted
  movedToCosts: boolean("moved_to_costs").notNull().default(false),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Concrete pour entries (أعمال الصب)
export const pourEntriesTable = pgTable("pour_entries", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  projectId: integer("project_id").notNull(),
  numDays: numeric("num_days", { precision: 8, scale: 2 }).notNull(),
  numWorkers: numeric("num_workers", { precision: 8, scale: 2 }).notNull(),
  cost: numeric("cost", { precision: 12, scale: 3 }).notNull(),
  extraCost: numeric("extra_cost", { precision: 12, scale: 3 }).notNull().default("0"),
  extraDescription: text("extra_description"),
  description: text("description").notNull(),
  status: text("status").notNull().default("submitted"),
  movedToCosts: boolean("moved_to_costs").notNull().default(false),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Project costs / invoices (التكاليف والفواتير)
export const costsTable = pgTable("costs", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  projectId: integer("project_id").notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  description: text("description").notNull(),
  category: text("category").notNull(), // invoice | materials | wages | other | other_craftsman
  craftsmanId: integer("craftsman_id"), // nullable; set when category = 'other_craftsman'
  supplierId: integer("supplier_id"), // nullable; legacy records may only have supplierName
  supplierName: text("supplier_name"),
  invoiceItems: text("invoice_items"),
  invoiceGroups: text("invoice_groups"),
  invoicePhotoUrl: text("invoice_photo_url"),
  isReturned: boolean("is_returned").notNull().default(false),
  affectsAccountBalance: boolean("affects_account_balance").notNull().default(true),
  movedToCosts: boolean("moved_to_costs").notNull().default(false),
  transferSourceType: text("transfer_source_type"),
  transferSourceId: integer("transfer_source_id"),
  warehouseIssueId: integer("warehouse_issue_id"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique("costs_transfer_source_unique").on(table.transferSourceType, table.transferSourceId),
  unique("costs_warehouse_issue_unique").on(table.warehouseIssueId),
]);

// Budgets allocated by manager to accountant (ميزانيات المحاسب)
export const budgetsTable = pgTable("budgets", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  notes: text("notes"),
  accountantId: integer("accountant_id"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Incoming payments recorded for an accountant by a manager or the accountant themself.
export const accountantPaymentsTable = pgTable("accountant_payments", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  accountantId: integer("accountant_id").notNull(),
  notes: text("notes"),
  source: text("source").notNull(), // manager_payment | accountant_receipt
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Payments to craftsmen or supervisors (الدفعات)
export const paymentsTable = pgTable("payments", {
  id: serial("id").primaryKey(),
  date: date("date", { mode: "string" }).notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  affectsAccountBalance: boolean("affects_account_balance").notNull().default(true),
  craftsmanId: integer("craftsman_id"),
  payeeUserId: integer("payee_user_id"),
  projectId: integer("project_id"),
  notes: text("notes"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// Entries log (سجل المدخلات)
export const logsTable = pgTable("logs", {
  id: serial("id").primaryKey(),
  userId: integer("user_id").notNull(),
  action: text("action").notNull(), // create | update | delete
  entityType: text("entity_type").notNull(),
  entityId: integer("entity_id").notNull(),
  description: text("description").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

// One periodic WhatsApp report configuration per manager.
export const whatsappReportSettingsTable = pgTable(
  "whatsapp_report_settings",
  {
    id: serial("id").primaryKey(),
    managerId: integer("manager_id").notNull(),
    recipientPhone: text("recipient_phone").notNull(),
    reportType: text("report_type").notNull(), // formwork_supervisor | pour_supervisor | accountant
    reportUserId: integer("report_user_id").notNull(),
    enabled: boolean("enabled").notNull().default(false),
    scheduleType: text("schedule_type").notNull().default("monthly"), // daily | weekly | monthly
    scheduleDay: integer("schedule_day").notNull().default(1), // weekday 0-6 or month day 1-28
    sendHour: integer("send_hour").notNull().default(8),
    sendMinute: integer("send_minute").notNull().default(0),
    periodType: text("period_type").notNull().default("days"), // days | since_last
    periodDays: integer("period_days").notNull().default(7),
    timezone: text("timezone").notNull().default("Asia/Amman"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("whatsapp_report_settings_manager_id_unique").on(table.managerId)],
);

export const whatsappReportDeliveriesTable = pgTable(
  "whatsapp_report_deliveries",
  {
    id: serial("id").primaryKey(),
    settingsId: integer("settings_id").notNull(),
    dedupeKey: text("dedupe_key").notNull(),
    kind: text("kind").notNull().default("scheduled"), // scheduled | manual
    periodFrom: date("period_from", { mode: "string" }).notNull(),
    periodTo: date("period_to", { mode: "string" }).notNull(),
    status: text("status").notNull().default("pending"), // pending | sent | failed
    messageId: text("message_id"),
    errorMessage: text("error_message"),
    attemptCount: integer("attempt_count").notNull().default(1),
    claimToken: text("claim_token"),
    attemptedAt: timestamp("attempted_at", { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp("completed_at", { withTimezone: true }),
  },
  (table) => [unique("whatsapp_report_deliveries_dedupe_key_unique").on(table.dedupeKey)],
);

export const insertFormworkEntrySchema = createInsertSchema(formworkEntriesTable).omit({ id: true, createdAt: true });
export const insertPourEntrySchema = createInsertSchema(pourEntriesTable).omit({ id: true, createdAt: true });
export const insertCostSchema = createInsertSchema(costsTable).omit({ id: true, createdAt: true });
export const insertBudgetSchema = createInsertSchema(budgetsTable).omit({ id: true, createdAt: true });
export const insertAccountantPaymentSchema = createInsertSchema(accountantPaymentsTable).omit({ id: true, createdAt: true });
export const insertPaymentSchema = createInsertSchema(paymentsTable).omit({ id: true, createdAt: true });
export const insertWhatsAppReportSettingsSchema = createInsertSchema(whatsappReportSettingsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type FormworkEntryRow = typeof formworkEntriesTable.$inferSelect;
export type PourEntryRow = typeof pourEntriesTable.$inferSelect;
export type CostRow = typeof costsTable.$inferSelect;
export type BudgetRow = typeof budgetsTable.$inferSelect;
export type AccountantPaymentRow = typeof accountantPaymentsTable.$inferSelect;
export type PaymentRow = typeof paymentsTable.$inferSelect;
export type LogRow = typeof logsTable.$inferSelect;
export type WhatsAppReportSettingsRow = typeof whatsappReportSettingsTable.$inferSelect;
export type WhatsAppReportDeliveryRow = typeof whatsappReportDeliveriesTable.$inferSelect;
export type InsertFormworkEntry = z.infer<typeof insertFormworkEntrySchema>;
