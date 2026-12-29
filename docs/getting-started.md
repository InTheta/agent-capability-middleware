# Getting started: one resource, one grant, one receipt

Building a payment app with an existing provider? [Start the local payment backend](payment-backend.md) for a simulated payment with no gateway dependency.

Just testing? Start with [Test ACM without a wallet](test-acm.md). Feedback is welcome even
if you stop before integrating.

This guide follows one purchase from start to finish:

1. **Resource.** Pick one exact x402 resource and check its quote without spending.
2. **Grant.** A human approves a scoped, expiring, revocable grant for that resource.
3. **Receipt.** The agent buys through a protected gateway and accepts data only with a receipt.
4. **Revoke.** Revoking the grant makes the next request fail without settling.

The example resource is the current BTC market-risk snapshot:
`GET https://omniterminal.app/api/x402/v1/market-risk/BTC?scope=current` for `0.010` USDC on
Base Sepolia (`eip155:84532`). It returns `market_risk_snapshot.v1`.

You need Node.js 20+ and npm. Steps 1 and 2 need no account, wallet, private key or payment.

## 1. Check the resource without spending

Run the pinned preview from any empty directory:

```bash
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/refs/tags/v0.1.0-preview.25.tar.gz doctor \
  > acm-no-spend-report.json
```

Success requires:

```json
{
  "ok": true,
  "mode": "live_no_spend",
  "canonicalRoutes": 9,
  "spent": false,
  "secretsIncluded": false
}
```

The check reads Coinbase's public x402 Bazaar catalog, confirms the nine canonical Omni route
templates, and validates the exact Base Sepolia quote for the resource above. It does not sign
or settle a transaction.

## 2. Preview the receipt check locally

```bash
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/refs/tags/v0.1.0-preview.25.tar.gz demo buyer
```

Expected outcome: `ACM_BUYER_DEMO_OK`, with `spent: false` and
`acceptedSchema: "market_risk_snapshot.v1"`. This validates a synthetic paid result. It does
not create or revoke a real grant, contact a seller or prove settlement. The local
`0xmock_...` receipt is not a blockchain transaction.

## 3. Write the agent code

```bash
mkdir acm-example && cd acm-example
npm init -y
npm install github:InTheta/agent-capability-middleware#v0.1.0-preview.25
```

Create `buy-market-risk.mjs` for the agent. Have the operator create and revoke grants through their separate gateway client. The operator can use `createOmniRecipeGrant` with the BTC recipe, the agent ID and a short expiry.

```js
import {
  AgentCapabilityClient,
  createOmniPaymentRequest,
  createOmniX402Recipe,
  requireFreshPaidResult,
} from "@agent-capability-middleware/sdk";

const acm = new AgentCapabilityClient(process.env.ACM_GATEWAY_URL, {
  apiKey: process.env.ACM_API_KEY,
});

// The exact resource: URL, price, network, asset, payee and schema.
const recipe = {
  ...createOmniX402Recipe({ kind: "market_risk", symbol: "BTC" }),
  resourceUrl: "https://omniterminal.app/api/x402/v1/market-risk/BTC?scope=current",
  method: "GET",
};

const { ACM_APPROVED_GRANT_ID, ACM_PURCHASE_ID } = process.env;
if (!ACM_APPROVED_GRANT_ID || !ACM_PURCHASE_ID) {
  throw new Error("An operator-approved grant and stable purchase ID are required");
}

// The purchase: the gateway checks the grant and the exact quote before it signs.
const result = await acm.consumeX402Testnet(
  createOmniPaymentRequest(ACM_APPROVED_GRANT_ID, recipe, ACM_PURCHASE_ID),
);

// The receipt: data is returned only if paid, receipted, fresh and schema-matched.
const data = requireFreshPaidResult(result, { expectedSchema: recipe.schema });
console.log({ receiptId: result.receiptId, auditEventId: result.auditEventId, schema: data.schema });

```

The operator controls grant issuance and revocation. The client sends the grant ID, exact
resource and expected quote. Keep the purchase ID stable across retries of the same intent.
The gateway holds the payer private key. A gateway may
answer `needs_user_approval` with an `approvalId`. In that case the human approves the request
and the agent repeats it with that ID. The request pins its exact expected quote. The operator
should reconcile an uncertain outcome before retrying with the original purchase ID.

Do not run this file until step 4 gives you a protected gateway.

## 4. Run the controlled Base Sepolia test

Stop here until an ACM operator gives you a protected gateway URL and confirms its dedicated
testnet payer is funded. The packaged `partner-check` runs the whole
resource → grant → receipt → revoke → deny sequence and writes a redacted report.

```bash
export ACM_GATEWAY_URL='https://provided-gateway.example'
export ACM_CONFIRM_TESTNET_SPEND=yes
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/refs/tags/v0.1.0-preview.25.tar.gz partner-check \
  > acm-paid-report.json
unset ACM_API_KEY ACM_CONFIRM_TESTNET_SPEND
```

If the assigned deployment enforces a workload key, enter it through a hidden prompt first:

```bash
printf 'ACM API key: '; IFS= read -r -s ACM_API_KEY; printf '\n'; export ACM_API_KEY
```

The paid report must show a public receipt, an ACM audit event, fresh
`market_risk_snapshot.v1` data, `grant_revoked`, no second settlement and no included secrets.
Follow the complete [external developer checklist](design-partner-checklist.md).

## What the request and grant contain

The purchase request specifies the exact resource, method, purpose, expected quote and purchase
ID. The example grant sets domain, category, spend, approval and settlement restrictions and an
expiry. The gateway owns enforcement, signing and reconciliation.

`requireFreshPaidResult` validates the ACM response contract. It is not an independent chain
receipt verifier.

## Safety rules

- Keep workload credentials server-side.
- Never put a wallet private key in the SDK, CLI, agent prompt, or `.env` shared with a tester.
- Stop on an uncertain payment result. Do not retry blindly.
- Return only redacted acceptance reports.

## Next

- [How ACM compares](comparison.md) with x402 wallets, AP2, ACP, Visa and Skyfire.
- [SDK API](sdk-api.md), including [paid MCP tools](sdk-api.md#consume-a-paid-mcp-tool).
- Optional experimental seller previews. These are local offer-policy helpers, not live
  settlement or marketplace claims:

```bash
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/refs/tags/v0.1.0-preview.25.tar.gz demo developer-seller
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/refs/tags/v0.1.0-preview.25.tar.gz demo user-seller
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/refs/tags/v0.1.0-preview.25.tar.gz demo exchange
```

See [runnable examples](examples.md) for their exact boundaries.
