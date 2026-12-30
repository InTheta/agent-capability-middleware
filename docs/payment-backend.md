# Put agent approval in a payments backend

[Start the persistent sandbox](self-hosted.md) for multi-account testing, MCP review and restart recovery.

A customer asks an agent to pay a supplier £24.50. The payment app shows who will receive the money, which account will fund it, and the final total. The customer approves once. If the agent later requests £25 or changes the destination, the backend must stop and ask for a new approval.

The public SDK supplies a local authorization check. Your backend owns the customer session, account permissions, approval record and provider connection. The example uses a simulated provider. You can run it without an ACM operator, wallet, or payment account.

## Run the example

Use Node.js 20+ and npm. The example ships in the source checkout on `main` (preview.26). The older preview.25 archive predates it.

```sh
git clone https://github.com/InTheta/agent-capability-middleware.git
cd agent-capability-middleware
npm ci
npm run example:payment
```

Read [the HTTP example](../examples/payment-backend.mjs) alongside the [SDK contract](sdk-api.md#payment-authorization). Keep this demo on your development machine. A successful authorization permits one attempt. Only the provider can confirm its outcome.

## Choose the execution path

| Use case | What ACM checks | What you supply |
|---|---|---|
| Paid x402 API | The protected gateway enforces the grant and exact quote. The SDK validates the returned result. | An operator-provisioned Base Sepolia gateway and an approved grant. [Buyer walkthrough](getting-started.md) |
| Payment app or card partner | Your server checks one approved instruction before invoking a provider. | An authenticated customer session, account and beneficiary lookup, partner sandbox adapter, and durable records. |
| Stablecoin wallet | Your server checks one approved instruction before asking a protected signer to act. | A chain-specific adapter that binds the network, token contract, destination, amount in token units and fee limits to the approval. |

For the £24.50 example, the partner adapter should send exactly 2450 pence in GBP. If there is a fee, show the total debit and recipient amount separately before approval. Use a fresh approval when either changes. A token symbol alone cannot distinguish networks or token contracts.

## Replace the simulator

1. **Identify the caller.** Authenticate the agent and derive the tenant and funding account from server-side permissions. Resolve the destination to an immutable beneficiary or address. Reject unsupported rails and extra execution parameters.
2. **Collect approval separately.** Show the exact instruction in an authenticated customer or operator interface. Store the decision server-side. The agent can propose a payment and look up its status. Only the authorized human can approve it.
3. **Reserve before sending.** Check expiry, revocation, account restrictions, fees and remaining budget. In one transaction, reserve the amount and claim the approval and payment ID. A unique constraint must cover concurrent requests across workers and restarts.
4. **Submit once.** Use the checked fields to construct the provider request. Keep provider credentials and signing keys inside the protected service. Use one stable provider idempotency key per payment, and reject reuse for changed terms.
5. **Reconcile.** Record the provider reference and state. Verify provider callbacks, deduplicate events, and query the provider after a timeout. Keep an uncertain payment pending until resolved. Record refunds as separate events linked to the original payment.

Before enabling a partner sandbox, test two simultaneous submissions, an expired approval, a changed recipient, a process restart after submission and a delayed provider response. Check the provider's own records for duplicate execution. Local test results cover only the simulator.
