import { randomBytes } from "node:crypto";
import { mkdirSync, existsSync, writeFileSync, renameSync } from "node:fs";
import { resolve, join } from "node:path";
import { createProviders } from "./providers.mjs";
import { openSandbox } from "./service.mjs";
import { stripeTestTransport } from "./stripe.mjs";

process.umask(0o077);
const dir = resolve(process.env.ACM_SANDBOX_DIR || ".acm-sandbox");
mkdirSync(dir, { recursive: true, mode: 0o700 });
const stripeKey = process.env.ACM_STRIPE_TEST_KEY;
const stripe = stripeKey ? stripeTestTransport(stripeKey) : undefined;
const app = openSandbox(join(dir,"payments.sqlite"), createProviders({ stripe }));
const [command = "serve", account = "demo-account"] = process.argv.slice(2);
if (!["serve","provision"].includes(command) || !/^[a-z0-9-]{1,64}$/.test(account))
  throw new Error("Expected serve or provision and an account slug");
const target = join(dir, account);
if (command === "provision" || !existsSync(target)) {
  const pending = target + ".pending";
  if (existsSync(target)) throw new Error("Account already provisioned");
  mkdirSync(pending, { mode: 0o700 });
  const agent = randomBytes(32).toString("hex");
  const operator = randomBytes(32).toString("hex");
  writeFileSync(join(pending,"agent.env"), "ACM_AGENT_TOKEN=" + agent + "\n", { mode: 0o600 });
  writeFileSync(join(pending,"operator.env"), "ACM_OPERATOR_TOKEN=" + operator + "\n", { mode: 0o600 });
  app.provision(account,agent,operator,Number(process.env.ACM_GBP_LIMIT ?? 500000),
    Number(process.env.ACM_USDC_LIMIT ?? 100000000),Number(process.env.ACM_FEE_BPS ?? 0));
  renameSync(pending,target);
  console.log("Sandbox credentials created in", target);
}
if (command === "serve") {
  const port = Number(process.env.ACM_SANDBOX_PORT || 8787);
  app.server.listen(port,"127.0.0.1",() => console.log((stripe ? "Stripe test mode" : "Simulation only") + " at http://127.0.0.1:" + app.server.address().port));
} else {
  app.close();
}
