---
name: Pour worker cost accounting
description: User decision for storing worker wage details and calculating concrete-pour costs.
---

For new concrete-pour entries with worker details, save each worker's daily wage as an entry-specific snapshot and calculate the cost from the selected wages multiplied by the entry's day count. Allow one optional additional-expense amount with an optional description, and include it in the pour's total cost. Keep historical aggregate-only entries intact and continue accepting legacy requests that provide only a worker count and total cost.

For worker-entitlement reports, show gross accrued wages from approved pour entries using each saved daily-wage snapshot multiplied by its day count; do not subtract payments.

**Why:** The user chose for pour costs to be calculated automatically from the wages of selected workers, while preserving older records that have no per-worker breakdown. They also chose a single optional additional-expense amount with an optional description, included in the total, and gross worker entitlements without deducting payments.

**How to apply:** Store selected worker assignments separately from the craftsman defaults. Use the recorded wage snapshots for later edits, reports, and totals; never infer worker details for a legacy entry. Keep entitlements separate from payment reconciliation.