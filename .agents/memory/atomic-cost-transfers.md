---
name: Atomic cost transfers
description: Rules for moving project work costs into the financial ledger without duplicate totals or broken audit links.
---

Transfers that reclassify a work record into the financial ledger must atomically claim the source while it is still eligible, then create the ledger record in the same transaction. Any ordinary edit or delete must be conditional on the source remaining untransferred.

**Why:** a read-then-write check permits a concurrent edit or deletion after a ledger cost is created, leaving the financial amount detached from its audit source.

**How to apply:** use a conditional state-changing mutation as the transfer claim, preserve the source for audit, exclude it from source totals, and make source-backed ledger records immutable unless an explicit reversal/amendment flow updates both sides atomically.

Source-backed costs must carry the original entry owner and, for formwork, the original craftsman. Project totals should exclude the moved source and include the generated cost exactly once, while supervisor/craftsman account reports must keep the original work and omit only the generated duplicate.

**Why:** A manager performs the action, but the work belongs to the supervisor/craftsman; replacing the creator loses their report history and can make totals disappear or double-count.

**How to apply:** copy the source owner/craftsman into the generated cost and preserve the source link. Apply the moved-state filter to manager project totals and project exports; do not use it to remove the original work from supervisor or craftsman earnings.