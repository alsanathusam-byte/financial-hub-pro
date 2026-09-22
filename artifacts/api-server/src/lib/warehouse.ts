// All warehouse mutations use the same transaction-scoped lock so stock
// validation cannot race with another receipt or issue.
export const WAREHOUSE_LOCK = 58231;