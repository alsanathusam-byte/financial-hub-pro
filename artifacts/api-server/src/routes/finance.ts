import { Router, type IRouter, type Response } from "express";
import { and, eq, gte, lte, desc, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import {
  accountantPaymentsTable,
  craftsmenTable,
  db,
  costsTable,
  budgetsTable,
  formworkEntriesTable,
  paymentsTable,
  projectsTable,
  suppliersTable,
  pourEntriesTable,
  usersTable,
  warehouseIssueItemsTable,
  warehouseIssuesTable,
} from "@workspace/db";
import {
  CreateCostBody,
  UpdateCostBody,
  CreateBudgetBody,
  UpdateBudgetBody,
  CreateAccountantPaymentBody,
  UpdateAccountantPaymentBody,
  CreatePaymentBody,
  TransferProjectCostBody,
  UpdatePaymentBody,
} from "@workspace/api-zod";
import { getUserProjectIds, requireAuth, requireRole, type AuthedRequest } from "../lib/auth";
import { addLog } from "../lib/audit";
import {
  compressInvoiceImage,
  deleteObject,
  downloadObject,
  getObjectFile,
  getStoredObjectKey,
  listObjects,
  saveObject,
} from "../lib/storage";
import { logger } from "../lib/logger";
import { signObject } from "../lib/sign";
import { lookupNames } from "./entries";
import { WAREHOUSE_LOCK } from "../lib/warehouse";

function appendNotes(description: string, notes?: string | null): string {
  const trimmedNotes = notes?.trim();
  return trimmedNotes ? `${description} — الوصف: ${trimmedNotes}` : description;
}

const router: IRouter = Router();

type Names = Awaited<ReturnType<typeof lookupNames>>;

function parseInvoicePhotoUrls(value: string | null): string[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed) && parsed.every((url): url is string => typeof url === "string" && url.length > 0)) {
      return parsed;
    }
  } catch {
    // Older records store one URL directly rather than as JSON.
  }
  return [value];
}

function serializeInvoicePhotoUrls(urls: string[] | undefined): string | null {
  if (!urls || urls.length === 0) return null;
  return urls.length === 1 ? urls[0] : JSON.stringify(urls);
}

function getStoredCostPhotoUrls(row: {
  invoicePhotoUrl: string | null;
  invoiceGroups: string | null;
  invoiceItems: string | null;
  amount: string | number;
}): string[] {
  const directUrls = parseInvoicePhotoUrls(row.invoicePhotoUrl);
  const groups = parseCostInvoiceGroups(row.invoiceGroups, directUrls, Number(row.amount));
  const fallbackGroups = groups.length > 0
    ? groups
    : parseCostInvoiceGroups(row.invoiceItems, directUrls, Number(row.amount));
  return [...new Set([
    ...directUrls,
    ...fallbackGroups.flatMap((group) => group.invoicePhotoUrl ? [group.invoicePhotoUrl] : []),
  ])];
}

export type ApiCostItem = {
  itemName: string;
  quantity: number | null;
  unitPrice: number | null;
  totalPrice: number | null;
  printedTotal?: number | null;
  calculatedTotal?: number | null;
  difference?: number | null;
  hasMismatch?: boolean;
};

export type ApiCostInvoiceGroup = {
  invoiceIndex: number;
  invoicePhotoUrl: string | null;
  invoiceTotal: number | null;
  items: ApiCostItem[];
  subtotal: number;
};

const INVOICE_MISMATCH_TOLERANCE = 0.01;
const INVOICE_RETENTION_MS = 2 * 365 * 24 * 60 * 60 * 1000;
const INVOICE_COMPRESSION_VERSION = "1";

type InvoiceMigrationResult = {
  scanned: number;
  migrated: number;
  skipped: number;
  failed: number;
  failures: Array<{ key: string; reason: string }>;
};

type InvoicePhotoRow = {
  id: number;
  invoicePhotoUrl: string | null;
  invoiceGroups: string | null;
  invoiceItems: string | null;
};

function replaceStoredInvoiceUrl(value: string, oldKey: string, newKey: string): string {
  if (getStoredObjectKey(value) !== oldKey) return value;
  const marker = "/api/objects/";
  const markerIndex = value.indexOf(marker);
  if (markerIndex < 0) return value;
  const name = newKey.slice("invoices/".length);
  return `${value.slice(0, markerIndex + marker.length)}${newKey}?sig=${signObject(name)}`;
}

function replacePhotoUrlsInValue(value: unknown, oldKey: string, newKey: string): { value: unknown; changed: boolean } {
  if (typeof value === "string") {
    const replaced = replaceStoredInvoiceUrl(value, oldKey, newKey);
    return { value: replaced, changed: replaced !== value };
  }
  if (Array.isArray(value)) {
    let changed = false;
    const replaced = value.map((item) => {
      const result = replacePhotoUrlsInValue(item, oldKey, newKey);
      changed ||= result.changed;
      return result.value;
    });
    return { value: replaced, changed };
  }
  if (value && typeof value === "object") {
    let changed = false;
    const replaced: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) {
      const result = replacePhotoUrlsInValue(item, oldKey, newKey);
      changed ||= result.changed;
      replaced[key] = result.value;
    }
    return { value: replaced, changed };
  }
  return { value, changed: false };
}

function replacePhotoUrlsInSerializedValue(
  serialized: string | null,
  oldKey: string,
  newKey: string,
): string | null {
  if (serialized === null) return null;
  const direct = replaceStoredInvoiceUrl(serialized, oldKey, newKey);
  if (direct !== serialized) return direct;
  try {
    const parsed: unknown = JSON.parse(serialized);
    const replaced = replacePhotoUrlsInValue(parsed, oldKey, newKey);
    return replaced.changed ? JSON.stringify(replaced.value) : serialized;
  } catch {
    return serialized;
  }
}

function replacePhotoReferences(
  row: InvoicePhotoRow,
  oldKey: string,
  newKey: string,
): {
  invoicePhotoUrl: string | null;
  invoiceGroups: string | null;
  invoiceItems: string | null;
  changed: boolean;
} {
  const invoicePhotoUrl = replacePhotoUrlsInSerializedValue(row.invoicePhotoUrl, oldKey, newKey);
  const invoiceGroups = replacePhotoUrlsInSerializedValue(row.invoiceGroups, oldKey, newKey);
  const invoiceItems = replacePhotoUrlsInSerializedValue(row.invoiceItems, oldKey, newKey);
  return {
    invoicePhotoUrl,
    invoiceGroups,
    invoiceItems,
    changed: invoicePhotoUrl !== row.invoicePhotoUrl
      || invoiceGroups !== row.invoiceGroups
      || invoiceItems !== row.invoiceItems,
  };
}

let invoiceMigrationInFlight: Promise<InvoiceMigrationResult> | null = null;

