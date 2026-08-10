import { pgTable, text, serial, boolean, timestamp, numeric } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

export const craftsmenTable = pgTable("craftsmen", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  category: text("category").notNull(), // formwork_worker | pour_worker | other
  phone: text("phone"),
  defaultDailyWage: numeric("default_daily_wage", { precision: 12, scale: 3 }),
  active: boolean("active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertCraftsmanSchema = createInsertSchema(craftsmenTable).omit({ id: true, createdAt: true });
export type InsertCraftsman = z.infer<typeof insertCraftsmanSchema>;
export type Craftsman = typeof craftsmenTable.$inferSelect;
