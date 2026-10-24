---
name: Warehouse ledger boundaries
description: The warehouse ledger remains independent from the general costs transfer workflow.
---

Warehouse receipts and issues are their own inventory ledger. A project cost created by an issue is linked through the issue reference and is committed in the same transaction; it must not reuse formwork or pour transfer-cost state.

**Why:** Inventory availability and project financial totals need separate historical records while still preventing a successful stock deduction without its matching project cost.

**How to apply:** Keep receipt/issue quantities authoritative for warehouse balances, and use the issue-to-cost link only for the project-facing financial projection.

Changing a material's current unit price must not reprice historical warehouse issues. When an existing issue is edited, preserve its recorded unit-price valuation for materials already on that issue; use the current material price only for newly added materials.

**Why:** A manager's approved price update applies to future purchases, not costs already incurred and reported by projects.

**How to apply:** Keep line-level prices on historical receipts and issues as snapshots, and verify any edit/reconciliation path cannot recalculate prior costs from the current material catalog.