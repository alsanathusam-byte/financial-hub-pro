import { index, integer, numeric, pgTable, serial, text, timestamp, uniqueIndex, date } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Vendor-submitted invoices remain outside the accounting ledger until manager approval.
export const supplierInvoiceSubmissionsTable = pgTable("supplier_invoice_submissions", {
  id: serial("id").primaryKey(),
  supplierId: integer("supplier_id").notNull(),
  projectId: integer("project_id").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  description: text("description").notNull(),
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  invoiceGroups: text("invoice_groups").notNull(),
  invoicePhotoUrls: text("invoice_photo_urls").notNull().default("[]"),
  status: text("status").notNull().default("pending"),
  costId: integer("cost_id").unique(),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  index("supplier_invoice_submissions_supplier_idx").on(table.supplierId, table.createdAt),
  index("supplier_invoice_submissions_project_idx").on(table.projectId, table.status),
]);

// One negotiation tracks the latest state for an invoice line; messages retain the full price history.
export const supplierInvoiceNegotiationsTable = pgTable("supplier_invoice_negotiations", {
  id: serial("id").primaryKey(),
  submissionId: integer("submission_id").notNull(),
  groupIndex: integer("group_index").notNull(),
  itemIndex: integer("item_index").notNull(),
  status: text("status").notNull().default("awaiting_supplier"),
  requestedUnitPrice: numeric("requested_unit_price", { precision: 12, scale: 3 }),
  proposedUnitPrice: numeric("proposed_unit_price", { precision: 12, scale: 3 }),
  agreedUnitPrice: numeric("agreed_unit_price", { precision: 12, scale: 3 }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow().$onUpdate(() => new Date()),
}, (table) => [
  uniqueIndex("supplier_invoice_negotiations_line_unique").on(table.submissionId, table.groupIndex, table.itemIndex),
  index("supplier_invoice_negotiations_submission_idx").on(table.submissionId),
]);

export const supplierInvoiceMessagesTable = pgTable("supplier_invoice_messages", {
  id: serial("id").primaryKey(),
  negotiationId: integer("negotiation_id").notNull(),
  senderId: integer("sender_id").notNull(),
  action: text("action").notNull(),
  body: text("body").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("supplier_invoice_messages_negotiation_idx").on(table.negotiationId, table.createdAt),
]);

export const insertSupplierInvoiceSubmissionSchema = createInsertSchema(supplierInvoiceSubmissionsTable)
  .omit({ id: true, createdAt: true, updatedAt: true });
export type SupplierInvoiceSubmissionRow = typeof supplierInvoiceSubmissionsTable.$inferSelect;
export type SupplierInvoiceNegotiationRow = typeof supplierInvoiceNegotiationsTable.$inferSelect;
export type SupplierInvoiceMessageRow = typeof supplierInvoiceMessagesTable.$inferSelect;
export type InsertSupplierInvoiceSubmission = z.infer<typeof insertSupplierInvoiceSubmissionSchema>;
