import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createProviders, dispatch, reconcile } from "../sandbox/providers.mjs";
import { stripeTestTransport } from "../sandbox/stripe.mjs";

const skip = Number(process.versions.node.split(".")[0]) < 22;
const key = "sk_test_example", destination = "acct_supplier";
const payment = { accountId: "demo-account", agentId: "demo-agent", provider: "stripe-test", currency: "GBP",
  amountMinor: 2450, recipient: destination, purpose: "invoice", idempotencyKey: "invoice-17" };

// A stateful stand-in for the documented Stripe transfer contract.
function fakeStripe() {
  const stripe = { transfers: new Map(), replies: new Map(), posts: [], change: value => value, fault: undefined };
  const failure = (status, type) => Response.json({ error: { type, message: key } }, { status });
  stripe.request = async (url, { method, headers, body, redirect }) => {
    const { origin, pathname, searchParams } = new URL(url);
    assert.equal(origin, "https://api.stripe.com");
    assert.equal(headers.authorization, "Bearer " + key);
    assert.equal(redirect, "error");
    const fault = stripe.fault;
    if (method === "POST") stripe.fault = undefined;
    if (method === "POST" && fault?.status) return failure(fault.status, fault.type);
    const [, , , id, reversal] = pathname.split("/");
    let data;
    if (method === "GET") {
      const all = [...stripe.transfers.values()];
      data = id ? stripe.transfers.get(id)
        : { object: "list", data: all.filter(t => t.transfer_group === searchParams.get("transfer_group")).map(stripe.change) };
      return Response.json(id ? stripe.change(data) : data);
    }
    const form = Object.fromEntries(new URLSearchParams(body));
    const idempotency = headers["idempotency-key"];
    stripe.posts.push([pathname, idempotency]);
    const prior = stripe.replies.get(idempotency);
    if (prior && prior.body !== body) return failure(400, "idempotency_error");
    if (prior) data = prior.data;
    else if (reversal) {
      const transfer = stripe.transfers.get(id);
      if (transfer.reversed) return failure(400, "invalid_request_error");
      data = { id: "trr_" + stripe.posts.length, object: "transfer_reversal", transfer: id, amount: Number(form.amount) };
      Object.assign(transfer, { reversed: true, amount_reversed: data.amount, reversals: { data: [data] } });
    } else {
      if (form.destination === "acct_0000000000000000") return failure(400, "invalid_request_error");
      data = { id: "tr_" + stripe.posts.length, object: "transfer", livemode: false, amount: Number(form.amount),
        currency: form.currency, destination: form.destination, transfer_group: form.transfer_group,
        metadata: { acm_fingerprint: form["metadata[acm_fingerprint]"] }, reversed: false, amount_reversed: 0 };
      stripe.transfers.set(data.id, data);
    }
    stripe.replies.set(idempotency, { body, data });
    if (fault === "lost") throw new Error("lost response");
    return Response.json(stripe.change(data));
  };
  return stripe;
}

test("Stripe transport refuses live and malformed keys", () => {
  for (const bad of [undefined, "", "sk_live_example", "rk_live_example", "pk_test_example", "sk_test_a\nb"])
    assert.throws(() => stripeTestTransport(bad), /test-mode keys only/);
  stripeTestTransport("rk_test_example");
});

test("only matching test-mode evidence completes a Stripe payment", async () => {
  for (const edit of [{ livemode: true }, { livemode: undefined }, { amount: 1 }, { destination: "acct_other" },
    { currency: "usd" }, { transfer_group: "other" }, { metadata: {} }, { object: "charge" }]) {
    const stripe = fakeStripe();
    stripe.change = value => ({ ...value, ...edit });
    const transport = stripeTestTransport(key, stripe.request);
    assert.equal((await dispatch(payment, transport)).status, "pending");
    assert.equal((await reconcile(payment, transport)).status, "pending");
    stripe.change = value => value;
    assert.deepEqual(await reconcile(payment, transport), { status: "test_completed", reference: "tr_1" });
    assert.equal(stripe.posts.length, 1);
  }
});

