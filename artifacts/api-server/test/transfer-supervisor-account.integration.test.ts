import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { eq, inArray } from "drizzle-orm";
import {
  craftsmenTable,
  costsTable,
  db,
  formworkEntriesTable,
  logsTable,
  pool,
  pourEntriesTable,
  pourEntryWorkersTable,
  projectsTable,
  sessionsTable,
  usersTable,
} from "@workspace/db";
import { buildCraftsmanReport, buildSupervisorReport } from "../src/lib/reports.ts";
import { projectTotals } from "../src/routes/projects.ts";

let managerId: number;
let formworkSupervisorId: number;
let pourSupervisorId: number;
let projectId: number;
let craftsmanId: number;
let pourCraftsmanId: number;
let formworkEntryId: number;
let pourEntryId: number;

describe("transferred work and supervisor accounts", () => {
  before(async () => {
    const [manager] = await db.insert(usersTable).values({
      username: `transfer-manager-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Transfer manager",
      role: "manager",
      active: true,
    }).returning({ id: usersTable.id });
    managerId = manager!.id;

    const [formworkSupervisor] = await db.insert(usersTable).values({
      username: `transfer-formwork-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Transfer formwork supervisor",
      role: "formwork_supervisor",
      active: true,
    }).returning({ id: usersTable.id });
    formworkSupervisorId = formworkSupervisor!.id;

    const [pourSupervisor] = await db.insert(usersTable).values({
      username: `transfer-pour-${randomUUID()}`,
      passwordHash: "not-used-by-tests",
      name: "Transfer pour supervisor",
      role: "pour_supervisor",
      active: true,
    }).returning({ id: usersTable.id });
    pourSupervisorId = pourSupervisor!.id;

    const [project] = await db.insert(projectsTable).values({
      name: `Transfer report test ${randomUUID()}`,
      status: "active",
    }).returning({ id: projectsTable.id });
    projectId = project!.id;

    const [craftsman] = await db.insert(craftsmenTable).values({
      name: "Transfer craftsman",
      category: "formwork_worker",
      active: true,
    }).returning({ id: craftsmenTable.id });
    craftsmanId = craftsman!.id;

    const [pourCraftsman] = await db.insert(craftsmenTable).values({
      name: "Transfer pour worker",
      category: "صب",
      active: true,
    }).returning({ id: craftsmenTable.id });
    pourCraftsmanId = pourCraftsman!.id;

    const [formworkEntry] = await db.insert(formworkEntriesTable).values({
      date: "2026-09-09",
      projectId,
      craftsmanId,
      days: "2",
      dailyWage: "10",
      extraAmount: "3",
      status: "submitted",
      movedToCosts: true,
      createdBy: formworkSupervisorId,
    }).returning({ id: formworkEntriesTable.id });
    formworkEntryId = formworkEntry!.id;

    const [pourEntry] = await db.insert(pourEntriesTable).values({
      date: "2026-09-09",
      projectId,
      numDays: "1",
      numWorkers: "4",
      cost: "40",
      description: "صب تجريبي",
      status: "submitted",
      movedToCosts: true,
      createdBy: pourSupervisorId,
    }).returning({ id: pourEntriesTable.id });
    pourEntryId = pourEntry!.id;
    await db.insert(pourEntryWorkersTable).values({
      pourEntryId,
      craftsmanId: pourCraftsmanId,
      dailyWage: "40",
    });

    await db.insert(costsTable).values([
      {
        date: "2026-09-09",
        projectId,
        amount: "23",
        description: "التكلفة الناتجة من يومية الطوبار",
        category: "labor",
        craftsmanId,
        movedToCosts: true,
        transferSourceType: "formwork_entry",
        transferSourceId: formworkEntryId,
        createdBy: formworkSupervisorId,
      },
      {
        date: "2026-09-09",
        projectId,
        amount: "40",
        description: "التكلفة الناتجة من الصب",
        category: "labor",
        movedToCosts: true,
        transferSourceType: "pour_entry",
        transferSourceId: pourEntryId,
        createdBy: pourSupervisorId,
      },
      {
        date: "2026-09-09",
        projectId,
        amount: "5",
        description: "مصروف مستقل لمسؤول الطوبار",
        category: "labor",
        createdBy: formworkSupervisorId,
      },
      {
        date: "2026-09-09",
        projectId,
        amount: "7",
        description: "مصروف مستقل للصنايعي",
        category: "other_craftsman",
        craftsmanId,
        createdBy: managerId,
      },
    ]);
  });

  after(async () => {
    const userIds = [managerId, formworkSupervisorId, pourSupervisorId];
    await db.delete(costsTable).where(eq(costsTable.projectId, projectId));
    await db.delete(formworkEntriesTable).where(eq(formworkEntriesTable.projectId, projectId));
    await db.delete(pourEntriesTable).where(eq(pourEntriesTable.projectId, projectId));
    await db.delete(logsTable).where(inArray(logsTable.userId, userIds));
    await db.delete(sessionsTable).where(inArray(sessionsTable.userId, userIds));
    await db.delete(craftsmenTable).where(eq(craftsmenTable.id, craftsmanId));
    await db.delete(usersTable).where(inArray(usersTable.id, userIds));
    await db.delete(projectsTable).where(eq(projectsTable.id, projectId));
    await pool.end();
  });

  test("excludes transferred work from project totals but preserves supervisor and craftsman accounts", async () => {
    const [formworkReport, pourReport, formworkOnlyReport, pourOnlyReport, craftsmanReport, totals] = await Promise.all([
      buildSupervisorReport({ userId: formworkSupervisorId, projectId }),
      buildSupervisorReport({ userId: pourSupervisorId, projectId }),
      buildSupervisorReport({ userId: formworkSupervisorId, projectId, workType: "formwork" }),
      buildSupervisorReport({ userId: pourSupervisorId, projectId, workType: "pour" }),
      buildCraftsmanReport(craftsmanId, { projectId }),
      projectTotals(),
    ]);

    assert.equal(formworkReport.totalEntries, 23);
    assert.equal(formworkReport.totalCosts, 5);
    assert.equal(formworkReport.totalWork, 28);
    assert.equal((formworkReport.costs as unknown[]).length, 1);
    assert.equal(formworkOnlyReport.totalWork, 28);
    assert.equal((formworkOnlyReport.pourEntries as unknown[]).length, 0);
    assert.equal((formworkOnlyReport.costs as unknown[]).length, 1);
    const workerTotals = formworkReport.workerTotals as Array<{ totalAmount: number }>;
    assert.equal(workerTotals[0]?.totalAmount, 23);

    assert.equal(pourReport.totalEntries, 40);
    assert.equal(pourReport.totalCosts, 0);
    assert.equal(pourReport.totalWork, 40);
    assert.equal(pourOnlyReport.totalWork, 40);
    assert.equal((pourOnlyReport.formworkEntries as unknown[]).length, 0);
    assert.equal((pourOnlyReport.costs as unknown[]).length, 0);
    const pourEntries = pourReport.pourEntries as Array<{
      extraCost: number;
      extraDescription: string | null;
      workers: Array<{ id: number; craftsmanId: number; craftsmanName: string; dailyWage: number }>;
    }>;
    assert.equal(pourEntries[0]?.extraCost, 0);
    assert.equal(pourEntries[0]?.extraDescription, null);
    assert.equal(pourEntries[0]?.workers[0]?.craftsmanId, pourCraftsmanId);
    assert.equal(pourEntries[0]?.workers[0]?.craftsmanName, "Transfer pour worker");
    assert.equal(pourEntries[0]?.workers[0]?.dailyWage, 40);

    assert.equal(craftsmanReport?.totalEarned, 30);
    assert.equal((craftsmanReport?.costs as unknown[]).length, 1);

    // The two generated ledger costs plus two independent costs are counted
    // once; the moved source entries are not added a second time.
    assert.equal(totals.get(projectId), 75);
  });
});