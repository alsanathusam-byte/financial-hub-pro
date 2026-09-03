---
name: Multi-invoice storage
description: Multiple invoice image URLs remain compatible with the existing single URL cost field.
---

Multiple invoice image URLs are serialized as a JSON array in the existing invoice photo text field; API responses expose both the normalized array and the first legacy URL.

**Why:** This adds multiple-image support without a destructive database migration and keeps previously saved single-image costs readable.

**How to apply:** New cost flows should send invoicePhotoUrls; server serialization must continue accepting and returning legacy invoicePhotoUrl values.