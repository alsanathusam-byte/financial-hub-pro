---
name: Project archival policy
description: User decision for removing projects while preserving financial and activity records.
---

When a project is removed from active work, archive it and hide it from work lists instead of deleting its linked records. Managers need a way to find and restore archived projects.

**Why:** the user chose archival specifically to retain the project's invoices, expenses, payments, and work history.

**How to apply:** project removal UI and APIs should change project status only; do not cascade-delete project-related records. Keep archived projects available to managers for restoration.