async function runLegacyInvoiceImageMigration(): Promise<InvoiceMigrationResult> {
  let rows = await db
    .select({
      id: costsTable.id,
      invoicePhotoUrl: costsTable.invoicePhotoUrl,
      invoiceGroups: costsTable.invoiceGroups,
      invoiceItems: costsTable.invoiceItems,
      amount: costsTable.amount,
    })
    .from(costsTable);
  const referencedKeys = [...new Set(rows.flatMap((row) => getStoredCostPhotoUrls(row)
    .map(getStoredObjectKey)
    .filter((key): key is string => Boolean(key))))];
  let migrated = 0;
  let skipped = 0;
  let failed = 0;
  const failures: Array<{ key: string; reason: string }> = [];

  for (const oldKey of referencedKeys) {
    try {
      const sourceFile = getObjectFile(oldKey);
      const [sourceMetadata] = await sourceFile.getMetadata();
      if (sourceMetadata.metadata?.invoiceCompressionVersion === INVOICE_COMPRESSION_VERSION) {
        skipped += 1;
        continue;
      }
      const original = await downloadObject(oldKey);
      const compressed = await compressInvoiceImage(original);
      if (compressed.length >= original.length) {
        await sourceFile.setMetadata({
          metadata: {
            ...(sourceMetadata.metadata ?? {}),
            invoiceCompressionVersion: INVOICE_COMPRESSION_VERSION,
            invoiceCompressionStatus: "already-optimal",
          },
        });
        skipped += 1;
        continue;
      }

      const newKey = await saveObject("invoices", compressed, "image/jpeg", ".jpg", {
        metadata: {
          invoiceCompressionVersion: INVOICE_COMPRESSION_VERSION,
          invoiceCompressionSource: oldKey,
        },
      });
      const [newMetadata] = await getObjectFile(newKey).getMetadata();
      if (
        newMetadata.contentType !== "image/jpeg"
        || newMetadata.metadata?.invoiceCompressionVersion !== INVOICE_COMPRESSION_VERSION
      ) {
        await deleteObject(newKey);
        throw new Error("النسخة المضغوطة لا تحمل بيانات عرض صالحة");
      }

      try {
        await db.transaction(async (tx) => {
          let updated = 0;
          for (const row of rows) {
            const replacement = replacePhotoReferences(row, oldKey, newKey);
            if (!replacement.changed) continue;
            const [updatedRow] = await tx
              .update(costsTable)
              .set({
                invoicePhotoUrl: replacement.invoicePhotoUrl,
                invoiceGroups: replacement.invoiceGroups,
                invoiceItems: replacement.invoiceItems,
              })
              .where(and(
                eq(costsTable.id, row.id),
                row.invoicePhotoUrl === null
                  ? isNull(costsTable.invoicePhotoUrl)
                  : eq(costsTable.invoicePhotoUrl, row.invoicePhotoUrl),
                row.invoiceGroups === null
                  ? isNull(costsTable.invoiceGroups)
                  : eq(costsTable.invoiceGroups, row.invoiceGroups),
                row.invoiceItems === null
                  ? isNull(costsTable.invoiceItems)
                  : eq(costsTable.invoiceItems, row.invoiceItems),
              ))
              .returning({ id: costsTable.id });
            if (!updatedRow) {
              throw new Error(`تغير سجل التكلفة ${row.id} أثناء الترحيل`);
            }
            updated += 1;
          }
          if (updated === 0) {
            throw new Error("لم يعد الملف مرتبطًا بسجل تكلفة");
          }
        });
      } catch (error) {
        await deleteObject(newKey).catch(() => undefined);
        throw error;
      }
      rows = rows.map((row) => {
        const replacement = replacePhotoReferences(row, oldKey, newKey);
        return replacement.changed
          ? { ...row, ...replacement }
          : row;
      });
      migrated += 1;
    } catch (error) {
      failed += 1;
      const reason = error instanceof Error ? error.message : String(error);
      failures.push({ key: oldKey, reason });
      logger.error({ err: error, invoiceObjectKey: oldKey }, "Invoice image migration skipped");
    }
  }

  return {
    scanned: referencedKeys.length,
    migrated,
    skipped,
    failed,
    failures,
  };
}

export function migrateLegacyInvoiceImages(): Promise<InvoiceMigrationResult> {
  if (!invoiceMigrationInFlight) {
    invoiceMigrationInFlight = runLegacyInvoiceImageMigration().finally(() => {
      invoiceMigrationInFlight = null;
    });
  }
  return invoiceMigrationInFlight;
}

export async function cleanupExpiredInvoiceImages(): Promise<{ scanned: number; deleted: number }> {
  const rows = await db
    .select({
      invoicePhotoUrl: costsTable.invoicePhotoUrl,
      invoiceGroups: costsTable.invoiceGroups,
      invoiceItems: costsTable.invoiceItems,
      amount: costsTable.amount,
    })
    .from(costsTable);
  const referencedKeys = new Set(
    rows.flatMap((row) => getStoredCostPhotoUrls(row)
      .map(getStoredObjectKey)
      .filter((key): key is string => Boolean(key))),
  );
  const objects = await listObjects("invoices");
  const cutoff = Date.now() - INVOICE_RETENTION_MS;
  let deleted = 0;

  for (const object of objects) {
    if (referencedKeys.has(object.key)) continue;
    const [metadata] = await object.file.getMetadata();
    const createdAt = metadata.timeCreated ? Date.parse(metadata.timeCreated) : NaN;
    if (!Number.isFinite(createdAt) || createdAt > cutoff) continue;
    await deleteObject(object.key);
    deleted += 1;
  }

  return { scanned: objects.length, deleted };
}

router.post(
  "/invoice-storage/migrate",
  requireAuth,
  requireRole("manager"),
  async (_req: AuthedRequest, res: Response): Promise<void> => {
    const result = await migrateLegacyInvoiceImages();
    res.json(result);
  },
);

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

export function signedCostAmount(cost: Pick<typeof costsTable.$inferSelect, "amount" | "isReturned">): number {
  const amount = Number(cost.amount);
  return cost.isReturned ? -amount : amount;
}

export function resolveCostCraftsmanId(
  cost: Pick<typeof costsTable.$inferSelect, "craftsmanId" | "category" | "description">,
  names: Names,
): number | null {
  if (cost.craftsmanId != null) return cost.craftsmanId;
  if (cost.category !== "other_craftsman") return null;

  // Older manager-entered craftsman costs stored the craftsman's name as
  // "Name — description" but did not persist craftsmanId.
  const matches = [...names.craftsmen.entries()]
    .filter(([, name]) => cost.description.startsWith(`${name} — `));
  return matches.length === 1 ? matches[0]![0] : null;
}

