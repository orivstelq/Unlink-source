import assert from "node:assert/strict";
import test from "node:test";
import { betaEffectiveDate } from "../src/lib/beta-terms";

test("beta terms display the operator-selected calendar date without a timezone shift", () => {
  assert.equal(betaEffectiveDate("2026-12-22"), "December 22, 2026");
  assert.equal(betaEffectiveDate("2028-02-29"), "February 29, 2028");
  for (const value of [undefined, "", "2026-02-29", "2026-13-01", "12/22/2026", "2026-12-22T00:00:00Z"]) {
    assert.equal(betaEffectiveDate(value), undefined);
  }
});
