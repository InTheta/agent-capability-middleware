# Run the payment sandbox

Use Node 22.13+ with SQLite enabled. From a fresh Git checkout run:

    npm run sandbox

The server binds to 127.0.0.1:8787 and uses the tracked SDK build. The first start creates a local database and separate agent and operator credentials in .acm-sandbox/demo-account. Restart with the same directory to retain state. The default simulator runs without an external account. Never give an agent filesystem access to the operator credential. For a shared host run the server under a separate OS identity and provision each client with only its own credential.

## Run a review

In another terminal at the repository root, install curl and use a POSIX shell. This request spends no money.

    . .acm-sandbox/demo-account/agent.env
    curl -sS -H "Authorization: Bearer $ACM_AGENT_TOKEN" -H 'Content-Type: application/json' \
      -d '{"accountId":"demo-account","agentId":"demo-agent","provider":"stripe-test","currency":"GBP","amountMinor":2450,"recipient":"supplier-42","purpose":"Invoice 17","idempotencyKey":"invoice-17"}' \
      http://127.0.0.1:8787/payments

Copy the returned id. In an independent human terminal, review the recipient, amount, fee, and total before typing approve. Replace ID with the returned UUID.

    node --env-file=.acm-sandbox/demo-account/operator.env sandbox/review.mjs ID

Return to the agent terminal and substitute the same ID.

    curl -sS -X POST -H "Authorization: Bearer $ACM_AGENT_TOKEN" http://127.0.0.1:8787/payments/ID/execute
    curl -sS -H "Authorization: Bearer $ACM_AGENT_TOKEN" http://127.0.0.1:8787/payments/ID

A simulated receipt includes a reference and actualSpend of zero. Repeating the same request returns its current state. Changed terms under the same key return 409. Approval expires ten minutes after proposal. The operator can run the review command with a final revoke argument before dispatch. Pending payments retain their budget. POST /payments/ID/reconcile asks for evidence without resubmitting. A lost in-memory simulator response can remain pending after restart.

## Refund and audit

After a payment completes, the operator can refund it in full. Partial refunds are not supported.

    node --env-file=.acm-sandbox/demo-account/operator.env sandbox/review.mjs ID refund

A refund that loses its response stays at refund_pending and keeps its budget. Either the agent calls reconcile, which only reads, or the operator repeats the refund with the same provider idempotency key. A confirmed refund returns the amount and fee to the account limit. A rejected refund restores the completed status.

Either role can read the history of a payment:

    curl -sS -H "Authorization: Bearer $ACM_AGENT_TOKEN" http://127.0.0.1:8787/payments/ID/events

Database triggers record each status change in the same transaction and block edits to the history. Someone with write access to the database file can still remove those triggers, so protect the file.

## Use Stripe test mode

By default every rail is simulated. To send stripe-test payments to Stripe, use a test-mode secret key, or a restricted test key that can read and write transfers. You also need a connected test account that can receive transfers and an available GBP test balance. Put the key in a private file outside the checkout, readable only by the server:

    ACM_STRIPE_TEST_KEY=your-test-mode-key

    node --env-file=/private/stripe.env sandbox/start.mjs

Set recipient to the connected account ID, such as acct_123. The server refuses live keys at startup and accepts a transfer only when Stripe reports livemode false and the amount, currency, destination and approval fingerprint all match. The status is then test_completed with the Stripe transfer ID as its reference. No real money moves.

A timeout, rate limit or server error leaves the payment pending. Reconcile looks it up without resubmitting. If Stripe has no matching transfer, the payment stays pending and holds its budget, because an absent record does not prove the request was never accepted.

Run the acceptance check before relying on your Stripe setup. Add ACM_STRIPE_TEST_DESTINATION to the same private file first. The check creates two £1 test transfers, drops one transfer response and one refund response, recovers both, tests a rejected destination and refunds the transfers:

    node --env-file=/private/stripe.env sandbox/stripe-check.mjs

The check approves its own payments, so it tests the provider connection and says nothing about human approval.

## Configure an MCP client

Use an absolute path to node and the following arguments, replacing the paths with your checkout and role file. Launch an independent operator client only under human control. The role token conveys authority. The server cannot prove a human was present at an MCP call.

    node --env-file=.acm-sandbox/demo-account/agent.env sandbox/mcp.mjs
    node --env-file=.acm-sandbox/demo-account/operator.env sandbox/mcp.mjs

Agents can propose_payment with the JSON above, then get_payment, execute_payment or reconcile_payment with an id. Operators can get_payment, approve_payment, revoke_payment and refund_payment. Keep the operator process separate from autonomous agents.

## Host a developer account

Set ACM_SANDBOX_DIR to a private persistent directory for both server and provisioning. Use an SSH tunnel for remote clients. Set ACM_SANDBOX_PORT on both sides for a custom port. Create an account with its own credentials and lifetime budgets:

    ACM_GBP_LIMIT=500000 ACM_USDC_LIMIT=100000000 ACM_FEE_BPS=25 npm run sandbox -- provision partner-one

Use partner-one as accountId and demo-agent as agentId. Limits are in pence and millionths of USDC. Stripe-test and bank-sandbox share a GBP limit. Base-sepolia takes a nonzero hexadecimal wallet address. All three map instructions locally unless Stripe test mode is configured. The default fee is zero. A configured fee rounds up per payment and counts toward the limit. Pending and completed payments consume the limit until a refund is confirmed. Inspect feeMinor and totalMinor before approval. No fee is collected.

## Model a commercial pilot

Run the following from the checkout. All figures are hypothetical for one month, in pence. The calculator estimates the percentage on aggregate volume. Per-transaction rounding can change actual totals.

    node --input-type=module -e 'import {project} from "./sandbox/pricing.mjs"; console.log(project({accounts:10,subscription:4900,attempts:2000,usage:2,approvedVolume:1000000,bps:25,costPerAttempt:1,fixedCosts:20000}))'

This models £490 subscriptions, £40 usage and £25 volume fees. After £220 assumed costs, contribution is £335. Set unused price components to zero to compare models. Replace costs with measured provider, support and infrastructure charges. The calculator creates no invoices.

## Integration boundary

The server uses a local simulator unless Stripe test mode is configured. The bank-sandbox and base-sepolia rails are always simulated. Other transports can be injected behind sandbox/providers.mjs. Production integrations still need customer authentication, callback verification, settlement accounting and independent operating controls. The x402 buyer continues to use its separate protected grant and signing gateway. See [payment backend integration](payment-backend.md).
