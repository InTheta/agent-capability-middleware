import { createInterface } from "node:readline";

const { ACM_AGENT_TOKEN, ACM_OPERATOR_TOKEN, ACM_SANDBOX_PORT = "8787" } = process.env;
const token = ACM_AGENT_TOKEN || ACM_OPERATOR_TOKEN;
const port = Number(ACM_SANDBOX_PORT);
if (!token || (ACM_AGENT_TOKEN && ACM_OPERATOR_TOKEN) || !/^\S+$/.test(token) ||
    !Number.isInteger(port) || port < 1 || port > 65535) {
  console.error("Provide exactly one sandbox role token and a valid loopback port.");
  process.exit(1);
}

const text = { type: "string", minLength: 1 };
const payment = {
  accountId: text, agentId: text, provider: text, recipient: text, currency: text,
  amountMinor: { type: "integer", minimum: 1, maximum: Number.MAX_SAFE_INTEGER },
  purpose: text, idempotencyKey: text,
};
const identifier = { id: { type: "string", pattern: "^[a-zA-Z0-9_-]{1,128}$" } };
const tools = new Map();
function register(name, description, action, properties = identifier) {
  const inputSchema = { type: "object", properties, required: Object.keys(properties), additionalProperties: false };
  tools.set(name, { action, definition: { name, description, inputSchema } });
}
register("get_payment", "Inspect the exact sandbox payment terms and status.", "get");
if (ACM_OPERATOR_TOKEN) {
  register("approve_payment", "Approve only after a human reviews and confirms the exact sandbox terms.", "approve");
  register("revoke_payment", "Revoke a sandbox payment before execution.", "revoke");
  register("refund_payment", "Refund one completed sandbox payment in full after a human confirms it.", "refund");
} else {
  register("propose_payment", "Request human review of a sandbox payment. Use a stable idempotency key.", "propose", payment);
  register("execute_payment", "Run one approved sandbox payment. Reconcile an uncertain result before retrying.", "execute");
  register("reconcile_payment", "Check the outcome of a previously submitted sandbox payment or refund.", "reconcile");
}

function object(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function validArgs(args, properties) {
  if (!object(args) || Object.keys(args).length !== Object.keys(properties).length) return false;
  return Object.keys(properties).every(key => {
    const value = args[key];
    if (key === "id") return typeof value === "string" && new RegExp(identifier.id.pattern).test(value);
    if (key === "amountMinor") return Number.isSafeInteger(value) && value > 0;
    return typeof value === "string" && value.length && value === value.trim() && !/\p{Cc}/u.test(value);
  });
}

function result(data, isError = false) {
  return { content: [{ type: "text", text: JSON.stringify(data) }], isError };
}

async function callTool(params) {
  const tool = tools.get(params?.name);
  if (!tool) return result({ code: "unknown_tool" }, true);
  const args = params.arguments;
  if (!validArgs(args, tool.definition.inputSchema.properties)) return result({ code: "invalid_arguments" }, true);

  const { action } = tool;
  const path = action === "propose" ? "" : "/" + args.id + (action === "get" ? "" : "/" + action);
  try {
    const response = await fetch("http://127.0.0.1:" + port + "/payments" + path, {
      method: action === "get" ? "GET" : "POST",
      headers: { authorization: "Bearer " + token, "content-type": "application/json" },
      body: action === "get" ? undefined : JSON.stringify(action === "propose" ? args : {}),
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok && response.status < 500) {
      return result({ code: "request_rejected", status: response.status }, true);
    }
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!object(data) || !validArgs({ id: data.id }, identifier) || typeof data.status !== "string" ||
        (action !== "propose" && data.id !== args.id) || !validArgs(data.payment, payment)) throw new Error();
    const safe = { id: data.id, status: data.status, payment: data.payment };
    for (const field of ["reference", "refundReference"]) {
      if (data[field] === null || typeof data[field] === "string") safe[field] = data[field];
    }
    for (const field of ["expiresAt", "approvedAt", "completedAt", "refundedAt", "feeMinor", "totalMinor", "actualSpend"]) {
      if (data[field] === null || Number.isSafeInteger(data[field])) safe[field] = data[field];
    }
    if (JSON.stringify(safe).includes(token)) throw new Error();
    return result(safe);
  } catch {
    // A failed response can follow a committed request. Never replay automatically.
    return result({ code: "outcome_unknown", message: "Check status and reconcile before retrying." }, true);
  }
}

const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
let phase = "new";
function send(id, payload) {
  process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id, ...payload }) + "\n");
}
function error(id, code, message) {
  send(id, { error: { code, message } });
}

async function handle(line) {
  let request;
  try {
    request = JSON.parse(line);
  } catch {
    return error(null, -32700, "Parse error");
  }
  if (!object(request) || request.jsonrpc !== "2.0" || typeof request.method !== "string" ||
      ("id" in request && typeof request.id !== "string" && !Number.isSafeInteger(request.id))) {
    return error(null, -32600, "Invalid request");
  }
  const { id, method, params } = request;
  if (id === undefined) {
    if (method === "notifications/initialized" && phase === "initializing") phase = "ready";
    return;
  }
  if (params !== undefined && !object(params)) return error(id, -32602, "Invalid params");
  if (method === "ping") return send(id, { result: {} });
  if (method === "initialize" && phase === "new") {
    if (typeof params?.protocolVersion !== "string" || !object(params.capabilities) || !object(params.clientInfo)) {
      return error(id, -32602, "Invalid initialization params");
    }
    phase = "initializing";
    return send(id, { result: {
      protocolVersion: versions.includes(params.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: "acm-sandbox", version: "1.0.0" },
    } });
  }
  if (phase !== "ready") return error(id, -32002, "Server initialization required");
  if (method === "tools/list") return send(id, { result: { tools: Array.from(tools.values(), t => t.definition) } });
  if (method === "tools/call") return send(id, { result: await callTool(params) });
  error(id, -32601, "Method not found");
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Infinity })) {
  if (line.length > 65536) error(null, -32600, "Message too large");
  else await handle(line);
}