function normalizeCostItem(item: ApiCostItem): ApiCostItem {
  const calculatedTotal = item.quantity !== null && item.quantity >= 0
    && item.unitPrice !== null && item.unitPrice >= 0
    ? roundMoney(item.quantity * item.unitPrice)
    : null;
  const printedTotal = item.printedTotal ?? null;
  const difference = printedTotal !== null && calculatedTotal !== null
    ? roundMoney(printedTotal - calculatedTotal)
    : null;
  return {
    itemName: item.itemName.trim(),
    quantity: item.quantity ?? null,
    unitPrice: item.unitPrice ?? null,
    // Use the deterministic quantity × unit price result whenever possible.
    // Preserve an existing total only for legacy rows missing one of those inputs.
    totalPrice: calculatedTotal ?? item.totalPrice ?? null,
    printedTotal,
    calculatedTotal,
    difference,
    hasMismatch: difference !== null && Math.abs(difference) > INVOICE_MISMATCH_TOLERANCE,
  };
}

function parseCostItemsValue(value: unknown): ApiCostItem[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item): ApiCostItem[] => {
    if (!item || typeof item !== "object") return [];
    const raw = item as Record<string, unknown>;
    if (typeof raw.itemName !== "string" || !raw.itemName.trim()) return [];
    const asNumberOrNull = (candidate: unknown): number | null =>
      typeof candidate === "number" && Number.isFinite(candidate) ? candidate : null;
    return [normalizeCostItem({
      itemName: raw.itemName.trim(),
      quantity: asNumberOrNull(raw.quantity),
      unitPrice: asNumberOrNull(raw.unitPrice),
      totalPrice: asNumberOrNull(raw.totalPrice),
       printedTotal: asNumberOrNull(raw.printedTotal),
       calculatedTotal: asNumberOrNull(raw.calculatedTotal),
       difference: asNumberOrNull(raw.difference),
       hasMismatch: typeof raw.hasMismatch === "boolean" ? raw.hasMismatch : undefined,
    })];
  });
}

function parseCostItems(value: string | null): ApiCostItem[] {
  if (!value) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parseCostItemsValue(parsed);
    if (parsed && typeof parsed === "object") {
      const groups = (parsed as Record<string, unknown>)["invoiceGroups"];
      if (Array.isArray(groups)) {
        return groups.flatMap((group) => (
          group && typeof group === "object"
            ? parseCostItemsValue((group as Record<string, unknown>)["items"])
            : []
        ));
      }
    }
    return [];
  } catch {
    return [];
  }
}

function itemTotals(items: ApiCostItem[]): number {
  return roundMoney(items.reduce((total, item) => {
    const itemTotal = item.totalPrice;
    return itemTotal !== null && Number.isFinite(itemTotal) ? total + itemTotal : total;
  }, 0));
}

export function parseCostInvoiceGroups(
  value: string | null,
  photoUrls: string[],
  amount: number,
): ApiCostInvoiceGroup[] {
  let parsed: unknown = null;
  if (value) {
    try {
      parsed = JSON.parse(value);
    } catch {
      parsed = null;
    }
  }

  const rawGroups = Array.isArray(parsed)
    ? parsed.every((group) =>
      group
      && typeof group === "object"
      && Array.isArray((group as Record<string, unknown>)["items"]),
    )
      ? parsed
      : null
    : parsed && typeof parsed === "object"
      ? (parsed as Record<string, unknown>)["invoiceGroups"]
      : null;
  if (Array.isArray(rawGroups)) {
    const groups = rawGroups.map((group, index): ApiCostInvoiceGroup => {
      const raw = group && typeof group === "object" ? group as Record<string, unknown> : {};
      const items = parseCostItemsValue(raw["items"]);
      const explicitSubtotal = raw["subtotal"];
      const subtotal = items.length > 0
        ? itemTotals(items)
        : typeof explicitSubtotal === "number" && Number.isFinite(explicitSubtotal) && explicitSubtotal >= 0
          ? explicitSubtotal
          : 0;
      return {
        invoiceIndex: typeof raw["invoiceIndex"] === "number" && Number.isInteger(raw["invoiceIndex"])
          ? raw["invoiceIndex"]
          : index,
        invoicePhotoUrl: typeof raw["invoicePhotoUrl"] === "string" && raw["invoicePhotoUrl"]
          ? raw["invoicePhotoUrl"]
          : photoUrls[index] ?? null,
        invoiceTotal: typeof raw["invoiceTotal"] === "number"
          && Number.isFinite(raw["invoiceTotal"])
          && raw["invoiceTotal"] >= 0
          ? roundMoney(raw["invoiceTotal"])
          : null,
        items,
        subtotal,
      };
    });
    return [
      ...groups,
      ...photoUrls.slice(groups.length).map((invoicePhotoUrl, index) => ({
        invoiceIndex: groups.length + index,
        invoicePhotoUrl,
        invoiceTotal: null,
        items: [],
        subtotal: 0,
      })),
    ];
  }

  // Legacy records stored a flat array of items. Keep all of those items
  // together; there is no reliable boundary with which to repartition them.
  const legacyItems = parseCostItems(value);
  if (legacyItems.length > 0 || photoUrls.length > 0) {
    return [{
      invoiceIndex: 0,
      invoicePhotoUrl: photoUrls[0] ?? null,
      invoiceTotal: null,
      items: legacyItems,
      subtotal: itemTotals(legacyItems) || amount,
    }, ...photoUrls.slice(1).map((invoicePhotoUrl, index) => ({
      invoiceIndex: index + 1,
      invoicePhotoUrl,
      invoiceTotal: null,
      items: [],
      subtotal: 0,
    }))];
  }
  return [];
}

function serializeCostItems(items: ApiCostItem[] | undefined): string | null {
  if (!items || items.length === 0) return null;
  return JSON.stringify(items.map(normalizeCostItem));
}

function serializeCostInvoiceGroups(groups: ApiCostInvoiceGroup[] | undefined): string | null {
  if (!groups || groups.length === 0) return null;
  return JSON.stringify({
    invoiceGroups: groups.map((group, index) => {
      const items = group.items.map(normalizeCostItem);
      const subtotal = items.length > 0 ? itemTotals(items) : group.subtotal;
      return {
        invoiceIndex: group.invoiceIndex ?? index,
        invoicePhotoUrl: group.invoicePhotoUrl ?? null,
        invoiceTotal: group.invoiceTotal ?? null,
        items,
        subtotal,
      };
    }),
  });
}

function normalizeInvoiceGroups(groups: ApiCostInvoiceGroup[]): ApiCostInvoiceGroup[] {
  return groups.map((group, index) => {
    const items = group.items.map(normalizeCostItem);
    const subtotal = items.length > 0 ? itemTotals(items) : roundMoney(group.subtotal);
    return {
      invoiceIndex: group.invoiceIndex ?? index,
      invoicePhotoUrl: group.invoicePhotoUrl ?? null,
      invoiceTotal: group.invoiceTotal ?? null,
      items,
      subtotal,
    };
  });
}

function invoiceGroupsTotal(groups: ApiCostInvoiceGroup[]): number {
  return roundMoney(groups.reduce((sum, group) => sum + group.subtotal, 0));
}

