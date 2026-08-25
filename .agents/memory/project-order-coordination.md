---
name: Project order coordination
description: Concurrency rules for the durable, manager-controlled project ordering.
---

Project creation and full-list reorder requests must use the same transaction-scoped coordination lock. Reorder must lock before reading and validating the complete list; creation must lock before assigning the next position.

**Why:** validating a list before the lock lets a newly created project fall outside the saved permutation, while concurrent creations can calculate the same next position.

**How to apply:** preserve a stable secondary sort key for legacy ties, append new projects under the shared lock, and reject a stale reorder request whose IDs no longer represent every project.