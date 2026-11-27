import { pgTable, serial, integer, date, text, numeric, jsonb, timestamp, index } from "drizzle-orm/pg-core";

export type SiteMeasurementRoom = {
  roomName: string;
  length: number | null;
  width: number | null;
  quantity: number | null;
  calculatedQuantity: number;
};

export type SiteMeasurementExtra = {
  description: string;
  amount: number;
};

export const siteMeasurementsTable = pgTable("site_measurements", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  trade: text("trade").notNull(),
  title: text("title").notNull(),
  unit: text("unit").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
  rooms: jsonb("rooms").$type<SiteMeasurementRoom[]>().notNull(),
  extras: jsonb("extras").$type<SiteMeasurementExtra[]>().notNull().default([]),
  notes: text("notes"),
  totalQuantity: numeric("total_quantity", { precision: 12, scale: 3 }).notNull(),
  extrasTotal: numeric("extras_total", { precision: 12, scale: 3 }).notNull().default("0"),
  total: numeric("total", { precision: 12, scale: 3 }).notNull(),
  costId: integer("cost_id"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("site_measurements_project_date_idx").on(table.projectId, table.date),
  index("site_measurements_created_by_idx").on(table.createdBy),
]);

export type SiteMeasurementRow = typeof siteMeasurementsTable.$inferSelect;
