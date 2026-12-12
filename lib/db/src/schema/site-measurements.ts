import { pgTable, serial, integer, date, text, numeric, jsonb, timestamp, index } from "drizzle-orm/pg-core";

/**
 * Measurement methods (طرق الكيل):
 * - room_walls: room walls by perimeter, 2×(L+W)×H
 * - facade: walls/facades outside rooms, L×H
 * - area: plain area, L×W
 * - floor_skirting: room floor without wall tiles, L×W×1.5 (instead of skirting)
 * - wet_room: kitchens/bathrooms, floor L×W + walls 2×(L+W)×H
 * - volume: excavation/backfill, L×W×H
 * - linear: linear meters, L
 * - count: number of units (e.g. footings)
 * - lump_sum: fixed quantity/lump sum
 * - bone_terrace: uncovered terrace area multiplied by 2/3
 * - stair_steps: number of steps multiplied by the length of one step
 */
export type SiteMeasurementMethod =
  | "room_walls"
  | "facade"
  | "area"
  | "floor_skirting"
  | "wet_room"
  | "volume"
  | "linear"
  | "count"
  | "lump_sum"
  | "bone_terrace"
  | "stair_steps";

export type SiteMeasurementItem = {
  name: string;
  method: SiteMeasurementMethod;
  length: number | null;
  width: number | null;
  height: number | null;
  quantity: number | null;
  repeat: number;
  deduction: number;
  unit: string;
  calculatedQuantity: number;
  unitPrice: number;
  amount: number;
};

/** Shape saved by the first version of the measurement book (single unit and price per measurement). */
export type LegacySiteMeasurementRoom = {
  roomName: string;
  length: number | null;
  width: number | null;
  quantity: number | null;
  calculatedQuantity: number;
};

export type SiteMeasurementRoom = LegacySiteMeasurementRoom;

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
  // For new records: the shared unit/price when all items match, otherwise "mixed" / 0.
  unit: text("unit").notNull(),
  unitPrice: numeric("unit_price", { precision: 12, scale: 3 }).notNull(),
  // Holds SiteMeasurementItem[] for new records; older records hold LegacySiteMeasurementRoom[].
  rooms: jsonb("rooms").$type<Array<SiteMeasurementItem | LegacySiteMeasurementRoom>>().notNull(),
  extras: jsonb("extras").$type<SiteMeasurementExtra[]>().notNull().default([]),
  notes: text("notes"),
  totalQuantity: numeric("total_quantity", { precision: 12, scale: 3 }).notNull(),
  extrasTotal: numeric("extras_total", { precision: 12, scale: 3 }).notNull().default("0"),
  total: numeric("total", { precision: 12, scale: 3 }).notNull(),
  craftsmanId: integer("craftsman_id"),
  costId: integer("cost_id"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  index("site_measurements_project_date_idx").on(table.projectId, table.date),
  index("site_measurements_created_by_idx").on(table.createdBy),
]);

export type SiteMeasurementRow = typeof siteMeasurementsTable.$inferSelect;
