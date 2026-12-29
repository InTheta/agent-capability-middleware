import assert from "node:assert/strict";
import test from "node:test";
import { authorizePayment } from "../dist/index.js";

const intent = {
  accountId: "account-1", agentId: "agent-1", provider: "mock-card", recipient: "shop-1",
  currency: "GBP", amountMinor: 1500, purpose: "Train fare", idempotencyKey: "order-1",
};
const approval = {
  approvalId: "review-1", approvedBy: "operator-1", status: "approved",
  expiresAt: Date.now() + 60_000, payment: { ...intent },
};

test("only the reviewed immutable payment crosses the asynchronous claim boundary", async () => {
  const request = { ...intent };
  const decision = await authorizePayment(request, approval, async (...args) => {
    assert.deepEqual(args, ["review-1", "account-1", "order-1"]);
    request.amountMinor = 9999;
    return true;
  });
  assert.deepEqual(decision, { allowed: true, payment: intent });
  assert.ok(Object.isFrozen(decision.payment));
});

test("mismatches and invalid data never reach the claim store", async () => {
  let calls = 0;
  const consume = async () => { calls++; return true; };
  for (const key of Object.keys(intent)) {
    const value = key === "amountMinor" ? 100 : "changed";
    const result = await authorizePayment({ ...intent, [key]: value }, approval, consume);
    assert.deepEqual(result, { allowed: false, reason: "mismatch" });
  }
  for (const amountMinor of [0, -1, NaN, Infinity, 1.01, 2 ** 53, "1500"]) {
    const payment = { ...intent, amountMinor };
    assert.equal((await authorizePayment(payment, { ...approval, payment }, consume)).allowed, false);
  }
  for (const payment of [null, {}, { ...intent, fee: 10 }, { ...intent, recipient: " " }]) {
    assert.equal((await authorizePayment(payment, approval, consume)).allowed, false);
  }
  for (const invalid of [null, {}, { status: "revoked" }, { approvedBy: "" }, { expiresAt: NaN },
    { expiresAt: Date.now() }, { approvalId: null }, { payment: { ...intent, extra: 1 } }]) {
    const record = invalid && Object.keys(invalid).length ? { ...approval, ...invalid } : invalid;
    assert.equal((await authorizePayment(intent, record, consume)).allowed, false);
  }
  assert.equal(calls, 0);
});

test("an atomic claim permits only one concurrent dispatch", async () => {
  const claims = new Set();
  const consume = async (id, account, key) => {
    if (claims.has(id) || claims.has(account + key)) return false;
    claims.add(id);
    claims.add(account + key);
    return true;
  };
  const decisions = await Promise.all([approval, approval, { ...approval, approvalId: "review-2" }]
    .map((record) => authorizePayment(intent, record, consume)));
  assert.deepEqual(decisions.map((decision) => decision.allowed), [true, false, false]);
});

test("ambiguous or failed claims deny dispatch", async () => {
  for (const consume of [async () => "yes", async () => { throw new Error("timeout"); }]) {
    assert.deepEqual(await authorizePayment(intent, approval, consume), { allowed: false, reason: "unavailable" });
  }
});

test("expiry during the claim denies dispatch", async (context) => {
  context.mock.method(Date, "now", () => approval.expiresAt - 1);
  const result = await authorizePayment(intent, approval, async () => {
    Date.now.mock.mockImplementation(() => approval.expiresAt);
    return true;
  });
  assert.deepEqual(result, { allowed: false, reason: "expired" });
});
