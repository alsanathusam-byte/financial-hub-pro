---
name: Multi-invoice storage
description: Multiple invoice image URLs remain compatible with the existing single URL cost field.
---

Multiple invoice image URLs and invoice line items are serialized in existing text fields; API responses expose normalized arrays while preserving legacy single-image costs.

**Why:** This adds invoice detail support without storing file bytes in PostgreSQL or breaking previously saved single-image costs.

**How to apply:** New cost flows should send invoicePhotoUrls and items; server serialization must continue accepting and returning legacy invoicePhotoUrl values.