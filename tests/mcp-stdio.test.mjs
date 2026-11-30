import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";

const resourceUrl = "https://omniterminal.app/api/x402/v1/market-risk/BTC?scope=current";
const idempotencyKey = "83e04b20-c2b8-4c87-b52e-81883e74d139";
const expectedPayment = {
  amount: 0.01,
  network: "eip155:84532",
  asset: "0x036CbD53842c5426634e7929541eC2318f3dCF7e",
  payTo: "0x733f40A4FA0cd13d59aBADE04b9eD2e9acAc6457",
};
const rpc = (method, id, params) => JSON.stringify({ jsonrpc: "2.0", id, method, params });
const initialize = (version = "2025-11-25") => rpc("initialize", 1, {
  protocolVersion: version, capabilities: {}, clientInfo: { name: "test", version: "1" },
});
const ready = rpc("notifications/initialized");
const call = (id, args = { idempotencyKey }) => rpc("tools/call", id, {
  name: "get_btc_market_risk", arguments: args,
});

async function run(lines, env = {}) {
  const child = spawn(process.execPath, ["dist/cli.js", "mcp"], {
    env: {
      ...process.env,
      ACM_CONFIRM_TESTNET_SPEND: "",
      ACM_GATEWAY_URL: "",
      ACM_API_KEY: "",
      ACM_MCP_GRANT_ID: "",
      ...env,
    },
    signal: AbortSignal.timeout(10_000),
  });
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk) => { stdout += chunk; });
  child.stderr.setEncoding("utf8").on("data", (chunk) => { stderr += chunk; });
  const closed = once(child, "close");
  child.stdin.on("error", (error) => {
    if (error.code !== "EPIPE") child.emit("error", error);
  });
  child.stdin.end(lines.join("\r\n") + "\r\n");
  const [status] = await closed;
  const messages = stdout ? stdout.trimEnd().split("\n").map(JSON.parse) : [];
  assert.ok(messages.every((message) => message.jsonrpc === "2.0"));
  return { status, stderr, messages };
}

function toolData(message) {
  assert.equal(message.result.content[0].type, "text");
  return JSON.parse(message.result.content[0].text);
}

test("stdio lifecycle, strict tool schema and deterministic synthetic receipt", async () => {
  const { status, stderr, messages } = await run([
    "{", "[]", rpc("ping", 0), call("early"), initialize("2025-03-26"), call("too-early"),
    ready, ready, rpc("tools/list", 2),
    rpc("tools/call", undefined, { name: "get_btc_market_risk", arguments: { idempotencyKey } }),
    call(3, { idempotencyKey, resourceUrl: "https://example.invalid/" }),
    call(4, { idempotencyKey, walletKey: "never-echo-this" }),
    call(5, { idempotencyKey: idempotencyKey + "\n" }),
    rpc("tools/call", 6, { name: "unknown", arguments: { idempotencyKey } }),
    call(7), call(8), rpc("unavailable", 9),
  ], { ACM_GATEWAY_URL: "invalid even as a URL" });
  assert.equal(status, 0);
  assert.equal(stderr, "");
  assert.deepEqual(messages.map(({ id }) => id), [
    null, null, 0, "early", 1, "too-early", 2, 3, 4, 5, 6, 7, 8, 9,
  ]);
  assert.deepEqual(messages.slice(0, 6).map((m) => m.error?.code), [
    -32700, -32600, undefined, -32002, undefined, -32002,
  ]);
  assert.deepEqual(messages[4].result.capabilities, { tools: {} });
  assert.equal(messages[4].result.protocolVersion, "2025-03-26");
  const [tool] = messages[6].result.tools;
  assert.equal(messages[6].result.tools.length, 1);
  assert.equal(tool.name, "get_btc_market_risk");
  assert.equal(tool.inputSchema.additionalProperties, false);
  for (const message of messages.slice(7, 10)) {
    assert.equal(message.result.isError, true);
    assert.equal(toolData(message).code, "invalid_arguments");
  }
  assert.equal(toolData(messages[10]).code, "unknown_tool");
  const synthetic = toolData(messages[11]);
  assert.equal(synthetic.mode, "synthetic");
  assert.equal(synthetic.spent, false);
  assert.equal(synthetic.receiptId, "mock_acm_mcp_btc_market_risk_" + idempotencyKey);
  assert.equal(synthetic.resourceBody.freshness.status, "synthetic");
  assert.equal(synthetic.binding.resourceUrl, resourceUrl);
  assert.equal(synthetic.binding.method, "GET");
  assert.deepEqual(synthetic.binding.expectedPayment, expectedPayment);
  assert.deepEqual(toolData(messages[12]), synthetic);
  assert.equal(messages[13].error.code, -32601);
  assert.doesNotMatch(JSON.stringify(messages), /never-echo-this/);
});

