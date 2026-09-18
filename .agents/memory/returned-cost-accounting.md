---
name: Returned cost accounting
description: Business rule for representing returned expenses and invoices across project, supplier, and worker accounting.
---

Returned expenses and invoices keep their original positive amount for audit and display, while every accounting aggregation treats them as a negative signed value. The record remains visible and must be explicitly labeled as returned.

**Why:** A return is an auditable reversal, not deletion or an overwrite of the source amount; inconsistent signed handling causes project, supplier, and staff reports to disagree.

**How to apply:** Keep the returned flag on the shared cost record, expose it through the API, restrict changing it to the manager, and reuse one signed-value rule in summaries, exports, supplier totals, and account reports.