export function toApiCost(c: typeof costsTable.$inferSelect, names: Names): Record<string, unknown> {
  const invoicePhotoUrls = parseInvoicePhotoUrls(c.invoicePhotoUrl);
  const columnInvoiceGroups = parseCostInvoiceGroups(c.invoiceGroups, invoicePhotoUrls, Number(c.amount));
  const invoiceGroups = c.invoiceGroups !== null
    ? columnInvoiceGroups
    : parseCostInvoiceGroups(c.invoiceItems, invoicePhotoUrls, Number(c.amount));
  const derivedAmount = invoiceGroups.some((group) => group.items.some((item) => item.totalPrice !== null))
    ? invoiceGroupsTotal(invoiceGroups)
    : Number(c.amount);
  const craftsmanId = resolveCostCraftsmanId(c, names);
  return {
    id: c.id,
    date: c.date,
    projectId: c.projectId,
    projectName: names.projects.get(c.projectId) ?? "",
    amount: derivedAmount,
    description: c.description,
    category: c.category,
    craftsmanId,
    craftsmanName: craftsmanId === null ? null : (names.craftsmen.get(craftsmanId) ?? null),
    supplierId: c.supplierId ?? null,
    supplierName: c.supplierName ?? null,
    items: parseCostItems(c.invoiceItems),
    invoiceGroups,
    invoicePhotoUrl: invoicePhotoUrls[0] ?? null,
    invoicePhotoUrls,
    isReturned: c.isReturned,
    affectsAccountBalance: c.affectsAccountBalance,
    movedToCosts: c.movedToCosts,
    transferSourceType: c.transferSourceType,
    transferSourceId: c.transferSourceId,
    warehouseIssueId: c.warehouseIssueId,
    createdBy: c.createdBy,
    createdByName: names.users.get(c.createdBy) ?? "",
    createdAt: c.createdAt.toISOString(),
  };
}

export function toApiBudget(b: typeof budgetsTable.$inferSelect, names: Names): Record<string, unknown> {
  return {
    id: b.id,
    date: b.date,
    amount: Number(b.amount),
    notes: b.notes,
    accountantId: b.accountantId,
    createdBy: b.createdBy,
    createdByName: names.users.get(b.createdBy) ?? "",
    createdAt: b.createdAt.toISOString(),
  };
}

export function toApiAccountantPayment(
  payment: typeof accountantPaymentsTable.$inferSelect,
  names: Names,
): Record<string, unknown> {
  return {
    id: payment.id,
    date: payment.date,
    amount: Number(payment.amount),
    accountantId: payment.accountantId,
    accountantName: names.users.get(payment.accountantId) ?? "",
    notes: payment.notes,
    source: payment.source,
    createdBy: payment.createdBy,
    createdByName: names.users.get(payment.createdBy) ?? "",
    createdAt: payment.createdAt.toISOString(),
  };
}

export function toApiPayment(p: typeof paymentsTable.$inferSelect, names: Names): Record<string, unknown> {
  return {
    id: p.id,
    date: p.date,
    amount: Number(p.amount),
    affectsAccountBalance: p.affectsAccountBalance,
    craftsmanId: p.craftsmanId,
    craftsmanName: p.craftsmanId == null ? null : (names.craftsmen.get(p.craftsmanId) ?? null),
    payeeUserId: p.payeeUserId,
    payeeUserName: p.payeeUserId == null ? null : (names.users.get(p.payeeUserId) ?? null),
    projectId: p.projectId,
    projectName: p.projectId == null ? null : (names.projects.get(p.projectId) ?? null),
    notes: p.notes,
    createdBy: p.createdBy,
    createdByName: names.users.get(p.createdBy) ?? "",
    createdAt: p.createdAt.toISOString(),
  };
}

function rangeFilters(
  req: AuthedRequest,
  table: typeof costsTable | typeof budgetsTable | typeof accountantPaymentsTable | typeof paymentsTable,
): SQL[] {
  const conditions: SQL[] = [];
  const from = typeof req.query["from"] === "string" ? req.query["from"] : undefined;
  const to = typeof req.query["to"] === "string" ? req.query["to"] : undefined;
  if (from) conditions.push(gte(table.date, from));
  if (to) conditions.push(lte(table.date, to));
  return conditions;
}

// Engineers can add project costs within assigned projects and only manage their own entries.
router.use("/costs", requireAuth, requireRole("manager", "accountant", "formwork_supervisor", "site_engineer"));
router.use("/budgets", requireAuth, requireRole("manager", "accountant"));
router.use("/accountant-payments", requireAuth, requireRole("manager", "accountant"));
router.use("/payments", requireAuth, requireRole("manager", "accountant"));

// Budget edits/deletes are manager-only (accountant can read).
router.use("/budgets", (req, res, next) => {
  if (req.method === "GET") {
    next();
    return;
  }
  requireRole("manager")(req as AuthedRequest, res, next);
});

