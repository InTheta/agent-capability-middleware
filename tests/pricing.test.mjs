import test from "node:test";
import assert from "node:assert/strict";
import { project } from "../sandbox/pricing.mjs";

test("separates recurring, usage and volume revenue from operating costs", () => {
  const plan = {accounts:10, subscription:4900, attempts:2000, usage:2,
    approvedVolume:1000000, bps:25, costPerAttempt:1, fixedCosts:20000};
  assert.deepEqual(project(plan), {subscriptions:49000,metered:4000,transactionFees:2500,
    expenses:22000,revenue:55500,contribution:33500});
  assert.equal(project({...plan,accounts:0,attempts:0,approvedVolume:0}).contribution,-20000);
  assert.throws(() => project({...plan,bps:10001}));
  assert.throws(() => project({...plan,usage:0.1}));
});
