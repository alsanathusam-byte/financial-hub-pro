import { integer, numeric, pgTable, serial, unique } from "drizzle-orm/pg-core";
import { craftsmenTable } from "./craftsmen";
import { pourEntriesTable } from "./entries";

export const pourEntryWorkersTable = pgTable(
  "pour_entry_workers",
  {
    id: serial("id").primaryKey(),
    pourEntryId: integer("pour_entry_id")
      .notNull()
      .references(() => pourEntriesTable.id, { onDelete: "cascade" }),
    craftsmanId: integer("craftsman_id")
      .notNull()
      .references(() => craftsmenTable.id, { onDelete: "restrict" }),
    dailyWage: numeric("daily_wage", { precision: 12, scale: 3 }).notNull(),
  },
  (table) => [
    unique("pour_entry_workers_entry_craftsman_unique").on(table.pourEntryId, table.craftsmanId),
  ],
);