// ---- Move formwork / pour work into the costs ledger ----
router.post(
  "/projects/:id/transfer-cost",
  requireAuth,
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const projectId = parseInt(String(req.params["id"]), 10);
    const parsed = TransferProjectCostBody.safeParse(req.body);
    if (!Number.isInteger(projectId) || !parsed.success || !Number.isInteger(parsed.data.sourceId)) {
      res.status(400).json({ message: "بيانات النقل غير صالحة" });
      return;
    }

    const { sourceId, sourceType } = parsed.data;
    const lockNamespace = sourceType === "formwork_entry" ? 4701 : sourceType === "pour_entry" ? 4702 : 4703;

    try {
      const result = await db.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${lockNamespace}, ${sourceId})`);

        if (sourceType === "cost") {
          const [cost] = await tx
            .update(costsTable)
            .set({
              movedToCosts: true,
              transferSourceType: "cost",
              transferSourceId: sourceId,
            })
            .where(
              and(
                eq(costsTable.id, sourceId),
                eq(costsTable.projectId, projectId),
                eq(costsTable.movedToCosts, false),
              ),
            )
            .returning();
          if (!cost) {
            const [source] = await tx
              .select({ movedToCosts: costsTable.movedToCosts })
              .from(costsTable)
              .where(and(eq(costsTable.id, sourceId), eq(costsTable.projectId, projectId)));
            return source ? { status: "already_moved" as const } : { status: "not_found" as const };
          }
          return { status: "transferred" as const, cost: cost! };
        }

        if (sourceType === "formwork_entry") {
          const [source] = await tx
            .update(formworkEntriesTable)
            .set({ movedToCosts: true })
            .where(
              and(
                eq(formworkEntriesTable.id, sourceId),
                eq(formworkEntriesTable.projectId, projectId),
                eq(formworkEntriesTable.movedToCosts, false),
              ),
            )
            .returning();
          if (!source) {
            const [existing] = await tx
              .select({ movedToCosts: formworkEntriesTable.movedToCosts })
              .from(formworkEntriesTable)
              .where(and(eq(formworkEntriesTable.id, sourceId), eq(formworkEntriesTable.projectId, projectId)));
            return existing ? { status: "already_moved" as const } : { status: "not_found" as const };
          }

          const [craftsman] = await tx
            .select({ name: craftsmenTable.name })
            .from(craftsmenTable)
            .where(eq(craftsmenTable.id, source.craftsmanId));
          const amount = Number(source.days) * Number(source.dailyWage) + Number(source.extraAmount);
          const description = [
            `يومية طوبار — ${craftsman?.name ?? "عامل"}`,
            `${Number(source.days)} يوم × ${Number(source.dailyWage).toFixed(3)} د.أ`,
            Number(source.extraAmount) > 0 ? `إضافي: ${Number(source.extraAmount).toFixed(3)} د.أ` : null,
            source.notes ? `ملاحظات: ${source.notes}` : null,
          ].filter(Boolean).join(" — ");
          const [cost] = await tx
            .insert(costsTable)
            .values({
              date: source.date,
              projectId,
              amount: String(amount),
              description,
              category: "labor",
              craftsmanId: source.craftsmanId,
              movedToCosts: true,
              transferSourceType: "formwork_entry",
              transferSourceId: sourceId,
              createdBy: source.createdBy,
            })
            .returning();
          return { status: "transferred" as const, cost: cost! };
        }

        const [source] = await tx
          .update(pourEntriesTable)
          .set({ movedToCosts: true })
          .where(
            and(
              eq(pourEntriesTable.id, sourceId),
              eq(pourEntriesTable.projectId, projectId),
              eq(pourEntriesTable.movedToCosts, false),
            ),
          )
          .returning();
        if (!source) {
          const [existing] = await tx
            .select({ movedToCosts: pourEntriesTable.movedToCosts })
            .from(pourEntriesTable)
            .where(and(eq(pourEntriesTable.id, sourceId), eq(pourEntriesTable.projectId, projectId)));
          return existing ? { status: "already_moved" as const } : { status: "not_found" as const };
        }

        const [cost] = await tx
          .insert(costsTable)
          .values({
            date: source.date,
            projectId,
            amount: String(source.cost),
            description: [
              `أعمال صب — ${source.description}`,
              `${Number(source.numDays)} يوم × ${Number(source.numWorkers)} عامل`,
            ].join(" — "),
            category: "labor",
            movedToCosts: true,
            transferSourceType: "pour_entry",
            transferSourceId: sourceId,
            createdBy: source.createdBy,
          })
          .returning();
        return { status: "transferred" as const, cost: cost! };
      });

      if (result.status === "not_found") {
        res.status(404).json({ message: "السجل غير موجود ضمن هذا المشروع" });
        return;
      }
      if (result.status === "already_moved") {
        res.status(409).json({ message: "تم نقل هذا السجل بالفعل إلى المصاريف والفواتير" });
        return;
      }

      await addLog(
        req.user!.id,
        "update",
        "cost",
        result.cost.id,
        `نقل ${sourceType === "formwork_entry" ? "يومية طوبار" : sourceType === "pour_entry" ? "إدخال صب" : "بند يدوي"} إلى المصاريف والفواتير`,
      );
      const names = await lookupNames();
      res.status(201).json(toApiCost(result.cost, names));
    } catch (error: unknown) {
      if ((error as { code?: string }).code === "23505") {
        res.status(409).json({ message: "تم نقل هذا السجل بالفعل إلى المصاريف والفواتير" });
        return;
      }
      throw error;
    }
  },
);

// ---- Costs ----
router.get("/costs", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, costsTable);
  const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
  if (projectId) conditions.push(eq(costsTable.projectId, projectId));
  if (req.user!.role === "site_engineer") {
    const assignedProjectIds = await getUserProjectIds(req.user!.id);
    if (assignedProjectIds.length === 0) {
      res.json([]);
      return;
    }
    conditions.push(inArray(costsTable.projectId, assignedProjectIds), eq(costsTable.createdBy, req.user!.id));
  }
  const rows = await db
    .select()
    .from(costsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(costsTable.date), desc(costsTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiCost(r, names)));
});

router.post("/costs", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateCostBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  if (req.user!.role === "site_engineer") {
    const assignedProjectIds = await getUserProjectIds(req.user!.id);
    const [project] = await db
      .select({ id: projectsTable.id, status: projectsTable.status })
      .from(projectsTable)
      .where(eq(projectsTable.id, d.projectId));
    if (!project || project.status === "archived" || !assignedProjectIds.includes(d.projectId)) {
      res.status(403).json({ message: "لا يمكنك إدخال مصروف على هذا المشروع" });
      return;
    }
  }
  if (d.isReturned !== undefined && req.user!.role !== "manager") {
    res.status(403).json({ message: "تحديد المصروف كمرتجع متاح للمدير فقط" });
    return;
  }
  if (d.affectsAccountBalance === false && req.user!.role !== "accountant") {
    res.status(403).json({ message: "استثناء المصروف من رصيد الحساب متاح للمحاسب فقط" });
    return;
  }
  let supplierName = d.supplierName?.trim() || null;
  if (d.supplierId !== undefined && d.supplierId !== null) {
    const [supplier] = await db
      .select({ id: suppliersTable.id, name: suppliersTable.name })
      .from(suppliersTable)
      .where(and(eq(suppliersTable.id, d.supplierId), eq(suppliersTable.active, true)));
    if (!supplier) {
      res.status(400).json({ message: "المورد المحدد غير موجود أو غير نشط" });
      return;
    }
    supplierName = supplier.name;
  }
  const invoicePhotoUrls = d.invoicePhotoUrls ?? (d.invoicePhotoUrl ? [d.invoicePhotoUrl] : undefined);
   const normalizedItems = d.items?.map(normalizeCostItem);
   const invoiceGroups = d.invoiceGroups === undefined
     ? undefined
     : normalizeInvoiceGroups(d.invoiceGroups.map((group) => ({
         ...group,
         invoicePhotoUrl: group.invoicePhotoUrl ?? null,
         invoiceTotal: group.invoiceTotal ?? null,
       })));
   const derivedAmount = invoiceGroups !== undefined && invoiceGroups.some((group) => group.items.length > 0)
     ? invoiceGroupsTotal(invoiceGroups)
     : normalizedItems !== undefined && normalizedItems.length > 0
       ? itemTotals(normalizedItems)
       : d.amount;
  const [row] = await db
    .insert(costsTable)
    .values({
      date: d.date,
      projectId: d.projectId,
       amount: String(derivedAmount),
      description: d.description,
      category: d.category,
      craftsmanId: d.craftsmanId ?? null,
      supplierId: d.supplierId ?? null,
      supplierName,
      invoiceGroups: invoiceGroups !== undefined
        ? serializeCostInvoiceGroups(invoiceGroups)
        : null,
      invoiceItems: invoiceGroups !== undefined
        ? serializeCostInvoiceGroups(invoiceGroups)
         : normalizedItems !== undefined
           ? serializeCostItems(normalizedItems)
          : invoicePhotoUrls?.length
            ? serializeCostInvoiceGroups(invoicePhotoUrls.map((invoicePhotoUrl, invoiceIndex) => ({
                invoiceIndex,
                invoicePhotoUrl,
                invoiceTotal: null,
                items: [],
                subtotal: 0,
              })))
            : null,
      invoicePhotoUrl: serializeInvoicePhotoUrls(
        invoicePhotoUrls,
      ),
       isReturned: d.isReturned ?? false,
       affectsAccountBalance: d.affectsAccountBalance ?? true,
      createdBy: req.user!.id,
    })
    .returning();
   await addLog(req.user!.id, "create", "cost", row!.id, `إضافة تكلفة: ${d.description} (${derivedAmount} د.أ)`);
  const names = await lookupNames();
  res.status(201).json(toApiCost(row!, names));
});

router.patch("/costs/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateCostBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  // Fetch the record first to verify ownership for restricted users.
  const [existing] = await db.select().from(costsTable).where(eq(costsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  if (
    (req.user!.role === "formwork_supervisor" || req.user!.role === "accountant" || req.user!.role === "site_engineer") &&
    existing.createdBy !== req.user!.id
  ) {
    res.status(403).json({ message: "غير مصرح — يمكنك فقط تعديل مدخلاتك" });
    return;
  }
  if (req.user!.role === "site_engineer" && !(await getUserProjectIds(req.user!.id)).includes(existing.projectId)) {
    res.status(403).json({ message: "لم يعد هذا المشروع مخصصًا لك" });
    return;
  }
  if (existing.transferSourceType === "formwork_entry" || existing.transferSourceType === "pour_entry" || existing.transferSourceType === "site_measurement") {
    res.status(409).json({ message: "لا يمكن تعديل تكلفة مرتبطة بسجل قياس أو عمل محفوظ" });
    return;
  }
  const d = parsed.data;
  if (req.user!.role === "site_engineer") {
    const assignedProjectIds = await getUserProjectIds(req.user!.id);
    if (!assignedProjectIds.includes(d.projectId ?? existing.projectId)) {
      res.status(403).json({ message: "لا يمكنك نقل المصروف إلى مشروع غير مخصص لك" });
      return;
    }
  }
  if (d.isReturned !== undefined && req.user!.role !== "manager") {
    res.status(403).json({ message: "تحديد المصروف كمرتجع متاح للمدير فقط" });
    return;
  }
  if (d.affectsAccountBalance !== undefined && req.user!.role !== "accountant") {
    res.status(403).json({ message: "تعديل تأثير المصروف على رصيد الحساب متاح للمحاسب فقط" });
    return;
  }
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.projectId !== undefined) update["projectId"] = d.projectId;
  if (d.description !== undefined) update["description"] = d.description;
  if (d.category !== undefined) update["category"] = d.category;
  if (d.isReturned !== undefined) update["isReturned"] = d.isReturned;
  if (d.affectsAccountBalance !== undefined) update["affectsAccountBalance"] = d.affectsAccountBalance;
  if (d.craftsmanId !== undefined) update["craftsmanId"] = d.craftsmanId;
  if (d.supplierId !== undefined) {
    if (d.supplierId === null) {
      update["supplierId"] = null;
      update["supplierName"] = d.supplierName?.trim() || null;
    } else {
      const [supplier] = await db
        .select({ id: suppliersTable.id, name: suppliersTable.name })
        .from(suppliersTable)
        .where(and(eq(suppliersTable.id, d.supplierId), eq(suppliersTable.active, true)));
      if (!supplier) {
        res.status(400).json({ message: "المورد المحدد غير موجود أو غير نشط" });
        return;
      }
      update["supplierId"] = supplier.id;
      update["supplierName"] = supplier.name;
    }
  } else if (d.supplierName !== undefined) {
    update["supplierName"] = d.supplierName?.trim() || null;
  }
   if (d.invoiceGroups !== undefined) {
     const invoiceGroups = normalizeInvoiceGroups(d.invoiceGroups.map((group) => ({
       ...group,
       invoicePhotoUrl: group.invoicePhotoUrl ?? null,
       invoiceTotal: group.invoiceTotal ?? null,
     })));
     if (invoiceGroups.some((group) => group.items.length > 0)) {
       update["amount"] = String(invoiceGroupsTotal(invoiceGroups));
     } else if (d.amount !== undefined) {
       update["amount"] = String(d.amount);
     } else {
       update["amount"] = String(existing.amount);
     }
    update["invoiceGroups"] = serializeCostInvoiceGroups(invoiceGroups);
    update["invoiceItems"] = serializeCostInvoiceGroups(invoiceGroups);
   } else if (d.items !== undefined && d.items.length > 0) {
     const normalizedItems = d.items.map(normalizeCostItem);
     update["amount"] = String(itemTotals(normalizedItems));
    update["invoiceGroups"] = null;
     update["invoiceItems"] = serializeCostItems(normalizedItems);
   } else if (d.amount !== undefined) {
     update["amount"] = String(d.amount);
  }
  if (d.invoicePhotoUrls !== undefined) {
    update["invoicePhotoUrl"] = serializeInvoicePhotoUrls(d.invoicePhotoUrls);
  } else if (d.invoicePhotoUrl !== undefined) {
    update["invoicePhotoUrl"] = d.invoicePhotoUrl;
  }
  const [row] = await db.update(costsTable).set(update).where(eq(costsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "cost", id, `تعديل تكلفة: ${row.description}`);
  const names = await lookupNames();
  res.json(toApiCost(row, names));
});

router.delete("/costs/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  // Fetch first to verify ownership for restricted users.
  const [existing] = await db.select().from(costsTable).where(eq(costsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  if (
    (req.user!.role === "formwork_supervisor" || req.user!.role === "accountant" || req.user!.role === "site_engineer") &&
    existing.createdBy !== req.user!.id
  ) {
    res.status(403).json({ message: "غير مصرح — يمكنك فقط حذف مدخلاتك" });
    return;
  }
  if (req.user!.role === "site_engineer" && !(await getUserProjectIds(req.user!.id)).includes(existing.projectId)) {
    res.status(403).json({ message: "لم يعد هذا المشروع مخصصًا لك" });
    return;
  }
  if (existing.transferSourceType === "formwork_entry" || existing.transferSourceType === "pour_entry" || existing.transferSourceType === "site_measurement") {
    res.status(409).json({ message: "لا يمكن حذف تكلفة مرتبطة بسجل قياس أو عمل محفوظ" });
    return;
  }
  let linkedIssueId: number | null = null;
  await db.transaction(async (tx) => {
    if (existing.warehouseIssueId != null) {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${WAREHOUSE_LOCK})`);
      const [issue] = await tx
        .select()
        .from(warehouseIssuesTable)
        .where(eq(warehouseIssuesTable.id, existing.warehouseIssueId));
      if (issue) {
        linkedIssueId = issue.id;
        await tx.delete(warehouseIssueItemsTable).where(eq(warehouseIssueItemsTable.issueId, issue.id));
        await tx.delete(warehouseIssuesTable).where(eq(warehouseIssuesTable.id, issue.id));
      }
    }
    await tx.delete(costsTable).where(eq(costsTable.id, id));
  });
  await addLog(req.user!.id, "delete", "cost", id, `حذف تكلفة: ${existing.description}`);
  if (linkedIssueId != null) {
    await addLog(req.user!.id, "delete", "warehouse_issue", linkedIssueId, `حذف حركة الصرف المرتبطة بالتكلفة ${id}`);
  }
  res.json({ ok: true });
});

