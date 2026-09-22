import { pgTable, serial, text, integer, timestamp, numeric, date, boolean } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod/v4";

// Employees are deliberately independent from users and craftsmen. They do
// not receive login accounts and their salary payments are not project costs.
export const employeesTable = pgTable("employees", {
  id: serial("id").primaryKey(),
  name: text("name").notNull(),
  monthlySalary: numeric("monthly_salary", { precision: 12, scale: 3 }).notNull(),
  active: boolean("active").notNull().default(true),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const employeePaymentsTable = pgTable("employee_payments", {
  id: serial("id").primaryKey(),
  employeeId: integer("employee_id").notNull(),
  date: date("date", { mode: "string" }).notNull(),
  month: text("month").notNull(), // Accounting month in YYYY-MM format.
  amount: numeric("amount", { precision: 12, scale: 3 }).notNull(),
  notes: text("notes"),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const insertEmployeeSchema = createInsertSchema(employeesTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export const insertEmployeePaymentSchema = createInsertSchema(employeePaymentsTable).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type Employee = typeof employeesTable.$inferSelect;
export type EmployeePayment = typeof employeePaymentsTable.$inferSelect;
export type InsertEmployee = z.infer<typeof insertEmployeeSchema>;
export type InsertEmployeePayment = z.infer<typeof insertEmployeePaymentSchema>;