test("definitive rejections fail while ambiguous responses stay pending", async () => {
  for (const [status, type, expected] of [[400, "invalid_request_error", "failed"], [402, "invalid_request_error", "failed"],
    [401, "invalid_request_error", "failed"], [400, "idempotency_error", "pending"],
    [409, "invalid_request_error", "pending"], [429, "invalid_request_error", "pending"], [500, "api_error", "pending"]]) {
    const stripe = fakeStripe();
    stripe.fault = { status, type };
    const result = await dispatch(payment, stripeTestTransport(key, stripe.request));
    assert.equal(result.status, expected, status + " " + type);
    assert.doesNotMatch(JSON.stringify(result), /sk_test/);
  }
  const stripe = fakeStripe();
  assert.equal((await dispatch({ ...payment, recipient: "weekaway" }, stripeTestTransport(key, stripe.request))).status, "failed");
  assert.equal(stripe.posts.length, 0);
});

async function sandbox(t, path, provider) {
  const { openSandbox } = await import("../sandbox/service.mjs");
  const agent = "a".repeat(40), operator = "o".repeat(40);
  const app = openSandbox(path, provider);
  app.server.listen(0, "127.0.0.1");
  await once(app.server, "listening");
  const stop = async () => {
    await new Promise(resolve => { app.server.close(resolve); app.server.closeAllConnections(); });
    app.close();
  };
  const call = async (role, route = "", body = {}, status = 200) => {
    const response = await fetch("http://127.0.0.1:" + app.server.address().port + "/payments" + route, {
      method: body ? "POST" : "GET", headers: { authorization: "Bearer " + (role === "agent" ? agent : operator) },
      body: body ? JSON.stringify(body) : undefined });
    assert.equal(response.status, status);
    return response.json();
  };
  return { app, stop, call, provision: limit => app.provision("demo-account", agent, operator, limit) };
}

test("refund recovers after a lost reply and restart, releases budget and keeps history", { skip }, async t => {
  const dir = mkdtempSync(join(tmpdir(), "acm-stripe-"));
  const path = join(dir, "test.sqlite"), stripe = fakeStripe();
  const live = () => createProviders({ stripe: stripeTestTransport(key, stripe.request) });
  let s = await sandbox(t, path, live());
  t.after(async () => { await s.stop(); rmSync(dir, { recursive: true, force: true }); });
  s.provision(2450);
  const { id } = await s.call("agent", "", payment);
  await s.call("operator", `/${id}/refund`, {}, 409);
  await s.call("operator", `/${id}/approve`);
  stripe.fault = "lost";
  assert.equal((await s.call("agent", `/${id}/execute`)).status, "pending");
  await s.call("operator", `/${id}/refund`, {}, 409);
  await s.stop();
  s = await sandbox(t, path, live());
  assert.equal((await s.call("agent", `/${id}/reconcile`)).reference, "tr_1");
  await s.call("agent", `/${id}/refund`, {}, 403);

  // Held budget blocks a second payment until the refund is confirmed.
  const other = await s.call("agent", "", { ...payment, idempotencyKey: "second" });
  await s.call("operator", `/${other.id}/approve`);
  await s.call("agent", `/${other.id}/execute`, {}, 409);
  stripe.fault = "lost";
  assert.equal((await s.call("operator", `/${id}/refund`)).status, "refund_pending");
  await s.call("agent", `/${other.id}/execute`, {}, 409);
  await s.stop();

  // Restarting without Stripe must not invent refund evidence.
  s = await sandbox(t, path);
  await s.call("operator", `/${id}/refund`, {}, 503);
  await s.stop();
  s = await sandbox(t, path, live());
  // A repeated operator request reuses the same idempotency key.
  const refunded = await s.call("operator", `/${id}/refund`);
  assert.equal(refunded.status, "refunded");
  assert.match(refunded.refundReference, /^trr_/);
  const reversals = stripe.posts.filter(([route]) => route.endsWith("/reversals"));
  assert.equal(reversals.length, 2);
  assert.equal(new Set(reversals.map(([, k]) => k)).size, 1);
  assert.deepEqual(await s.call("operator", `/${id}/refund`), refunded);
  assert.equal((await s.call("agent", `/${other.id}/execute`)).status, "test_completed");

  const { events } = await s.call("agent", `/${id}/events`, null);
  assert.deepEqual(events.map(e => e.toStatus),
    ["proposed", "approved", "pending", "test_completed", "refund_pending", "refunded"]);
  assert.equal(events[3].reference, "tr_1");
  assert.equal(events[5].reference, refunded.refundReference);
  const { DatabaseSync } = await import("node:sqlite");
  const db = new DatabaseSync(path);
  assert.throws(() => db.exec("DELETE FROM events"), /append only/);
  assert.throws(() => db.exec("UPDATE events SET at=0"), /append only/);
  db.close();
});