// ---- Budgets ----
router.get("/budgets", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, budgetsTable);
  const rows = await db
    .select()
    .from(budgetsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(budgetsTable.date), desc(budgetsTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiBudget(r, names)));
});

router.post(
  "/budgets",
  requireRole("manager"),
  async (req: AuthedRequest, res: Response): Promise<void> => {
    const parsed = CreateBudgetBody.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({ message: "بيانات غير صالحة" });
      return;
    }
    const d = parsed.data;
    const [row] = await db
      .insert(budgetsTable)
      .values({
        date: d.date,
        amount: String(d.amount),
        notes: d.notes ?? null,
        accountantId: d.accountantId ?? null,
        createdBy: req.user!.id,
      })
      .returning();
    await addLog(
      req.user!.id,
      "create",
      "budget",
      row!.id,
      appendNotes(`تحويل ميزانية للمحاسب (${d.amount} د.أ)`, d.notes),
    );
    const names = await lookupNames();
    res.status(201).json(toApiBudget(row!, names));
  },
);

router.patch("/budgets/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateBudgetBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.amount !== undefined) update["amount"] = String(d.amount);
  if (d.notes !== undefined) update["notes"] = d.notes;
  const [row] = await db.update(budgetsTable).set(update).where(eq(budgetsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "budget", id, `تعديل ميزانية (${Number(row.amount)} د.أ)`);
  const names = await lookupNames();
  res.json(toApiBudget(row, names));
});

