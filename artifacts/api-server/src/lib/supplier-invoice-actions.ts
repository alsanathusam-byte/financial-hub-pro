import { inArray } from "drizzle-orm";
import {
  db,
  supplierInvoiceNegotiationsTable,
  supplierInvoiceSubmissionsTable,
} from "@workspace/db";

type InvoiceRow = Pick<
  typeof supplierInvoiceSubmissionsTable.$inferSelect,
  "id" | "status"
>;

export type SupplierInvoiceActionCounts = {
  managerActionCount: number;
  supplierActionCount: number;
};

export async function getSupplierInvoiceActionCounts(
  invoices: InvoiceRow[],
): Promise<Map<number, SupplierInvoiceActionCounts>> {
  const result = new Map<number, SupplierInvoiceActionCounts>();
  for (const invoice of invoices) {
    result.set(invoice.id, { managerActionCount: 0, supplierActionCount: 0 });
  }
  const pending = invoices.filter((invoice) => invoice.status === "pending");
  if (!pending.length) return result;

  const negotiations = await db
    .select({
      submissionId: supplierInvoiceNegotiationsTable.submissionId,
      status: supplierInvoiceNegotiationsTable.status,
    })
    .from(supplierInvoiceNegotiationsTable)
    .where(inArray(
      supplierInvoiceNegotiationsTable.submissionId,
      pending.map((invoice) => invoice.id),
    ));

  for (const negotiation of negotiations) {
    const counts = result.get(negotiation.submissionId)!;
    if (negotiation.status === "awaiting_supplier") counts.supplierActionCount += 1;
    if (negotiation.status === "awaiting_manager") counts.managerActionCount += 1;
  }

  for (const invoice of pending) {
    const counts = result.get(invoice.id)!;
    const hasUnresolvedNegotiation =
      counts.managerActionCount > 0 || counts.supplierActionCount > 0;
    // A new invoice, or one whose negotiations are all agreed, awaits approval.
    if (!hasUnresolvedNegotiation) counts.managerActionCount = 1;
  }
  return result;
}

export function emptySupplierInvoiceActionCounts(): SupplierInvoiceActionCounts {
  return { managerActionCount: 0, supplierActionCount: 0 };
}
