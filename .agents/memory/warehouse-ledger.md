---
name: Warehouse ledger boundaries
description: The warehouse ledger remains independent from the general costs transfer workflow.
---

Warehouse receipts and issues are their own inventory ledger. A project cost created by an issue is linked through the issue reference and is committed in the same transaction; it must not reuse formwork or pour transfer-cost state.

**Why:** Inventory availability and project financial totals need separate historical records while still preventing a successful stock deduction without its matching project cost.

**How to apply:** Keep receipt/issue quantities authoritative for warehouse balances, and use the issue-to-cost link only for the project-facing financial projection.