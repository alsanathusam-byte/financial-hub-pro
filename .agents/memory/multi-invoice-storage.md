---
name: Multi-invoice storage
description: Multiple invoice image URLs remain compatible with the existing single URL cost field.
---

Multiple invoice image URLs and grouped line items are serialized in existing text fields; API responses expose normalized invoice groups while preserving legacy flat-item and single-image costs.

**Why:** This adds invoice detail support without storing file bytes in PostgreSQL or breaking previously saved single-image costs.

**How to apply:** New cost flows should send invoicePhotoUrls, invoiceGroups, and flattened items; server serialization must continue accepting and returning legacy invoicePhotoUrl and invoiceItems values.