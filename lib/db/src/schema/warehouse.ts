import { pgTable, text, serial, integer, timestamp, numeric, date, boolean, unique } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// The warehouse has its own movement ledger. Costs may reference an issue as a
// project-facing projection, but receipts and issues remain independent records.
export const warehouseMaterialsTable = pgTable(
  "warehouse_materials",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    normalizedName: text("normalized_name").notNull(),
    unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
    active: boolean("active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [unique("warehouse_materials_normalized_name_unique").on(table.normalizedName)],
);

export const warehouseReceiptsTable = pgTable("warehouse_receipts", {
  id: serial("id").primaryKey(),
  receiptType: text("receipt_type").notNull().default("invoice"), // invoice | supplier_order
  date: date("date", { mode: "string" }).notNull(),
  supplierName: text("supplier_name"),
  invoicePhotoUrl: text("invoice_photo_url"),
  printedTotal: numeric("printed_total", { precision: 12, scale: 3 }),
  notes: text("notes"),
  analysisSnapshot: text("analysis_snapshot"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const warehouseReceiptItemsTable = pgTable("warehouse_receipt_items", {
  id: serial("id").primaryKey(),
  receiptId: integer("receipt_id").notNull(),
  materialId: integer("material_id").notNull(),
  itemName: text("item_name").notNull(),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
  printedTotal: numeric("printed_total", { precision: 12, scale: 3 }),
  calculatedTotal: numeric("calculated_total", { precision: 12, scale: 3 }),
  difference: numeric("difference", { precision: 12, scale: 3 }),
  hasMismatch: boolean("has_mismatch").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const warehouseIssuesTable = pgTable("warehouse_issues", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  totalAmount: numeric("total_amount", { precision: 12, scale: 3 }).notNull(),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const warehouseIssueItemsTable = pgTable("warehouse_issue_items", {
  id: serial("id").primaryKey(),
  issueId: integer("issue_id").notNull(),
  materialId: integer("material_id").notNull(),
  itemName: text("item_name").notNull(),
  quantity: numeric("quantity", { precision: 12, scale: 3 }).notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
  totalPrice: numeric("total_price", { precision: 12, scale: 3 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertWarehouseMaterialSchema = createInsertSchema(warehouseMaterialsTable).omit({ id: true, createdAt: true, updatedAt: true });
export const insertWarehouseReceiptSchema = createInsertSchema(warehouseReceiptsTable).omit({ id: true, createdAt: true });
export const insertWarehouseReceiptItemSchema = createInsertSchema(warehouseReceiptItemsTable).omit({ id: true, createdAt: true });
export const insertWarehouseIssueSchema = createInsertSchema(warehouseIssuesTable).omit({ id: true, createdAt: true });
export const insertWarehouseIssueItemSchema = createInsertSchema(warehouseIssueItemsTable).omit({ id: true, createdAt: true });

export type WarehouseMaterial = typeof warehouseMaterialsTable.$inferSelect;
export type WarehouseReceipt = typeof warehouseReceiptsTable.$inferSelect;
export type WarehouseReceiptItem = typeof warehouseReceiptItemsTable.$inferSelect;
export type WarehouseIssue = typeof warehouseIssuesTable.$inferSelect;
export type WarehouseIssueItem = typeof warehouseIssueItemsTable.$inferSelect;
export type InsertWarehouseReceipt = z.infer<typeof insertWarehouseReceiptSchema>;