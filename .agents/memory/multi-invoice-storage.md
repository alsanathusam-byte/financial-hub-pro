---
name: Multi-invoice storage
description: Multiple invoice image URLs remain compatible with the existing single URL cost field.
---

Multiple invoice image URLs and invoice line items are serialized in existing text fields; API responses expose normalized arrays while preserving legacy single-image costs. Each selected invoice image is treated as a separate invoice group with its own items and subtotal.

**Why:** This adds invoice detail support without storing file bytes in PostgreSQL or breaking previously saved single-image costs. The product decision is that each selected image represents an independent invoice.

**How to apply:** New cost flows should send invoicePhotoUrls, invoiceGroups, and the flattened items compatibility field; server serialization must continue accepting and returning legacy invoicePhotoUrl and invoiceItems values.