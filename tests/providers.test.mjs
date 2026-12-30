import assert from "node:assert/strict";
import test from "node:test";
import { dispatch, reconcile } from "../sandbox/providers.mjs";

const payment = {
  accountId: "account-1", agentId: "agent-1", provider: "stripe-test", currency: "GBP",
  recipient: "supplier-42", purpose: "invoice", amountMinor: 2450, idempotencyKey: "invoice-17",
};

test("default simulation returns stable evidence and rejects changed terms", async () => {
  const result = await dispatch(payment);
  assert.equal(result.status, "simulated");
  assert.deepEqual(await reconcile(payment), result);
  assert.deepEqual(await dispatch(payment), result);
  for (const edit of [{ amountMinor: 100 }, { purpose: "another" }, { agentId: "agent-2" },
    { recipient: "other" }, { provider: "bank-sandbox" }]) {
    assert.equal((await dispatch({ ...payment, ...edit })).status, "failed");
  }
  assert.notEqual((await dispatch({ ...payment, accountId: "other" })).reference, result.reference);
  assert.equal((await reconcile({ ...payment, idempotencyKey: "unknown" })).status, "pending");
});

test("sandbox instructions conserve units across all rails", async () => {
  const recipient = "0x" + "ab".repeat(20);
  for (const [edit, expected] of [
    [{}, { type: "stripe_transfer", amount: 2450, currency: "gbp", destination: "supplier-42" }],
    [{ provider: "bank-sandbox", amountMinor: 1 }, {
      type: "bank_transfer", beneficiaryId: "supplier-42", instructedAmount: { amount: "0.01", currency: "GBP" },
    }],
    [{ provider: "base-sepolia", currency: "USDC", recipient }, {
      type: "token_transfer", network: "eip155:84532", asset: "USDC", recipient, amountAtomic: "2450",
    }],
  ]) {
    let observed;
    const result = await dispatch({ ...payment, ...edit }, {
      async submit(request) {
        observed = request.body;
        return { ...request, status: "simulated" };
      },
    });
    assert.deepEqual(observed, expected);
    assert.equal(result.status, "simulated");
  }
});

test("wrong currency, invalid address and invalid amount never reach transport", async () => {
  let submissions = 0;
  const transport = { async submit() { submissions++; } };
  for (const edit of [{ currency: "USD" }, { provider: "other" }, { amountMinor: 0 },
    { amountMinor: 1.5 }, { provider: "base-sepolia", currency: "USDC" },
    { provider: "base-sepolia", currency: "USDC", recipient: "0x" + "0".repeat(40) }]) {
    assert.equal((await dispatch({ ...payment, ...edit }, transport)).status, "failed");
  }
  assert.equal(submissions, 0);
});

test("concurrent and uncertain submissions only reconcile with matching evidence", async () => {
  let submissions = 0;
  let evidence;
  const transport = {
    async submit(request) {
      submissions++;
      evidence = { ...request, status: "simulated" };
      throw new Error("lost response");
    },
    async lookup() { return { ...evidence, fingerprint: "wrong" }; },
  };
  const results = await Promise.all([dispatch(payment, transport), dispatch(payment, transport)]);
  assert.deepEqual(results.map(r => r.status), ["pending", "pending"]);
  assert.equal((await reconcile(payment, transport)).status, "pending");
  transport.lookup = async () => evidence;
  assert.equal((await reconcile(payment, transport)).status, "simulated");
  assert.equal(submissions, 1);
  // A fresh process can recover against the same provider record.
  assert.equal((await reconcile(payment, { lookup: transport.lookup })).status, "simulated");
});
