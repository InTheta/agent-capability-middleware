# Agent Capability Middleware Public SDK — Codex Rules

## Public boundary

- Product doctrine: x402 moves money; ACM governs authority. Lead public claims with exact
  paid-resource authorization and protected payer custody. Two-way data licensing and auctions are
  future product hypotheses, not SDK release claims.
- This repository contains the dependency-light public SDK, local evidence minimizers, examples, and draft implementation profiles. It does not contain hosted vault, payer custody, provider secrets, or production policy state.
- The SDK may request a paid call from a protected ACM gateway. It must never accept, store, derive, print, or transmit a wallet private key or seed phrase.
- Keep live/funded examples opt-in. Do not run them from `test`, `verify`, package lifecycle scripts, or CI.
- Label features as implemented, verified live, prepared, planned, or hypothesis; do not turn
  testnet proof into mainnet or customer-traction language.
- The zero-key CLI may make read-only Bazaar calls and run local demos. `src/offers.ts` is an
  experimental, in-memory, fixed-price preview only. It must not claim custody, settlement,
  auctions, live liquidity, guaranteed user earnings, or a production marketplace. Hosted
  user-side fulfilment remains gated on two unaided external-developer buyer completions.

## Data learning

- Do not read cookies or browser session tokens. Prefer user-selected exports and explicit browser APIs.
- Parse/minimize locally. Upload only aggregate signals with provenance, confidence, and privacy metadata.
- Exclude raw order IDs, addresses, payment details, sensitive categories, and product titles.
- Derived candidates remain unreadable to agents until the user confirms them under a scoped grant.

## x402

- Public client methods send grant and policy metadata to a configured gateway; the gateway owns signing and reconciliation.
- Paid MCP client calls are restricted to explicit tool-name unions and use the gateway's native
  MCP adapter; never expose an arbitrary tool proxy or accept payer material.
- Bind exact HTTPS resource, method, network, asset, amount, recipient, purpose, category, grant, and idempotency.
- Preserve the distinction between read-only challenge inspection and funded execution.
- CDP Bazaar search/merchant helpers are public and keyless. Do not attach ACM bearer tokens, payer keys, or CDP seller credentials to discovery calls, and do not claim a seller is indexed until the catalog returns it after CDP settlement.
- The reference server remains non-production and does not implement payer custody.

## Verification and documentation

- Run `npm run verify` (or `pnpm run verify`) for source, consumer typecheck, tests, package smoke,
  quickstart, and the clean-room packed install. Keep scripts package-manager neutral.
- Keep package lifecycle and clean-room scripts OS-neutral. Use Node filesystem APIs for cleanup and
  invoke installed bins through the active package manager; do not assume Unix `rm` or bin shims.
- Keep the clean-room `example:fresh-dev` in `verify`; it must install the packed artifact into a
  new temporary project, use an unmistakably mock receipt, and perform no external request or spend.
- Keep installed `acm partner-check` no-spend by default. Its funded path must require both a
  protected gateway URL and `ACM_CONFIRM_TESTNET_SPEND=yes`, return no paid body or credential in
  its report, revoke after success, and prove the next request creates no settlement.
- Keep installed acm mcp synthetic by default, with no gateway or seller request.
  Local tool input is limited to the idempotency key for the canonical BTC market-risk GET.
  Testnet requires explicit operator opt-in, a configured protected gateway, and a pre-existing
  bounded grant. Reconcile unknown outcomes before retrying the same idempotency key.
- Keep generated `dist/` tracked while the preview is installed directly from GitHub. Git-hosted
  package managers must not need to run an unapproved `prepare` script merely to expose the CLI.
- Add a focused request-shape test for every public client method.
- Update `README.md`, `docs/sdk-api.md`, relevant integration docs, examples, specs/status claims, and these rules whenever the public contract changes.


Omni preview.25 pricing: news recipes use 0.010 USDC; preserve 0.001 for entity
resolution. The bounded MCP union includes published premarket research at 0.100
USDC. Keep historical immutable preview coverage separate from the current versioned package contract.

For provider-neutral payments, require a server-authenticated human approval and atomic consumption. Keep the local HTTP rehearsal simulated and reject changed terms or repeat attempts.

The hosted sandbox may call Stripe only with an operator-supplied test-mode key. Refuse live keys, require livemode false in evidence, keep refunds operator-only, and never run sandbox:stripe-check from tests, verify or CI.
