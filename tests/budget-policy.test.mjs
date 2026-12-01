import test from "node:test";
import assert from "node:assert/strict";
import {
  MAX_BUDGET_CENTS,
  estimateVideoCostCents,
  fitsBudget,
  usdRateToCents
} from "../src/lib/budget-policy.mjs";

test("hard budget ceiling is thirty US dollars", () => {
  assert.equal(MAX_BUDGET_CENTS, 3000);
});

test("price conversion rounds upward to avoid under-reserving", () => {
  assert.equal(usdRateToCents("2.843"), 285);
  assert.equal(usdRateToCents("0.001"), 1);
  assert.equal(usdRateToCents(""), null);
  assert.equal(usdRateToCents("-1"), null);
});

test("1080p video estimate scales by clip duration and rounds upward", () => {
  assert.equal(estimateVideoCostCents(285, 5), 285);
  assert.equal(estimateVideoCostCents(285, 10), 570);
  assert.equal(estimateVideoCostCents(285, 4), 228);
});

test("budget reservation cannot exceed the hard ceiling", () => {
  assert.equal(fitsBudget(1000, 1500, 500), true);
  assert.equal(fitsBudget(1000, 1500, 501), false);
  assert.equal(fitsBudget(0, 0, 3001), false);
  assert.equal(fitsBudget(-1, 0, 1), false);
});