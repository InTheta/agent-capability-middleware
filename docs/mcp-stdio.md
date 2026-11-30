# Local stdio MCP

Launch the installed ACM CLI as a subprocess with the command `acm` and the argument `mcp`. Use the installed executable's absolute path if your MCP host has a separate PATH. The server reads and writes one UTF-8 JSON-RPC message per line. It negotiates MCP 2024-11-05, 2025-03-26, 2025-06-18, or 2025-11-25 and exposes one tool after initialization.

## Synthetic onboarding

Start with no ACM environment settings. Initialize the server, send the `notifications/initialized` notification, then use `tools/list` and `tools/call`. Call `get_btc_market_risk` with a lowercase UUID v4 as the sole argument named `idempotencyKey`. The tool returns JSON in an MCP text content block.

The default response reports synthetic mode, a simulated decision, and zero spend. It includes a receipt beginning with `mock_acm_mcp_btc_market_risk_`, synthetic market-risk data, and the bound purchase preview. No gateway or seller receives a request. The same key produces the same synthetic receipt.

## Exact testnet purchase

The single resource is [BTC market risk](https://omniterminal.app/api/x402/v1/market-risk/BTC?scope=current), with method `GET`. The query string is exactly `scope=current`, matching the onboarding resource. The SDK submits the purchase intent to the protected gateway's `/v1/pay/x402/testnet/quoted` endpoint. The protected gateway applies the existing grant and quote checks before paying the seller.

The release pins the market-intelligence category, `build_current_btc_risk_brief` purpose, 0.010 USDC amount, Base Sepolia (`eip155:84532`), USDC asset `0x036CbD53842c5426634e7929541eC2318f3dCF7e`, and payee `0x733f40A4FA0cd13d59aBADE04b9eD2e9acAc6457`. Review those pins and configure a pre-existing grant with the corresponding resource, settlement and spend restrictions at the gateway before enabling testnet.

| Operator environment variable | Required value for testnet |
| --- | --- |
| ACM_CONFIRM_TESTNET_SPEND | Exactly `yes` |
| ACM_GATEWAY_URL | Protected HTTPS origin, or an HTTP origin on 127.0.0.1 or [::1] for a protected local gateway or tunnel |
| ACM_API_KEY | Protected gateway bearer token |
| ACM_MCP_GRANT_ID | Existing bounded testnet grant ID |

Pass the token in the subprocess environment through your MCP host's secret configuration. The agent supplies only the idempotency key. Tool inputs cannot specify a URL, HTTP method, grant, payee, amount, or wallet material. Successful testnet calls return fresh `market_risk_snapshot.v1` data with nonempty `receiptId` and `auditEventId` fields from the gateway.

## Errors and retries

Protocol errors use JSON-RPC error codes. Tool errors set `isError` and return a JSON text block with `code`, `message`, and `retry`. Startup failure exits with status 1 and a JSON diagnostic on stderr.

| Tool error code | Retry value | What to do |
| --- | --- | --- |
| invalid_arguments | none | Correct the argument shape before making a call. |
| unknown_tool | none | Use the tool name returned by `tools/list`. |
| policy_denied | none | Check the grant with the gateway operator. |
| approval_required | none | Resolve the approval with the gateway operator. |
| settlement_unknown | same_key_after_reconciliation | Verify the original operation with the gateway operator before retrying. |

A paid reply with missing IDs or missing, stale, wrong-schema, or malformed data returns `settlement_unknown` without exposing gateway details.

Generate one UUID v4 for each intended purchase. Keep it across tool calls or process restarts for that same purchase, using the same grant and gateway. A failed, timed-out, or disconnected call can have settled. Reconcile it before retrying and reuse the original key. The adapter sends one request per valid call, leaves settlement deduplication to the gateway, and follows no redirects.

Protocol and package tests use synthetic results and a loopback mock gateway. They perform no funded verification.
