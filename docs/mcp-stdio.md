# Local stdio MCP

The local stdio adapter exposes one tool, `get_btc_market_risk`. The SDK's five paid MCP helpers call a separately provisioned gateway. Run the local adapter with Node.js 20+ and npm. The preview.25 tag predates this command.

```sh
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/7659f4c5168c6c1eb97c2fedc4c497399c10aa5e.tar.gz mcp
```

The server waits for UTF-8 JSON-RPC on stdin and writes one response per line to stdout. It negotiates MCP 2024-11-05, 2025-03-26, 2025-06-18, or 2025-11-25.

### MCP host setup

For a host that accepts `mcpServers` JSON, use:

```json
{
  "mcpServers": {
    "ohnode-acm": {
      "command": "npx",
      "args": ["--yes", "https://github.com/InTheta/agent-capability-middleware/archive/7659f4c5168c6c1eb97c2fedc4c497399c10aa5e.tar.gz", "mcp"]
    }
  }
}
```

On Windows, run the same command in PowerShell using `npx.cmd` in place of `npx`. For an MCP host that launches executables directly, install the pinned archive in a local project with `npm.cmd install <archive-url>`, then use `node.exe` as the command and the absolute path to `node_modules/@agent-capability-middleware/sdk/dist/cli.js` followed by `mcp` as arguments. Use an absolute path to Node if the host has a different PATH. In JSON, use forward slashes or escape backslashes in Windows paths.

A source checkout works too. Run `npm ci` and `npm run build`, then launch `node /absolute/path/to/dist/cli.js mcp` with the path to that checkout.

### Claude Code and Codex CLI

After building the SDK as described above, open an empty scratch directory and set
`ACM_CLI` to the absolute path to the built `dist/cli.js`. Use the absolute Node
executable path if the host has a different PATH. The commands below use a POSIX shell.

**Claude Code (tested with 2.1.317)**

```sh
export CLAUDE_CONFIG_DIR="$(mktemp -d)"
claude mcp add --transport stdio --scope local -e ACM_CONFIRM_TESTNET_SPEND=no -- acm node "$ACM_CLI" mcp
claude mcp list
```

Look for `acm` with status `Connected`. Keep the `--` before `acm`: the
variadic `-e` option otherwise consumes the server name in this CLI version.
The configuration belongs to this directory within the temporary Claude profile.

**Codex CLI (tested with 0.125.0)**

```sh
export CODEX_HOME="$(mktemp -d)"
codex mcp add acm --env ACM_CONFIRM_TESTNET_SPEND=no -- node "$ACM_CLI" mcp
codex mcp list
```

Look for an enabled `acm` entry. `mcp list` shows registration. To check tool
discovery in an interactive session, open `codex` and use `/mcp`.

In either host, with a configured model session, try this prompt:

> Call ACM's get_btc_market_risk tool once with idempotencyKey
> 83e04b20-c2b8-4c87-b52e-81883e74d139 and return its receipt.

Expect `mode: synthetic`, `decision: simulated`, `spent: false`, and a
`mock_acm_mcp_btc_market_risk_` receipt. Model sign-in, where required for an
interactive session, is separate from ACM. The local synthetic MCP server needs
no credentials. Keep the temporary profile for this smoke check only.

### Synthetic transcript

Leave ACM testnet environment settings unset. On POSIX shells, send the four lines below with the here-document. In PowerShell, put those same four lines in a single-quoted here-string and pipe it to the launch command using `npx.cmd`.

```sh
npx --yes https://github.com/InTheta/agent-capability-middleware/archive/7659f4c5168c6c1eb97c2fedc4c497399c10aa5e.tar.gz mcp <<'JSONRPC'
{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","capabilities":{},"clientInfo":{"name":"manual-smoke","version":"1.0.0"}}}
{"jsonrpc":"2.0","method":"notifications/initialized"}
{"jsonrpc":"2.0","id":2,"method":"tools/list"}
{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"get_btc_market_risk","arguments":{"idempotencyKey":"83e04b20-c2b8-4c87-b52e-81883e74d139"}}}
JSONRPC
```

Expect three response lines with IDs 1, 2 and 3. Initialization negotiates `2025-11-25`. The tool list contains only `get_btc_market_risk`. Parse the call response's `result.content[0].text` as JSON. It contains these fields among the returned snapshot and binding:

```json
{
  "mode": "synthetic",
  "decision": "simulated",
  "spent": false,
  "receiptId": "mock_acm_mcp_btc_market_risk_83e04b20-c2b8-4c87-b52e-81883e74d139"
}
```

## Synthetic onboarding

Start with no ACM environment settings. Initialize the server, send the `notifications/initialized` notification, then use `tools/list` and `tools/call`. Call `get_btc_market_risk` with a lowercase UUID v4 as the sole argument named `idempotencyKey`. The tool returns JSON in an MCP text content block.

The default response reports synthetic mode, a simulated decision, and zero spend. It includes a receipt beginning with `mock_acm_mcp_btc_market_risk_`, synthetic market-risk data, and the bound purchase preview. No gateway or seller receives a request. The same key produces the same synthetic receipt.

## Exact testnet purchase

The single resource is [BTC market risk](https://omniterminal.app/api/x402/v1/market-risk/BTC?scope=current), with method `GET`. The query string is exactly `scope=current`, matching the onboarding resource. The SDK submits the purchase intent to the protected gateway's `/v1/pay/x402/testnet/quoted` endpoint. The protected gateway applies the existing grant and quote checks before paying the seller.

The release pins the market-intelligence category, `build_current_btc_risk_brief` purpose, 0.010 USDC amount, Base Sepolia (`eip155:84532`), USDC asset `0x036CbD53842c5426634e7929541eC2318f3dCF7e`, and payee `0x733f40A4FA0cd13d59aBADE04b9eD2e9acAc6457`. Before enabling testnet, a human operator must review those pins and issue a bounded grant through the protected gateway with the corresponding resource, settlement and spend restrictions.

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

Generate one UUID v4 for each intended purchase. Keep it across tool calls or process restarts for that same purchase, using the same grant and gateway. A failed, timed-out, or disconnected call can have settled. Reconcile it before retrying and reuse the original key. The adapter sends one request per valid call and follows no redirects. Repeating a key does not suppress a request in the adapter. Ask the operator to verify settlement with the configured gateway.

Protocol and package tests use synthetic results and a loopback mock gateway. They perform no funded verification.