router.delete("/budgets/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [row] = await db.delete(budgetsTable).where(eq(budgetsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "budget", id, `حذف ميزانية (${Number(row.amount)} د.أ)`);
  res.json({ ok: true });
});

// ---- Accountant payments ----
router.get("/accountant-payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, accountantPaymentsTable);
  const requestedId = req.query["accountantId"] ? Number(req.query["accountantId"]) : undefined;
  if (req.user!.role === "accountant") {
    conditions.push(eq(accountantPaymentsTable.accountantId, req.user!.id));
  } else if (Number.isInteger(requestedId)) {
    conditions.push(eq(accountantPaymentsTable.accountantId, requestedId!));
  }

  const rows = await db
    .select()
    .from(accountantPaymentsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(accountantPaymentsTable.date), desc(accountantPaymentsTable.id));
  const names = await lookupNames();
  res.json(rows.map((row) => toApiAccountantPayment(row, names)));
});

router.post("/accountant-payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreateAccountantPaymentBody.safeParse(req.body);
  if (!parsed.success || !Number.isFinite(parsed.data.amount) || parsed.data.amount <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.date)) {
    res.status(400).json({ message: "بيانات الدفعة غير صالحة" });
    return;
  }

  const data = parsed.data;
  let accountantId: number;
  let source: "manager_payment" | "accountant_receipt";
  if (req.user!.role === "manager") {
    if (!Number.isInteger(data.accountantId)) {
      res.status(400).json({ message: "الرجاء اختيار محاسب" });
      return;
    }
    accountantId = data.accountantId!;
    source = "manager_payment";
    const [accountant] = await db
      .select({ id: usersTable.id })
      .from(usersTable)
      .where(and(eq(usersTable.id, accountantId), eq(usersTable.role, "accountant"), eq(usersTable.active, true)));
    if (!accountant) {
      res.status(400).json({ message: "المستخدم المحدد ليس محاسبًا نشطًا" });
      return;
    }
  } else {
    if (data.accountantId !== undefined && data.accountantId !== req.user!.id) {
      res.status(403).json({ message: "لا يمكنك تسجيل دفعة لحساب محاسب آخر" });
      return;
    }
    accountantId = req.user!.id;
    source = "accountant_receipt";
  }

  // The manager and accountant may both access this ledger. Serialize matching
  // handovers so a concurrent submission from both screens cannot be counted twice.
  const lockKey = Number(data.date.replaceAll("-", ""));
  const row = await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${accountantId}, ${lockKey})`);
    const [matchingCounterpart] = await tx
      .select({ id: accountantPaymentsTable.id })
      .from(accountantPaymentsTable)
      .where(
        and(
          eq(accountantPaymentsTable.accountantId, accountantId),
          eq(accountantPaymentsTable.date, data.date),
          eq(accountantPaymentsTable.amount, String(data.amount)),
          ne(accountantPaymentsTable.source, source),
        ),
      )
      .limit(1);
    if (matchingCounterpart) return null;

    const [created] = await tx
      .insert(accountantPaymentsTable)
      .values({
        date: data.date,
        amount: String(data.amount),
        accountantId,
        notes: data.notes ?? null,
        source,
        createdBy: req.user!.id,
      })
      .returning();
    return created ?? null;
  });
  if (!row) {
    res.status(409).json({ message: "هذه الدفعة مسجلة بالفعل من الطرف الآخر" });
    return;
  }

  await addLog(
    req.user!.id,
    "create",
    "accountant_payment",
    row.id,
    appendNotes(
      `${source === "manager_payment" ? "دفعة للـمحاسب" : "تسجيل مبلغ مستلم"} (${data.amount} د.أ)`,
      data.notes,
    ),
  );
  const names = await lookupNames();
  res.status(201).json(toApiAccountantPayment(row, names));
});

router.patch("/accountant-payments/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdateAccountantPaymentBody.safeParse(req.body);
  if (
    !Number.isInteger(id) ||
    !parsed.success ||
    (parsed.data.amount !== undefined && (!Number.isFinite(parsed.data.amount) || parsed.data.amount <= 0)) ||
    (parsed.data.date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(parsed.data.date))
  ) {
    res.status(400).json({ message: "بيانات الدفعة غير صالحة" });
    return;
  }
  const [existing] = await db.select().from(accountantPaymentsTable).where(eq(accountantPaymentsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "الدفعة غير موجودة" });
    return;
  }
  if (
    req.user!.role === "accountant" &&
    (existing.accountantId !== req.user!.id || existing.createdBy !== req.user!.id || existing.source !== "accountant_receipt")
  ) {
    res.status(403).json({ message: "يمكنك فقط تعديل المبالغ المستلمة التي سجلتها بنفسك" });
    return;
  }

  const data = parsed.data;
  const nextDate = data.date ?? existing.date;
  const nextAmount = data.amount ?? Number(existing.amount);
  const [counterpart] = await db
    .select({ id: accountantPaymentsTable.id })
    .from(accountantPaymentsTable)
    .where(and(
      eq(accountantPaymentsTable.accountantId, existing.accountantId),
      eq(accountantPaymentsTable.date, nextDate),
      eq(accountantPaymentsTable.amount, String(nextAmount)),
      ne(accountantPaymentsTable.source, existing.source),
      ne(accountantPaymentsTable.id, id),
    ))
    .limit(1);
  if (counterpart) {
    res.status(409).json({ message: "هذه الدفعة مسجلة بالفعل من الطرف الآخر" });
    return;
  }

  const update: Record<string, unknown> = {};
  if (data.date !== undefined) update["date"] = data.date;
  if (data.amount !== undefined) update["amount"] = String(data.amount);
  if (data.notes !== undefined) update["notes"] = data.notes.trim() || null;
  const [row] = await db
    .update(accountantPaymentsTable)
    .set(update)
    .where(eq(accountantPaymentsTable.id, id))
    .returning();
  await addLog(req.user!.id, "update", "accountant_payment", id, `تعديل مبلغ مستلم (${Number(row!.amount)} د.أ)`);
  const names = await lookupNames();
  res.json(toApiAccountantPayment(row!, names));
});

router.delete("/accountant-payments/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [existing] = await db.select().from(accountantPaymentsTable).where(eq(accountantPaymentsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "الدفعة غير موجودة" });
    return;
  }
  if (
    req.user!.role === "accountant" &&
    (existing.accountantId !== req.user!.id || existing.createdBy !== req.user!.id || existing.source !== "accountant_receipt")
  ) {
    res.status(403).json({ message: "يمكنك فقط حذف المبالغ المستلمة التي سجلتها بنفسك" });
    return;
  }
  await db.delete(accountantPaymentsTable).where(eq(accountantPaymentsTable.id, id));
  await addLog(req.user!.id, "delete", "accountant_payment", id, `حذف مبلغ مستلم (${Number(existing.amount)} د.أ)`);
  res.json({ ok: true });
});

// ---- Payments ----
router.get("/payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const conditions = rangeFilters(req, paymentsTable);
  const projectId = req.query["projectId"] ? Number(req.query["projectId"]) : undefined;
  const craftsmanId = req.query["craftsmanId"] ? Number(req.query["craftsmanId"]) : undefined;
  const payeeUserId = req.query["payeeUserId"] ? Number(req.query["payeeUserId"]) : undefined;
  if (projectId) conditions.push(eq(paymentsTable.projectId, projectId));
  if (craftsmanId) conditions.push(eq(paymentsTable.craftsmanId, craftsmanId));
  if (payeeUserId) conditions.push(eq(paymentsTable.payeeUserId, payeeUserId));
  const rows = await db
    .select()
    .from(paymentsTable)
    .where(conditions.length ? and(...conditions) : undefined)
    .orderBy(desc(paymentsTable.date), desc(paymentsTable.id));
  const names = await lookupNames();
  res.json(rows.map((r) => toApiPayment(r, names)));
});

router.post("/payments", async (req: AuthedRequest, res: Response): Promise<void> => {
  const parsed = CreatePaymentBody.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const d = parsed.data;
  if (d.affectsAccountBalance === false && req.user!.role !== "accountant") {
    res.status(403).json({ message: "خيار عدم الخصم من رصيد المحاسب متاح للمحاسب فقط" });
    return;
  }
  const [row] = await db
    .insert(paymentsTable)
    .values({
      date: d.date,
      amount: String(d.amount),
      affectsAccountBalance: d.affectsAccountBalance ?? true,
      craftsmanId: d.craftsmanId ?? null,
      payeeUserId: d.payeeUserId ?? null,
      projectId: d.projectId ?? null,
      notes: d.notes ?? null,
      createdBy: req.user!.id,
    })
    .returning();
  await addLog(
    req.user!.id,
    "create",
    "payment",
    row!.id,
    appendNotes(`دفعة بقيمة ${d.amount} د.أ`, d.notes),
  );
  const names = await lookupNames();
  res.status(201).json(toApiPayment(row!, names));
});

router.patch("/payments/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  const parsed = UpdatePaymentBody.safeParse(req.body);
  if (!Number.isInteger(id) || !parsed.success) {
    res.status(400).json({ message: "بيانات غير صالحة" });
    return;
  }
  const [existing] = await db.select().from(paymentsTable).where(eq(paymentsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  if (req.user!.role === "accountant" && existing.createdBy !== req.user!.id) {
    res.status(403).json({ message: "يمكنك فقط تعديل الدفعات التي سجلتها بنفسك" });
    return;
  }
  const d = parsed.data;
  if (d.affectsAccountBalance !== undefined && req.user!.role !== "accountant") {
    res.status(403).json({ message: "يمكن للمحاسب فقط تعديل تأثير الدفعة على رصيده" });
    return;
  }
  const update: Record<string, unknown> = {};
  if (d.date !== undefined) update["date"] = d.date;
  if (d.amount !== undefined) update["amount"] = String(d.amount);
  if (d.affectsAccountBalance !== undefined) update["affectsAccountBalance"] = d.affectsAccountBalance;
  if (d.craftsmanId !== undefined) update["craftsmanId"] = d.craftsmanId;
  if (d.payeeUserId !== undefined) update["payeeUserId"] = d.payeeUserId;
  if (d.projectId !== undefined) update["projectId"] = d.projectId;
  if (d.notes !== undefined) update["notes"] = d.notes;
  const [row] = await db.update(paymentsTable).set(update).where(eq(paymentsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "update", "payment", id, `تعديل دفعة (${Number(row.amount)} د.أ)`);
  const names = await lookupNames();
  res.json(toApiPayment(row, names));
});

router.delete("/payments/:id", async (req: AuthedRequest, res: Response): Promise<void> => {
  const id = parseInt(String(req.params["id"]), 10);
  if (!Number.isInteger(id)) {
    res.status(400).json({ message: "معرف غير صالح" });
    return;
  }
  const [existing] = await db.select().from(paymentsTable).where(eq(paymentsTable.id, id));
  if (!existing) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  if (req.user!.role === "accountant" && existing.createdBy !== req.user!.id) {
    res.status(403).json({ message: "يمكنك فقط حذف الدفعات التي سجلتها بنفسك" });
    return;
  }
  const [row] = await db.delete(paymentsTable).where(eq(paymentsTable.id, id)).returning();
  if (!row) {
    res.status(404).json({ message: "غير موجود" });
    return;
  }
  await addLog(req.user!.id, "delete", "payment", id, `حذف دفعة (${Number(row.amount)} د.أ)`);
  res.json({ ok: true });
});

export default router;
