import { AgentCapabilityClient, requireFreshPaidResult } from "./index.js";
import { createOmniPaymentRequest, createOmniX402Recipe } from "./omni.js";
import { CANONICAL_OMNI_MARKET_RISK_RESOURCE } from "./partner-check.js";
const protocolVersions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const maxLineLength = 64 * 1024;
const toolName = "get_btc_market_risk";
const idempotencyPattern = "^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$";
const recipe = {
    ...createOmniX402Recipe({ kind: "market_risk", symbol: "BTC" }),
    // Share the exact onboarding resource, including its canonical query string.
    resourceUrl: CANONICAL_OMNI_MARKET_RISK_RESOURCE,
    method: "GET",
};
function object(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value);
}
function toolResult(data, isError = false) {
    return { content: [{ type: "text", text: JSON.stringify(data) }], isError };
}
function toolError(code, message, retry = "none") {
    return toolResult({ code, message, retry }, true);
}
function configure(env) {
    if (env.ACM_CONFIRM_TESTNET_SPEND !== "yes")
        return { mode: "synthetic" };
    const grantId = env.ACM_MCP_GRANT_ID?.trim();
    const apiKey = env.ACM_API_KEY?.trim();
    const url = env.ACM_GATEWAY_URL ? new URL(env.ACM_GATEWAY_URL) : undefined;
    const loopback = url?.hostname === "127.0.0.1" || url?.hostname === "[::1]";
    const secure = url?.protocol === "https:" || (url?.protocol === "http:" && loopback);
    if (!grantId || !apiKey || !url || !secure || url.username || url.password ||
        url.search || url.hash || url.pathname !== "/") {
        throw new Error("Invalid protected gateway configuration");
    }
    const client = new AgentCapabilityClient(url.origin, {
        apiKey,
        fetch: (input, init) => fetch(input, {
            ...init,
            redirect: "error",
            signal: AbortSignal.timeout(30_000),
        }),
    });
    return { mode: "testnet", client, grantId };
}
async function callTool(params, config) {
    if (params.name !== toolName)
        return toolError("unknown_tool", "Unknown ACM tool.");
    const args = params.arguments;
    if (!object(args) || Object.keys(args).length !== 1 ||
        typeof args.idempotencyKey !== "string" || args.idempotencyKey.length !== 36 ||
        !new RegExp(idempotencyPattern).test(args.idempotencyKey)) {
        return toolError("invalid_arguments", "Supply only idempotencyKey as a lowercase UUID v4.");
    }
    if (config.mode === "synthetic") {
        return toolResult({
            mode: config.mode,
            decision: "simulated",
            spent: false,
            receiptId: "mock_acm_mcp_btc_market_risk_" + args.idempotencyKey,
            resourceBody: {
                schema: recipe.schema,
                symbol: "BTC",
                freshness: { status: "synthetic" },
                summary: "Synthetic market risk example. No market data was fetched.",
            },
            binding: {
                resourceUrl: recipe.resourceUrl,
                method: recipe.method,
                category: recipe.category,
                purpose: recipe.purpose,
                expectedPayment: recipe.expectedPayment,
            },
        });
    }
    try {
        const result = await config.client.consumeX402Testnet(createOmniPaymentRequest(config.grantId, recipe, args.idempotencyKey));
        switch (result.decision) {
            case "paid": {
                const { receiptId, auditEventId } = result;
                if (typeof receiptId !== "string" || !receiptId.trim() ||
                    typeof auditEventId !== "string" || !auditEventId.trim())
                    break;
                const resourceBody = requireFreshPaidResult(result, { expectedSchema: recipe.schema });
                return toolResult({ mode: config.mode, decision: "paid", receiptId, auditEventId, resourceBody });
            }
            case "deny":
                if (result.receiptId === undefined)
                    return toolError("policy_denied", "The protected gateway denied the request.");
                break;
            case "requires_approval":
            case "needs_user_approval":
                if (result.receiptId === undefined)
                    return toolError("approval_required", "The protected gateway requires operator approval.");
                break;
        }
    }
    catch {
        // The response can be lost after settlement. Gateway errors may include private details.
    }
    return toolError("settlement_unknown", "Check settlement with the gateway operator before retrying with the original idempotency key.", "same_key_after_reconciliation");
}
export async function runStdioMcp(input, write, env) {
    const config = configure(env);
    let phase = "new";
    const send = (payload) => write(JSON.stringify({ jsonrpc: "2.0", ...payload }) + "\n");
    const error = (id, code, message) => send({ id, error: { code, message } });
    async function handle(line) {
        let request;
        try {
            request = JSON.parse(line);
        }
        catch {
            return error(null, -32700, "Parse error");
        }
        if (!object(request) || request.jsonrpc !== "2.0" || typeof request.method !== "string" ||
            ("id" in request && typeof request.id !== "string" && !Number.isSafeInteger(request.id))) {
            return error(null, -32600, "Invalid request");
        }
        const { id, method } = request;
        const params = object(request.params) ? request.params : undefined;
        if (id === undefined) {
            if (method === "notifications/initialized" && phase === "initializing" &&
                (request.params === undefined || params))
                phase = "ready";
            return;
        }
        if (request.params !== undefined && !params)
            return error(id, -32602, "Invalid params");
        const respond = (result) => send({ id, result });
        if (method === "ping")
            return respond({});
        if (method === "initialize" && phase === "new") {
            if (typeof params?.protocolVersion !== "string" || !object(params.capabilities) ||
                !object(params.clientInfo) || typeof params.clientInfo.name !== "string" ||
                typeof params.clientInfo.version !== "string") {
                return error(id, -32602, "Invalid initialization params");
            }
            phase = "initializing";
            return respond({
                protocolVersion: protocolVersions.includes(params.protocolVersion) ? params.protocolVersion : protocolVersions[0],
                capabilities: { tools: {} },
                serverInfo: { name: "acm-stdio", version: "0.1.0-preview.25" },
            });
        }
        if (phase !== "ready")
            return error(id, -32002, "Server initialization required");
        if (method === "tools/list") {
            if (params?.cursor !== undefined)
                return error(id, -32602, "Invalid cursor");
            return respond({
                tools: [{
                        name: toolName,
                        description: config.mode === "synthetic"
                            ? "Return a synthetic BTC market risk example with a mock receipt and the bound Base Sepolia request."
                            : "Request BTC market risk through the protected Base Sepolia payer for 0.010 USDC.",
                        inputSchema: {
                            type: "object",
                            additionalProperties: false,
                            required: ["idempotencyKey"],
                            properties: {
                                idempotencyKey: {
                                    type: "string",
                                    pattern: idempotencyPattern,
                                    description: "Lowercase UUID v4. Reuse for retries of the same operation.",
                                },
                            },
                        },
                        annotations: { readOnlyHint: config.mode === "synthetic", openWorldHint: config.mode === "testnet" },
                    }],
            });
        }
        if (method === "tools/call") {
            if (typeof params?.name !== "string" || !Object.keys(params).every((key) => key === "name" || key === "arguments" || key === "_meta")) {
                return error(id, -32602, "Invalid tool call params");
            }
            return respond(await callTool(params, config));
        }
        return error(id, -32601, "Method not found");
    }
    const decoder = new TextDecoder();
    let pending = "";
    let oversized = false;
    for await (const chunk of input) {
        const lines = decoder.decode(chunk, { stream: true }).split("\n");
        for (const [index, line] of lines.entries()) {
            if (!oversized) {
                oversized = pending.length + line.length > maxLineLength;
                if (!oversized)
                    pending += line;
            }
            if (index === lines.length - 1)
                break;
            if (oversized)
                error(null, -32600, "Message too large");
            else
                await handle(pending);
            pending = "";
            oversized = false;
        }
    }
}
