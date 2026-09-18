import { pgTable, serial, integer, text, timestamp } from "drizzle-orm/pg-core";

export const costInquiriesTable = pgTable("cost_inquiries", {
  id: serial("id").primaryKey(),
  projectId: integer("project_id").notNull(),
  costId: integer("cost_id").notNull(),
  ownerId: integer("owner_id").notNull(),
  createdBy: integer("created_by").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const costInquiryMessagesTable = pgTable("cost_inquiry_messages", {
  id: serial("id").primaryKey(),
  inquiryId: integer("inquiry_id").notNull(),
  senderId: integer("sender_id").notNull(),
  body: text("body").notNull().default(""),
  audioUrl: text("audio_url"),
  readAt: timestamp("read_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

export type CostInquiry = typeof costInquiriesTable.$inferSelect;
export type CostInquiryMessage = typeof costInquiryMessagesTable.$inferSelect;