test("testnet opt-in requires a protected origin, API token and operator grant", async () => {
  const env = { ACM_CONFIRM_TESTNET_SPEND: "yes" };
  for (const config of [
    env,
    { ...env, ACM_GATEWAY_URL: "http://example.invalid", ACM_API_KEY: "local-test", ACM_MCP_GRANT_ID: "grant_mock" },
    { ...env, ACM_GATEWAY_URL: "https://user:secret@example.invalid", ACM_API_KEY: "local-test", ACM_MCP_GRANT_ID: "grant_mock" },
    { ...env, ACM_GATEWAY_URL: "https://example.invalid", ACM_API_KEY: "local-test" },
  ]) {
    const reply = await run([initialize(), ready, call(2)], config);
    assert.equal(reply.status, 1);
    assert.deepEqual(reply.messages, []);
    assert.equal(JSON.parse(reply.stderr).code, "mcp_unavailable");
    assert.doesNotMatch(reply.stderr, /secret|local-test|example\.invalid/);
  }
});

test("explicit opt-in sends the exact bounded purchase only to the loopback mock", async (t) => {
  const requests = [];
  let redirects = 0;
  const gateway = createServer(async (req, res) => {
    if (req.url === "/redirect-target") {
      redirects += 1;
      return res.end("{}");
    }
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization, body: JSON.parse(body) });
    res.setHeader("content-type", "application/json");
    const payloads = [
      { decision: "paid", receiptId: "mock_gateway_receipt", resourceBody: { schema: "market_risk_snapshot.v1" } },
      { decision: "deny", reason: "private denial metadata" },
      { decision: "needs_user_approval", approvalUrl: "https://private.invalid/" },
      { decision: "paid" },
      { message: "private error payload" },
      { message: "private redirect payload" },
    ];
    const attempt = requests.length;
    if (attempt === 5) res.statusCode = 503;
    if (attempt === 6) res.writeHead(307, { location: "/redirect-target" });
    res.end(JSON.stringify(payloads[attempt - 1]));
  });
  gateway.listen(0, "127.0.0.1");
  await once(gateway, "listening");
  t.after(() => new Promise((resolve) => gateway.close(resolve)));

  const config = {
    ACM_GATEWAY_URL: "http://127.0.0.1:" + gateway.address().port,
    ACM_API_KEY: "mock_gateway_token",
    ACM_MCP_GRANT_ID: "grant_mock",
  };
  const noSpend = await run([initialize(), ready, call(2)], config);
  assert.equal(toolData(noSpend.messages[1]).mode, "synthetic");
  assert.equal(requests.length, 0);

  const { status, stderr, messages } = await run([
    initialize("unknown-version"), ready, call(2, { idempotencyKey, grantId: "wrong_grant" }),
    call(3), call(4), call(5), call(6), call(7), call(8),
  ], { ...config, ACM_CONFIRM_TESTNET_SPEND: "yes" });
  assert.equal(status, 0);
  assert.equal(stderr, "");
  assert.equal(messages[0].result.protocolVersion, "2025-11-25");
  assert.equal(requests.length, 6);
  assert.equal(redirects, 0);
  for (const request of requests) {
    assert.deepEqual(request, {
      method: "POST",
      url: "/v1/pay/x402/testnet/quoted",
      authorization: "Bearer mock_gateway_token",
      body: {
        grantId: "grant_mock",
        resourceUrl,
        method: "GET",
        category: "market_intelligence",
        purpose: "build_current_btc_risk_brief",
        idempotencyKey,
        expectedPayment,
      },
    });
  }
  assert.equal(toolData(messages[1]).code, "invalid_arguments");
  assert.equal(toolData(messages[2]).receiptId, "mock_gateway_receipt");
  assert.deepEqual(messages.slice(3).map((message) => {
    assert.equal(message.result.isError, true);
    const { code, retry } = toolData(message);
    return [code, retry];
  }), [
    ["policy_denied", "none"],
    ["approval_required", "none"],
    ["settlement_unknown", "same_key_after_reconciliation"],
    ["settlement_unknown", "same_key_after_reconciliation"],
    ["settlement_unknown", "same_key_after_reconciliation"],
  ]);
  assert.doesNotMatch(JSON.stringify(messages), /mock_gateway_token|private|wrong_grant/);
});
