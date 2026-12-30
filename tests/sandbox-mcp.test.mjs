import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { createServer } from "node:http";
import test from "node:test";
import { fileURLToPath } from "node:url";

const entry = fileURLToPath(new URL("../sandbox/mcp.mjs", import.meta.url));
const payment = {
  accountId: "demo", agentId: "travel", provider: "stripe-test", recipient: "hotel",
  currency: "GBP", amountMinor: 12500, purpose: "Room", idempotencyKey: "booking-1",
};
const agent = { ACM_AGENT_TOKEN: "agent-test-credential" };
const operator = { ACM_OPERATOR_TOKEN: "operator-test-credential" };
const call = (name, args = { id: "pay-1" }) => ({ method: "tools/call", params: { name, arguments: args } });

async function session(port, role, calls) {
  const child = spawn(process.execPath, [entry], {
    env: { ...role, ACM_SANDBOX_PORT: String(port) }, timeout: 15000,
  });
  const exit = once(child, "close");
  let output = "";
  let errors = "";
  child.stdout.on("data", chunk => { output += chunk; });
  child.stderr.on("data", chunk => { errors += chunk; });
  const requests = [
    { method: "initialize", params: {
      protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1" },
    } },
    { method: "notifications/initialized", id: undefined },
    { method: "tools/list" },
    ...calls,
  ];
  child.stdin.end(requests.map((request, id) => JSON.stringify({ jsonrpc: "2.0", id, ...request })).join("\n") + "\n");
  const [code] = await exit;
  assert.doesNotMatch(output + errors, /test-credential|server-secret/);
  if (Object.keys(role).length !== 1) {
    assert.equal(code, 1);
    assert.equal(output, "");
    return;
  }
  assert.equal(code, 0, errors);
  const [hello, list, ...responses] = output.trim().split("\n").map(line => JSON.parse(line));
  assert.equal(hello.result.protocolVersion, "2025-06-18");
  assert.equal(responses.length, calls.length);
  return {
    names: list.result.tools.map(tool => tool.name),
    values: responses.map(item => JSON.parse(item.result.content[0].text)),
  };
}

async function listen(t, handler) {
  const server = createServer(handler);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  return server.address().port;
}

test("sandbox MCP separates roles and binds each tool to exactly one request", async t => {
  const requests = [];
  const port = await listen(t, async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    requests.push([req.headers.authorization, req.method, req.url, body && JSON.parse(body)]);
    res.end(JSON.stringify({ id: "pay-1", status: "simulated", payment, reference: "mock-1", secret: "server-secret" }));
  });
  const first = await session(port, agent, [
    call("propose_payment", payment), call("get_payment"), call("execute_payment"), call("reconcile_payment"),
    call("approve_payment"), call("revoke_payment"), call("get_payment", { id: "../admin" }),
    call("propose_payment", { ...payment, token: "injected" }), call("propose_payment", { ...payment, amountMinor: 0 }),
  ]);
  assert.deepEqual(first.names, ["get_payment", "propose_payment", "execute_payment", "reconcile_payment"]);
  assert.deepEqual(first.values[0].payment, payment);
  assert.equal(first.values[2].reference, "mock-1");
  assert.deepEqual(first.values.slice(4).map(x => x.code), [
    "unknown_tool", "unknown_tool", "invalid_arguments", "invalid_arguments", "invalid_arguments",
  ]);
  const second = await session(port, operator, [
    call("get_payment"), call("approve_payment"), call("revoke_payment"), call("execute_payment"),
    call("refund_payment"),
  ]);
  assert.deepEqual(second.names, ["get_payment", "approve_payment", "revoke_payment", "refund_payment"]);
  assert.equal(second.values[3].code, "unknown_tool");
  const a = "Bearer " + agent.ACM_AGENT_TOKEN;
  const o = "Bearer " + operator.ACM_OPERATOR_TOKEN;
  assert.deepEqual(requests, [
    [a, "POST", "/payments", payment], [a, "GET", "/payments/pay-1", ""],
    [a, "POST", "/payments/pay-1/execute", {}], [a, "POST", "/payments/pay-1/reconcile", {}],
    [o, "GET", "/payments/pay-1", ""], [o, "POST", "/payments/pay-1/approve", {}],
    [o, "POST", "/payments/pay-1/revoke", {}], [o, "POST", "/payments/pay-1/refund", {}],
  ]);
});

test("sandbox MCP rejects absent or mixed credentials", async () => {
  await session(8787, {}, []);
  await session(8787, { ...agent, ...operator }, []);
});

test("sandbox MCP suppresses private errors and never follows redirects or retries", async t => {
  let requests = 0;
  const port = await listen(t, (req, res) => {
    requests++;
    res.writeHead(requests === 1 ? 403 : 307, { location: "/other" });
    res.end("server-secret");
  });
  const { values } = await session(port, agent, [call("get_payment"), call("execute_payment")]);
  assert.deepEqual(values.map(x => x.code), ["request_rejected", "outcome_unknown"]);
  assert.equal(requests, 2);
});

test("real sandbox via stdio binds fee, human approval, execution, receipt and revocation", async t => {
  if (!process.getBuiltinModule?.("node:sqlite")) return t.skip("SQLite sandbox requires Node 22.13+");
  const { openSandbox } = await import("../sandbox/service.mjs");
  const sandbox = openSandbox(":memory:");
  const buyer = { ACM_AGENT_TOKEN: "agent-test-credential".repeat(2) };
  const reviewer = { ACM_OPERATOR_TOKEN: "operator-test-credential".repeat(2) };
  sandbox.provision("demo", buyer.ACM_AGENT_TOKEN, reviewer.ACM_OPERATOR_TOKEN, 50000, 0, 100);
  sandbox.server.listen(0, "127.0.0.1");
  await once(sandbox.server, "listening");
  t.after(() => {
    sandbox.server.close();
    sandbox.close();
  });
  const port = sandbox.server.address().port;
  const intent = { ...payment, agentId: "demo-agent" };
  const [proposal, other] = (await session(port, buyer, [
    call("propose_payment", intent), call("propose_payment", { ...intent, idempotencyKey: "booking-2" }),
  ])).values;
  assert.equal(proposal.status, "proposed");
  assert.equal(proposal.feeMinor, 125);
  assert.equal(proposal.totalMinor, 12625);
  assert.ok(proposal.expiresAt > Date.now());
  const args = { id: proposal.id };
  const [review, approval, revoked] = (await session(port, reviewer, [
    call("get_payment", args), call("approve_payment", args), call("revoke_payment", { id: other.id }),
  ])).values;
  assert.deepEqual(review, proposal);
  assert.equal(approval.status, "approved");
  assert.ok(approval.approvedAt);
  assert.equal(revoked.status, "revoked");
  const [receipt, reconciled, denied] = (await session(port, buyer, [
    call("execute_payment", args), call("reconcile_payment", args), call("execute_payment", { id: other.id }),
  ])).values;
  assert.equal(receipt.status, "simulated");
  assert.match(receipt.reference, /^sim_/);
  assert.ok(receipt.completedAt);
  assert.equal(receipt.actualSpend, 0);
  assert.deepEqual(reconciled, receipt);
  assert.equal(denied.status, 409);
  const [refunded] = (await session(port, reviewer, [call("refund_payment", args)])).values;
  assert.equal(refunded.status, "refunded");
  assert.match(refunded.refundReference, /_refund$/);
  assert.ok(refunded.refundedAt);
});
