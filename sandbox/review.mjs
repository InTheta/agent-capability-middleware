import { createInterface } from "node:readline/promises";
const [id, action = "approve"] = process.argv.slice(2);
const { ACM_OPERATOR_TOKEN, ACM_SANDBOX_PORT = "8787" } = process.env;
if (!ACM_OPERATOR_TOKEN || process.env.ACM_AGENT_TOKEN || !/^[a-f0-9-]{36}$/.test(id) ||
    !/^\d{1,5}$/.test(ACM_SANDBOX_PORT) || !["approve","revoke","refund"].includes(action))
  throw new Error("Provide the operator token only and a payment ID followed by approve, revoke or refund");
const url = "http://127.0.0.1:" + ACM_SANDBOX_PORT + "/payments/" + id;
async function request(suffix, method) {
  const response = await fetch(url + suffix, { method, redirect: "error",
    headers: { authorization: "Bearer " + ACM_OPERATOR_TOKEN } });
  const data = await response.json();
  if (!response.ok) throw new Error(data.error);
  console.log(JSON.stringify(data,null,2));
}
await request("", "GET");
const terminal = createInterface({input:process.stdin,output:process.stdout});
try {
  if (await terminal.question("Type " + action + " to confirm this sandbox action: ") === action)
    await request("/" + action,"POST");
} finally {
  terminal.close();
}
