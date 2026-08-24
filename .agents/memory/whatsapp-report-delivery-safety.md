---
name: WhatsApp report delivery safety
description: Delivery policy for periodic WhatsApp PDF reports when an external send may have completed ambiguously.
---

Each scheduled WhatsApp occurrence has one database-enforced delivery key. Once a delivery has been claimed, it is never automatically retried, whether its final state is sent, failed, or pending.

**Why:** A worker can lose its response or restart after WhatsApp has accepted a message. Retrying that same occurrence risks sending the PDF twice; the provider path used here has no reliable idempotency/reconciliation guarantee.

**How to apply:** Keep manual test sends separate from scheduled deliveries, and exclude manual sends from the “since last report” watermark. Surface failed or pending scheduled records in the manager UI for deliberate intervention; a later scheduled occurrence receives a new key.