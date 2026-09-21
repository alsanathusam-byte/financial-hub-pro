---
name: WhatsApp legacy tables
description: Database-retention decision for the removed WhatsApp reporting feature
---

The WhatsApp reporting feature and integration are removed from the application, but its historical database tables are retained as unused legacy tables unless the user explicitly approves deleting their data.

**Why:** Removing the schema definitions could cause publish-time schema synchronization to drop settings and delivery history, which is a destructive action beyond removing the application linkage.

**How to apply:** Keep runtime, API, generated-client, and UI references removed. Treat any future request to drop the legacy tables as a separate destructive database change requiring explicit confirmation.