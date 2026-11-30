import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { spawnSync } from "node:child_process";

const npmCli = process.env.npm_execpath;
if (!npmCli) throw new Error("npm_execpath is required for the package smoke test");

const temporaryDirectory = await mkdtemp(join(tmpdir(), "acm-sdk-package-"));
try {
  const packed = runNpm(["pack", "--json", "--pack-destination", temporaryDirectory]);
  const parsedPackageInfo = JSON.parse(packed);
  const packageInfo = Array.isArray(parsedPackageInfo)
    ? parsedPackageInfo.find((entry) => entry.filename)
    : parsedPackageInfo;
  if (!packageInfo) throw new Error(`npm pack returned no package: ${packed}`);
  const tarball = isAbsolute(packageInfo.filename)
    ? packageInfo.filename
    : join(temporaryDirectory, packageInfo.filename);

  await writeFile(join(temporaryDirectory, "package.json"), JSON.stringify({
    name: "acm-external-consumer",
    private: true,
    type: "module",
  }));
  const installArguments = npmCli.includes("pnpm")
    ? ["install", "--ignore-scripts", tarball]
    : ["install", "--ignore-scripts", "--no-audit", "--no-fund", tarball];
  runNpm(installArguments, temporaryDirectory);

  const smoke = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import {
      AgentCapabilityClient,
      createDeveloperServiceOffer,
      createOmniPaymentRequest,
      createOmniRecipeGrant,
      createOmniX402Recipe,
      createUserCapabilityOffer,
      listCdpX402MerchantResources,
      LocalCapabilityDirectory,
      requireFreshPaidResult,
      runDesignPartnerCheck,
    } from "@agent-capability-middleware/sdk";
    const client = new AgentCapabilityClient("https://gateway.example.com");
    if (
      typeof client.registerAgent !== "function"
      || typeof client.createGrant !== "function"
      || typeof client.consumeX402Testnet !== "function"
      || typeof client.consumeX402McpTestnet !== "function"
      || typeof client.consumeX402 !== "function"
      || typeof createDeveloperServiceOffer !== "function"
      || typeof createOmniX402Recipe !== "function"
      || typeof createOmniRecipeGrant !== "function"
      || typeof createOmniPaymentRequest !== "function"
      || typeof createUserCapabilityOffer !== "function"
      || typeof LocalCapabilityDirectory !== "function"
      || typeof runDesignPartnerCheck !== "function"
      || typeof listCdpX402MerchantResources !== "function"
      || typeof requireFreshPaidResult !== "function"
    ) {
      throw new Error("Expected x402 public methods are missing");
    }
    process.stdout.write("EXTERNAL_PACKAGE_SMOKE_OK\\n");
  `], { cwd: temporaryDirectory, encoding: "utf8" });
  if (smoke.status !== 0) throw new Error(smoke.stderr || smoke.stdout);
  process.stdout.write(smoke.stdout);

  const cliOutput = runInstalledCli(["doctor", "--local"]);
  const doctorReport = JSON.parse(cliOutput);
  if (
    doctorReport.ok !== true
    || doctorReport.mode !== "local"
    || doctorReport.walletKeyRequired !== false
    || doctorReport.networkRequestCreated !== false
    || doctorReport.spent !== false
  ) {
    throw new Error(`Installed ACM CLI did not preserve the key boundary: ${cliOutput}`);
  }
  process.stdout.write("EXTERNAL_CLI_SMOKE_OK\n");

  const mcpInput = [
    { id: 1, method: "initialize", params: {
      protocolVersion: "2025-11-25", capabilities: {}, clientInfo: { name: "package-smoke", version: "1" },
    } },
    { method: "notifications/initialized" },
    { id: 2, method: "tools/call", params: {
      name: "get_btc_market_risk",
      arguments: { idempotencyKey: "83e04b20-c2b8-4c87-b52e-81883e74d139" },
    } },
  ].map((message) => JSON.stringify({ jsonrpc: "2.0", ...message })).join("\n") + "\n";
  const mcpEnv = { ...process.env };
  delete mcpEnv.ACM_CONFIRM_TESTNET_SPEND;
  delete mcpEnv.ACM_GATEWAY_URL;
  delete mcpEnv.ACM_API_KEY;
  delete mcpEnv.ACM_MCP_GRANT_ID;
  const mcpOutput = runInstalledCli(["mcp"], {
    input: mcpInput,
    env: mcpEnv,
    timeout: 10_000,
  });
  if (!mcpOutput) throw new Error("Packed MCP CLI returned no protocol messages");
  const mcpMessages = mcpOutput.trimEnd().split("\n").map(JSON.parse);
  const mcpResult = JSON.parse(mcpMessages[1]?.result?.content?.[0]?.text ?? "{}");
  if (mcpMessages.length !== 2 || mcpMessages[1].id !== 2 || mcpMessages[1].result?.isError ||
      mcpResult.mode !== "synthetic" || mcpResult.spent !== false ||
      !mcpResult.receiptId?.startsWith("mock_acm_mcp_btc_market_risk_")) {
    throw new Error("Installed ACM MCP did not return a synthetic mock receipt");
  }
  process.stdout.write("EXTERNAL_MCP_CLI_SMOKE_OK\n");

  const recipesOutput = runInstalledCli(["recipes"]);
  const recipeReport = JSON.parse(recipesOutput);
  if (
    recipeReport.canonicalRouteTemplates !== 9 ||
    recipeReport.catalogedRouteTemplates !== 9 ||
    recipeReport.recipes?.length !== 25 ||
    recipeReport.spent !== false
  ) {
    throw new Error(`Installed ACM CLI returned an invalid recipe plan: ${recipesOutput}`);
  }
  process.stdout.write("EXTERNAL_RECIPES_CLI_SMOKE_OK\n");

  const exchangeOutput = runInstalledCli(["demo", "exchange"]);
  if (!exchangeOutput.includes("ACM_EXCHANGE_DEMO_OK")) {
    throw new Error(`Installed ACM CLI could not run the exchange demo: ${exchangeOutput}`);
  }
  process.stdout.write("EXTERNAL_EXCHANGE_CLI_SMOKE_OK\n");
} finally {
  await rm(temporaryDirectory, { recursive: true, force: true });
}

function runNpm(arguments_, cwd = process.cwd(), options = {}) {
  const result = spawnSync(process.execPath, [npmCli, ...arguments_], { cwd, encoding: "utf8", ...options });
  if (result.status !== 0) throw result.error ?? new Error(result.stderr || result.stdout);
  return result.stdout;
}

function runInstalledCli(arguments_, options) {
  const execArguments = npmCli.includes("pnpm")
    ? ["exec", "acm", ...arguments_]
    : ["exec", "--", "acm", ...arguments_];
  return runNpm(execArguments, temporaryDirectory, options);
}
