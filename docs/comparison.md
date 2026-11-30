# How ACM compares

Checked on 30 November 2026 against official vendor and project pages only. These products
change often, so check the linked pages before relying on any row. Where an official page did
not describe a detail, this page says so instead of filling the gap.

## What ACM does

ACM lets an agent request **one exact x402 resource** under **a human-issued grant**. The request
fixes the URL or MCP tool, expected payment and idempotency key. The grant sets spend and resource
limits, approved settlement terms and expiry. A protected gateway
holds the payer key. The agent gets data only with a settlement `receiptId` and an ACM
`auditEventId`. After revocation, the next request is denied and does not settle. This is
implemented on Base Sepolia testnet. Mainnet is not claimed.

## Comparison

| Approach | What the human authorizes | Receipt or proof | Rail |
|---|---|---|---|
| **ACM** (this repo) | A revocable grant sets resource and spend limits. The purchase request pins the exact resource, quote and purpose | Gateway `receiptId` plus ACM `auditEventId` | x402 USDC on Base Sepolia (testnet) |
| [x402](https://www.x402.org) ([CDP docs](https://docs.cdp.coinbase.com/x402/welcome)) | The protocol defines the HTTP 402 challenge and payment per request. The pages read describe no human mandate or spend cap | Not named on the pages read | Stablecoins on EVM chains, Solana and more |
| [Coinbase agentic accounts and wallet MCP](https://docs.cdp.coinbase.com/x402/agentic-accounts/overview.md) | Saved spending policy for an agent wallet. [Approval mode](https://docs.cdp.coinbase.com/coinbase-for-agents/wallet-mcp/references/execution-modes.md) waits for the user through an approval URL | A `requestId` for recovery. The docs warn that "signed or accepted is not confirmed" | USDC on Base, with Solana support |
| [AWS Bedrock AgentCore Payments](https://docs.aws.amazon.com/bedrock-agentcore/latest/devguide/payments-process-payment.html) | A time-bounded payment session can enforce a budget over a configured payment instrument | Signed settlement proof for the merchant retry | x402, MPP, AWS Billing |
| [AP2](https://ap2-protocol.org/) | Signed [Checkout and Payment Mandates](https://ap2-protocol.org/ap2/payment_mandate/) (SD-JWT). Open mandates carry amount range, budget, allowed payees and instruments. Closed mandates fix one checkout | A Payment Receipt with status, mandate hash reference, `payment_id` and optional PSP or network confirmation IDs | Cards first. Push payments are on the roadmap, and a sample covers x402 |
| [Agentic Commerce Protocol](https://www.agenticcommerce.dev/) with [Stripe](https://docs.stripe.com/agentic-commerce) | Shared Payment Tokens, which are scoped payment credentials for agent purchases. Merchants accept or decline per agent or per transaction. Exact scoping was not verified for this page | Not named on the pages read | Cards through Stripe. Stripe also mentions machine payments over x402 |
| [Visa Intelligent Commerce](https://developer.visa.com/capabilities/visa-intelligent-commerce) | Consumer-approved purchase instructions with Visa Payment Passkeys, device binding and step-up authentication | Not named on the page read. The page shows a provisioned token ID and purchase-instruction credentials | Tokenized Visa cards |
| [Skyfire KYAPay](https://docs.skyfire.xyz/docs/kyapay-tokens.md) | A buyer agent creates a JWT `pay` token for one seller service, committing a payment value. A `kya` token carries verified identity | Charge and settlement pages exist but were not reviewed | Stablecoins |

## Where ACM fits

- **With x402.** ACM is an authority layer in front of an x402 payer, not a replacement for
  x402. Sellers keep running ordinary x402 resource servers.
- **With wallet policies.** Wallet spending policies limit an account. ACM limits a single
  agent request to one exact resource, purpose and payee under a revocable human grant.
- **With mandate protocols.** AP2 mandates and ACM grants overlap in intent. ACM is narrower.
  It targets per-request x402 resources and paid MCP tools rather than merchant checkout, and
  it does not issue signed verifiable credentials today.
- **With card-network agent programs.** ACP, Visa and similar programs cover card checkout.
  ACM does not handle cards.

## What ACM does not claim

ACM does not claim mainnet settlement, independent on-chain receipt verification in the SDK,
signed mandate credentials, merchant checkout, card payments, production identity or a
production marketplace. See the [README boundaries](../README.md#boundaries).
