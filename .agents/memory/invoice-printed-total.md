---
name: Invoice printed totals
description: Durable rule for preserving printed invoice values separately from deterministic accounting totals
---

The invoice amount read from an image is presentation/audit data, not the accounting subtotal. Store it as a printed total on each line or invoice group, while keeping quantity × unit price as the calculated subtotal used for saved cost amounts.

**Why:** OCR/AI may read a printed amount that differs from arithmetic, and replacing it with the calculated value hides the discrepancy and loses audit information.

**How to apply:** When normalizing or serializing invoice JSON, preserve printed line/group totals verbatim (within normal money rounding), recompute calculated totals from quantity and unit price, and expose an explicit mismatch only when both values are available.

Invoice photos are audit evidence and must remain available for at least two years. New uploads should be compressed before storage; unreferenced objects may only be cleaned after that retention window.

**Why:** The user needs to reopen invoice evidence for two years, while storage cost is driven heavily by original phone-image sizes and abandoned uploads.

**How to apply:** Do not delete an image immediately when its cost record is deleted or replaced. Let the retention cleanup remove only unreferenced objects older than two years.