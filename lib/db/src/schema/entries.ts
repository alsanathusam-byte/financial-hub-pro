import { pgTable, text, serial, integer, timestamp, numeric, date } from "drizzle-orm/pg-core";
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
  description: text("description").notNull(),
  status: text("status").notNull().default("submitted"),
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
  invoicePhotoUrl: text("invoice_photo_url"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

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

export const insertFormworkEntrySchema = createInsertSchema(formworkEntriesTable).omit({ id: true, createdAt: true });
export const insertPourEntrySchema = createInsertSchema(pourEntriesTable).omit({ id: true, createdAt: true });
export const insertCostSchema = createInsertSchema(costsTable).omit({ id: true, createdAt: true });
export const insertBudgetSchema = createInsertSchema(budgetsTable).omit({ id: true, createdAt: true });
export const insertAccountantPaymentSchema = createInsertSchema(accountantPaymentsTable).omit({ id: true, createdAt: true });
export const insertPaymentSchema = createInsertSchema(paymentsTable).omit({ id: true, createdAt: true });
export type FormworkEntryRow = typeof formworkEntriesTable.$inferSelect;
export type PourEntryRow = typeof pourEntriesTable.$inferSelect;
export type CostRow = typeof costsTable.$inferSelect;
export type BudgetRow = typeof budgetsTable.$inferSelect;
export type AccountantPaymentRow = typeof accountantPaymentsTable.$inferSelect;
export type PaymentRow = typeof paymentsTable.$inferSelect;
export type LogRow = typeof logsTable.$inferSelect;
export type InsertFormworkEntry = z.infer<typeof insertFormworkEntrySchema>;
