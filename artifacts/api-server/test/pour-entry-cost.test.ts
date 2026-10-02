import assert from "node:assert/strict";
import { test } from "node:test";
import { calculatePourEntryCost } from "../src/routes/entries.ts";

test("concrete pour cost includes worker wages and the additional expense", () => {
  assert.equal(
    calculatePourEntryCost(2, [{ dailyWage: 40 }, { dailyWage: "25.5" }], 12.75),
    143.75,
  );
});

test("concrete pour cost rounds the combined amount to the stored precision", () => {
  assert.equal(calculatePourEntryCost(2, [{ dailyWage: "10.123" }], "0.005"), 20.251);
});