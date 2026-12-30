import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import { createProviders } from "./providers.mjs";
import { openSandbox } from "./service.mjs";
import { stripeTestTransport } from "./stripe.mjs";

// Opt-in acceptance run against Stripe test mode. It approves its own payments,
// so it is a provider check and never evidence of human approval.
export async function checkStripe({ key, destination, request = fetch }) {
  if (!/^acct_\w+$/.test(destination ?? "")) throw new Error("Provide a test connected account ID");
  let drop = false;
  const network = async (url, options) => {
    const response = await request(url, options);
    if (!drop || options.method !== "POST") return response;
    drop = false;
    await response.arrayBuffer();
    throw new Error("Simulated lost response");
  };
  const app = openSandbox(":memory:", createProviders({ stripe: stripeTestTransport(key, network) }));
  const agent = randomBytes(32).toString("hex"), operator = randomBytes(32).toString("hex");
  const accountId = "stripe-check", run = randomUUID();
  app.provision(accountId, agent, operator, 1000, 0, 0);
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  async function call(token, route = "", body = {}) {
    const response = await fetch("http://127.0.0.1:" + app.server.address().port + "/payments" + route, {
      method: body ? "POST" : "GET", headers: { authorization: "Bearer " + token },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json();
    assert.equal(response.status, 200, data.error);
    return data;
  }
  async function approved(name, recipient = destination) {
    const { id } = await call(agent, "", { accountId, agentId: "demo-agent", provider: "stripe-test", currency: "GBP",
      amountMinor: 100, recipient, purpose: "Stripe acceptance check", idempotencyKey: run + "-" + name });
    await call(operator, "/" + id + "/approve");
    return id;
  }
  try {
    const first = await approved("concurrent");
    await Promise.all([call(agent, `/${first}/execute`), call(agent, `/${first}/execute`)]);
    const paid = await call(agent, `/${first}`, null);
    assert.equal(paid.status, "test_completed", "Transfer did not complete. Check the test balance, key permissions and destination");

    const second = await approved("lost-reply");
    drop = true;
    assert.equal((await call(agent, `/${second}/execute`)).status, "pending");
    const recovered = await call(agent, `/${second}/reconcile`);
    assert.equal(recovered.status, "test_completed");

    const third = await approved("rejected", "acct_0000000000000000");
    assert.equal((await call(agent, `/${third}/execute`)).status, "failed");

    const refunded = await call(operator, `/${first}/refund`);
    assert.equal(refunded.status, "refunded");
    drop = true;
    assert.equal((await call(operator, `/${second}/refund`)).status, "refund_pending");
    const refundRecovered = await call(agent, `/${second}/reconcile`);
    assert.equal(refundRecovered.status, "refunded");
    const { events } = await call(operator, `/${second}/events`, null);
    return { mode: "stripe_test", liveSpend: 0, transfer: paid.reference, recoveredTransfer: recovered.reference,
      rejectedTransfer: "failed", refund: refunded.refundReference, recoveredRefund: refundRecovered.refundReference,
      history: events.map(event => event.toStatus) };
  } finally {
    await new Promise(resolve => { app.server.close(resolve); app.server.closeAllConnections(); });
    app.close();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { ACM_STRIPE_TEST_KEY: key, ACM_STRIPE_TEST_DESTINATION: destination } = process.env;
  console.log(JSON.stringify(await checkStripe({ key, destination }), null, 2));
}