test("a rejected refund restores the payment and a new attempt gets a new key", { skip }, async t => {
  const stripe = fakeStripe();
  const s = await sandbox(t, ":memory:", createProviders({ stripe: stripeTestTransport(key, stripe.request) }));
  t.after(s.stop);
  s.provision(5000);
  const { id } = await s.call("agent", "", payment);
  await s.call("operator", `/${id}/approve`);
  await s.call("agent", `/${id}/execute`);
  stripe.fault = { status: 400, type: "invalid_request_error" };
  assert.equal((await s.call("operator", `/${id}/refund`)).status, "test_completed");
  assert.equal((await s.call("operator", `/${id}/refund`)).status, "refunded");
  assert.match(stripe.posts.at(-1)[1], /_refund_2$/);
});

test("a transfer already reversed in Stripe is recorded as refunded", { skip }, async t => {
  const stripe = fakeStripe();
  const s = await sandbox(t, ":memory:", createProviders({ stripe: stripeTestTransport(key, stripe.request) }));
  t.after(s.stop);
  s.provision(5000);
  const { id } = await s.call("agent", "", payment);
  await s.call("operator", `/${id}/approve`);
  await s.call("agent", `/${id}/execute`);
  Object.assign(stripe.transfers.get("tr_1"), { reversed: true, amount_reversed: 2450 });
  const refunded = await s.call("operator", `/${id}/refund`);
  assert.equal(refunded.status, "refunded");
  assert.equal(refunded.refundReference, "tr_1");
});

test("a database from the first sandbox release upgrades in place", { skip }, async t => {
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(join(tmpdir(), "acm-upgrade-"));
  const path = join(dir, "test.sqlite");
  const db = new DatabaseSync(path);
  db.exec(`CREATE TABLE payments (id TEXT PRIMARY KEY, account TEXT, requestKey TEXT, body TEXT,
    currency TEXT, amount INTEGER, fee INTEGER, status TEXT, expiresAt INTEGER,
    reference TEXT, approvedAt INTEGER, completedAt INTEGER, UNIQUE(account, requestKey))`);
  db.prepare("INSERT INTO payments VALUES('abc','demo-account','old',?,'GBP',2450,0,'simulated',1,'sim_old',1,1)")
    .run(JSON.stringify({ ...payment, idempotencyKey: "old" }));
  db.close();
  const s = await sandbox(t, path);
  t.after(async () => { await s.stop(); rmSync(dir, { recursive: true, force: true }); });
  s.provision(5000);
  assert.equal((await s.call("agent", "/abc", null)).status, "simulated");
  assert.equal((await s.call("operator", "/abc/refund")).refundReference, "sim_old_refund");
});

test("the acceptance check covers recovery, rejection and refunds without exposing its key", { skip }, async () => {
  const { checkStripe } = await import("../sandbox/stripe-check.mjs");
  const stripe = fakeStripe();
  const report = await checkStripe({ key, destination, request: stripe.request });
  assert.equal(stripe.transfers.size, 2);
  assert.equal(report.liveSpend, 0);
  assert.equal(report.history.at(-1), "refunded");
  assert.doesNotMatch(JSON.stringify(report), /sk_test/);
});
