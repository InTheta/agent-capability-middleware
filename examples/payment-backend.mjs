// Run a complete loopback rehearsal. All identities and approvals are fixtures.
import assert from "node:assert/strict";
import { once } from "node:events";
import { createServer } from "node:http";
import { authorizePayment } from "@agent-capability-middleware/sdk";

const reviewed = Object.freeze({
  accountId: "demo-account", agentId: "demo-agent", provider: "mock-gbp",
  recipient: "supplier-42", currency: "GBP", amountMinor: 2450,
  purpose: "Invoice 17", idempotencyKey: "invoice-17",
});
// In a payment app this comes from authenticated human review, never the agent.
const approval = {
  approvalId: "review-17", approvedBy: "demo-customer", status: "approved",
  expiresAt: Date.now() + 60_000, payment: reviewed,
};
const reservations = new Set();
async function consume(id, account, key) {
  // Only atomic in this single process. Use a transaction in shared storage.
  const paymentKey = JSON.stringify([account, key]);
  if (id !== approval.approvalId || approval.expiresAt <= Date.now() ||
      reservations.has(id) || reservations.has(paymentKey)) return false;
  reservations.add(id);
  reservations.add(paymentKey);
  return true;
}

const simulatedOrders = [];
const server = createServer(async (request, response) => {
  function reply(status, body) {
    response.writeHead(status, { "content-type": "application/json" });
    response.end(JSON.stringify(body));
  }
  if (request.method !== "POST" || request.url !== "/payments") return reply(404, {});
  let text = "";
  request.setEncoding("utf8");
  try {
    for await (const chunk of request) {
      text += chunk;
      if (text.length > 4096) return reply(413, {});
    }
    const decision = await authorizePayment(JSON.parse(text), approval, consume);
    if (!decision.allowed) return reply(409, { reason: decision.reason });
    simulatedOrders.push(decision.payment);
    reply(201, { status: "simulated", actualSpend: 0 });
  } catch {
    reply(400, { reason: "invalid_request" });
  }
});

server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  async function submit(payment) {
    const response = await fetch("http://127.0.0.1:" + server.address().port + "/payments", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payment),
    });
    const result = await response.json();
    console.log(response.status, result);
    return result;
  }
  assert.equal((await submit({ ...reviewed, amountMinor: 2500 })).reason, "mismatch");
  const results = await Promise.all([submit(reviewed), submit(reviewed)]);
  assert.equal(results.filter(r => r.status === "simulated").length, 1);
  assert.equal(results.filter(r => r.reason === "already_used").length, 1);
  assert.deepEqual(simulatedOrders, [reviewed]);
} finally {
  server.close();
}
