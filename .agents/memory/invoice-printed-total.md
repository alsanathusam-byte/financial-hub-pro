---
name: Invoice printed totals
description: Durable rule for preserving printed invoice values separately from deterministic accounting totals
---

The invoice amount read from an image is presentation/audit data, not the accounting subtotal. Store it as a printed total on each line or invoice group, while keeping quantity × unit price as the calculated subtotal used for saved cost amounts.

**Why:** OCR/AI may read a printed amount that differs from arithmetic, and replacing it with the calculated value hides the discrepancy and loses audit information.

**How to apply:** When normalizing or serializing invoice JSON, preserve printed line/group totals verbatim (within normal money rounding), recompute calculated totals from quantity and unit price, and expose an explicit mismatch only when both values are available.