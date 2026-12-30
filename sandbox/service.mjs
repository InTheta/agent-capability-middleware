import { createServer } from "node:http";
import { createHash, randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { authorizePayment } from "../dist/index.js";
import * as simulator from "./providers.mjs";

const digest = token => createHash("sha256").update(token).digest("hex");
const rails = new Map([["stripe-test", "GBP"], ["bank-sandbox", "GBP"], ["base-sepolia", "USDC"]]);
const fail = (status, error) => { throw Object.assign(new Error(error), { status }); };

export function openSandbox(path, provider = simulator) {
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS accounts (
      id TEXT PRIMARY KEY, agent TEXT UNIQUE, operator TEXT UNIQUE,
      gbp INTEGER NOT NULL, usdc INTEGER NOT NULL, bps INTEGER NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS separate_roles BEFORE INSERT ON accounts
    WHEN EXISTS(SELECT 1 FROM accounts WHERE agent=NEW.operator OR operator=NEW.agent)
    BEGIN SELECT RAISE(ABORT,'Credential already used'); END;
    CREATE TABLE IF NOT EXISTS payments (
      id TEXT PRIMARY KEY, account TEXT, requestKey TEXT, body TEXT,
      currency TEXT, amount INTEGER, fee INTEGER, status TEXT, expiresAt INTEGER,
      reference TEXT, approvedAt INTEGER, completedAt INTEGER,
      UNIQUE(account, requestKey)
    );
  `);
  function provision(id, agent, operator, gbp = 500000, usdc = 100000000, bps = 0) {
    if (!/^[a-z0-9-]{1,64}$/.test(id) || agent === operator ||
        ![agent, operator].every(t => typeof t === "string" && t.length >= 32) ||
        ![gbp, usdc, bps].every(n => Number.isSafeInteger(n) && n >= 0) || bps > 10000)
      throw new Error("Invalid account settings");
    db.prepare("INSERT INTO accounts VALUES(?,?,?,?,?,?)").run(id,digest(agent),digest(operator),gbp,usdc,bps);
  }
  function read(account, id) {
    const row = db.prepare("SELECT * FROM payments WHERE account=? AND id=?").get(account.id,id);
    if (!row) fail(404,"unknown_payment");
    const {status,expiresAt,reference,approvedAt,completedAt} = row;
    return { id, payment: JSON.parse(row.body), status, expiresAt, approvedAt, completedAt,
      feeMinor: row.fee, totalMinor: row.amount + row.fee, reference, actualSpend: 0 };
  }
  function propose(account, p) {
    if (p?.accountId !== account.id || p.agentId !== "demo-agent") fail(403,"wrong_identity");
    if (!rails.has(p.provider) || rails.get(p.provider) !== p.currency) fail(400,"unsupported_rail");
    // Validate the exact SDK schema without granting or consuming authority.
    const fields = ["accountId","agentId","provider","recipient","currency","amountMinor","purpose","idempotencyKey"];
    if (Object.keys(p).length !== fields.length || !fields.every(k => k === "amountMinor"
      ? Number.isSafeInteger(p[k]) && p[k] > 0
      : typeof p[k] === "string" && p[k].trim() === p[k] && p[k].length > 0 &&
        p[k].length <= 256 && !/\p{Cc}/u.test(p[k]))) fail(400,"invalid_intent");
    if (p.currency === "USDC" && !/^0x(?!0{40}$)[0-9a-fA-F]{40}$/.test(p.recipient)) fail(400,"invalid_destination");
    const body = JSON.stringify(p, fields);
    const fee = Number((BigInt(p.amountMinor) * BigInt(account.bps) + 9999n) / 10000n);
    if (!Number.isSafeInteger(p.amountMinor + fee)) fail(400,"invalid_total");
    db.prepare(`INSERT INTO payments(id,account,requestKey,body,currency,amount,fee,status,expiresAt)
      VALUES(?,?,?,?,?,?,?,'proposed',?) ON CONFLICT(account,requestKey) DO NOTHING`)
      .run(randomUUID(),account.id,p.idempotencyKey,body,p.currency,p.amountMinor,fee,Date.now()+600000);
    const row = db.prepare("SELECT id,body FROM payments WHERE account=? AND requestKey=?").get(account.id,p.idempotencyKey);
    if (row.body !== body) fail(409,"changed_terms");
    return read(account,row.id);
  }
  async function act(account, id, action) {
    const record = read(account,id);
    const { payment, status, expiresAt } = record;
    let authorized;
    if (action === "approve") {
      const result = db.prepare("UPDATE payments SET status='approved', approvedAt=? WHERE id=? AND status='proposed' AND expiresAt>?")
        .run(Date.now(),id,Date.now());
      if (!result.changes) fail(409,"approval_unavailable");
    } else if (action === "revoke") {
      if (!db.prepare("UPDATE payments SET status='revoked' WHERE id=? AND status IN ('proposed','approved')").run(id).changes)
        fail(409,"cannot_revoke");
    } else {
      if (["simulated","failed"].includes(status)) return record;
      if (action === "execute") {
        if (status === "pending") return record;
        const limit = payment.currency === "GBP" ? account.gbp : account.usdc;
        const decision = await authorizePayment(payment, {
          approvalId:id, approvedBy:account.id, status, expiresAt, payment,
        }, async () => {
          // One SQLite write checks the active approval and reserves its full cost.
          return db.prepare(`UPDATE payments SET status='pending'
            WHERE id=? AND status='approved' AND expiresAt>? AND amount+fee <= ? -
            (SELECT COALESCE(SUM(amount+fee),0) FROM payments
             WHERE account=? AND currency=? AND status IN ('pending','simulated'))`)
            .run(id,Date.now(),limit,account.id,payment.currency).changes === 1;
        });
        if (!decision.allowed) fail(409,decision.reason === "already_used" ? "budget_or_state_conflict" : decision.reason);
        authorized = decision.payment;
      } else if (status !== "pending") fail(409,"nothing_to_reconcile");
      let result;
      try {
        result = await (action === "execute" ? provider.dispatch(authorized) : provider.reconcile(payment));
      } catch {
        return read(account,id);
      }
      if (["simulated","failed"].includes(result?.status) && typeof result.reference === "string" && result.reference)
        db.prepare("UPDATE payments SET status=?,reference=?,completedAt=? WHERE id=? AND status='pending'")
          .run(result.status,result.reference,Date.now(),id);
    }
    return read(account,id);
  }
  const server = createServer(async (req,res) => {
    function reply(code,data) {
      res.writeHead(code,{"content-type":"application/json","cache-control":"no-store"});
      res.end(JSON.stringify(data));
    }
    try {
      const token = /^Bearer (\S+)$/.exec(req.headers.authorization ?? "")?.[1];
      if (!token) fail(401,"unauthorized");
      const hash = digest(token);
      const account = db.prepare("SELECT * FROM accounts WHERE agent=? OR operator=?").get(hash,hash);
      if (!account) fail(401,"unauthorized");
      const match = /^\/payments(?:\/([a-f0-9-]+)(?:\/(approve|execute|reconcile|revoke))?)?$/.exec(req.url);
      if (!match) fail(404,"unknown_route");
      const [,id,action] = match;
      if (req.method === "GET" && id && !action) return reply(200,read(account,id));
      if (req.method !== "POST" || (id && !action)) fail(405,"invalid_method");
      if ((account.operator === hash) !== ["approve","revoke"].includes(action)) fail(403,"wrong_role");
      let raw = "";
      req.setEncoding("utf8");
      for await (const chunk of req) {
        raw += chunk;
        if (raw.length > 8192) fail(413,"request_too_large");
      }
      let body;
      try { body = JSON.parse(raw || "{}"); } catch { fail(400,"invalid_json"); }
      if (id && JSON.stringify(body) !== "{}") fail(400,"unexpected_fields");
      reply(200,id ? await act(account,id,action) : propose(account,body));
    } catch (err) {
      reply(err.status || 500,{error:err.status ? err.message : "service_error"});
    }
  });
  return { server, provision, close: () => db.close() };
}
