---
name: Supplier account uniqueness
description: Why supplier account writes are serialized in application transactions rather than relying on a database unique constraint.
---

**Rule:** Supplier-account creation and updates must lock the supplier row before checking whether a linked login already exists. Every code path that creates or reassigns a supplier login must use the same lock.

**Why:** A normal Drizzle schema push attempted to truncate the existing users table to add uniqueness to the nullable supplier link. No data was truncated, and account-level uniqueness is preserved by serializing writes without a destructive schema change.

**How to apply:** Keep the supplier-row lock in transactional account writes. Do not reintroduce a database uniqueness change through a push that requests truncation; use a reviewed, data-preserving migration if a database constraint is needed later.
