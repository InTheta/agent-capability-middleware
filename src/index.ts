export interface CreateGrantRequest {
  userId?: string;
  agentId?: string;
  scopes?: string[];
  deniedScopes?: string[];
  spendPolicy?: { currency: string; perRequestMax: number; dailyMax: number; approvalRequiredAbove: number };
  resourcePolicy?: { allowedCategories?: string[]; allowedDomains?: string[]; deniedCategories?: string[]; deniedDomains?: string[] };
  settlementPolicy?: {
    allowedNetworks?: string[];
    allowedAssets?: Array<{ network: string; asset: string; symbol: string; decimals: number }>;
    allowedPayees?: string[];
    requireApprovalForMainnet?: boolean;
  };
  expiresInSeconds?: number;
}

export interface RegisterAgentRequest {
  id?: string;
  developerId?: string;
  name: string;
  publicKey?: string;
  redirectUris?: string[];
  allowedOrigins?: string[];
  reputationScore?: number;
  metadata?: Record<string, unknown>;
}

export interface AgentIdentity {
  id: string;
  developerId?: string;
  name: string;
  publicKey?: string;
  redirectUris: string[];
  allowedOrigins: string[];
  reputationScore?: number;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface Grant {
  id: string;
  userId: string;
  agentId: string;
  scopes: string[];
  deniedScopes: string[];
  expiresAt: string;
  revokedAt?: string;
}

export interface MemoryCandidate {
  id: string;
  attribute: string;
  proposedValue: unknown;
  confidence: number;
  explanation: string;
  status: "pending_review" | "confirmed" | "rejected";
}

export interface MemoryAttribute {
  id: string;
  attribute: string;
  value: unknown;
  provenance: "user_confirmed" | "self_declared" | "provider_verified_mock";
  version: number;
}

export interface MemorySnapshot {
  userId: string;
  encryptedAtRest: boolean;
  storageMode: "memory" | "encrypted_file";
  candidates: MemoryCandidate[];
  attributes: MemoryAttribute[];
}

export interface OnboardingProfileRequest {
  userId: string;
  preferences?: {
    dietaryRequirements?: string[];
    likedCuisines?: string[];
    budgetBand?: string;
    accessibilityRequirements?: string[];
  };
  address?: { line1?: string; locality: string; region?: string; postalCode?: string; countryCode: string };
  identity?: { displayName?: string; email?: string; ageOver18SelfDeclared?: boolean };
  paymentPreferences?: { preferredNetwork?: "base-sepolia" | "arbitrum-sepolia"; automaticPaymentLimitUsdc?: number };
}

export interface CoarseLocationRequest {
  userId: string;
  precision: "coarse";
  latitude: number;
  longitude: number;
  city?: string;
  countryCode?: string;
  observedAt: string;
}

export interface AgentMemorySuggestionRequest {
  grantId: string;
  attribute: string;
  proposedValue: string | number | boolean | string[];
  purpose: string;
  explanation: string;
}

export interface DemoWalletStatus {
  configured: boolean;
  address?: string;
  custody: "server_testnet_key" | "not_configured";
  networks: Array<{
    id: "eip155:84532" | "eip155:421614";
    name: string;
    asset: "USDC";
    faucetUrl: string;
    explorerUrl: string;
    settlement: "public_facilitator" | "facilitator_required";
  }>;
}

export interface DemoWalletBalanceReport {
  configured: boolean;
  payerAddress?: string;
  checkedAt: string;
  networks: Array<{
    network: "eip155:84532" | "eip155:421614";
    chain: string;
    nativeBalance: string;
    usdcBalance: string;
    usdcContract: string;
    readyForExactX402: boolean;
    hasNativeGas: boolean;
  }>;
}

export interface MainnetWalletStatus {
  configured: boolean;
  enabled: boolean;
  address?: string;
  custody: "server_mainnet_key_file" | "server_mainnet_key_env" | "not_configured";
  network: "eip155:8453";
  chain: "Base";
  asset: "USDC";
  assetContract: string;
  fundingRequired: boolean;
  humanGates: string[];
}

export interface MainnetWalletBalanceReport {
  configured: boolean;
  payerAddress?: string;
  checkedAt: string;
  network: "eip155:8453";
  chain: "Base";
  nativeBalance: string;
  usdcBalance: string;
  usdcContract: string;
  funded: boolean;
}

export interface TestnetFundingInstructions {
  configured: boolean;
  payerAddress?: string;
  fundRole: "x402_buyer_payer";
  primaryNetwork: {
    network: "eip155:84532";
    chainId: 84532;
    name: "Base Sepolia";
    asset: "USDC";
    assetContract: string;
    recommendedMinimumUsdc: "0.01";
    recommendedDemoUsdc: "1";
    recommendedGasEth: "0.001";
    usdcFaucetUrl: string;
    gasFaucetUrl: string;
    facilitatorUrl: string;
  };
  sellerAddress?: string;
  sellerConfigured: boolean;
  sellerIsPayer: boolean;
  warnings: string[];
}

export interface VectorMemoryStatus {
  configured: boolean;
  collection: string;
  privacyMode: "opaque_attribute_references";
  indexedClassifications: readonly ["low", "moderate"];
  excludedNamespaces: string[];
}

export interface VectorMemoryIndexResult {
  indexed: number;
  skipped: number;
  model: string | null;
  dimensions: number | null;
  status: VectorMemoryStatus;
}

export interface SemanticMemorySearchResult {
  decision: "allow";
  results: Array<{
    attribute: string;
    value: unknown;
    classification: "low" | "moderate" | "sensitive";
    provenance: "user_confirmed" | "self_declared" | "provider_verified_mock";
    score: number;
    updatedAt: string;
  }>;
  auditEventId?: string;
}

export interface BazaarResource {
  id?: string;
  serviceName?: string;
  resource: string;
  description?: string;
  type: string;
  x402Version: number;
  accepts: Array<{ scheme: string; network: string; amount: string; asset: string; payTo: string; maxTimeoutSeconds?: number }>;
  lastUpdated?: string;
  method?: string;
  quality?: { l30DaysTotalCalls?: number; l30DaysUniquePayers?: number; lastCalledAt?: string };
}

export interface CdpBazaarMerchantResponse {
  x402Version: number;
  payTo: string;
  resources: BazaarResource[];
  pagination: { limit: number; offset: number; total: number };
}

export interface CdpBazaarSearchResponse {
  x402Version: number;
  resources: BazaarResource[];
  partialResults: boolean;
  searchMethod?: string;
}

export interface CdpBazaarSearchRequest {
  query?: string;
  network?: string;
  asset?: string;
  scheme?: string;
  payTo?: string;
  maxUsdPrice?: string;
  extensions?: string[];
  limit?: number;
}

export const CDP_X402_BAZAAR_ORIGIN = "https://api.cdp.coinbase.com/platform/v2/x402/discovery";

function requireBazaarLimit(value: number, maximum: number): number {
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`Bazaar limit must be an integer from 1 to ${maximum}`);
  }
  return value;
}

async function publicJson<T>(url: URL, fetchImplementation: typeof fetch): Promise<T> {
  const response = await fetchImplementation(url, { headers: { accept: "application/json" } });
  const body = (await response.json()) as T;
  if (!response.ok) throw new AgentCapabilityApiError(response.status, body);
  return body;
}

export function searchCdpX402Bazaar(
  request: CdpBazaarSearchRequest = {},
  fetchImplementation: typeof fetch = globalThis.fetch,
): Promise<CdpBazaarSearchResponse> {
  const url = new URL(`${CDP_X402_BAZAAR_ORIGIN}/search`);
  const scalar: Array<[keyof CdpBazaarSearchRequest, string]> = [
    ["query", "query"],
    ["network", "network"],
    ["asset", "asset"],
    ["scheme", "scheme"],
    ["payTo", "payTo"],
    ["maxUsdPrice", "maxUsdPrice"],
  ];
  for (const [key, parameter] of scalar) {
    const value = request[key];
    if (typeof value === "string" && value) url.searchParams.set(parameter, value);
  }
  for (const extension of request.extensions ?? []) url.searchParams.append("extensions", extension);
  if (request.limit !== undefined) url.searchParams.set("limit", String(requireBazaarLimit(request.limit, 20)));
  return publicJson(url, fetchImplementation);
}

export function listCdpX402MerchantResources(
  payTo: string,
  options: { limit?: number; offset?: number } = {},
  fetchImplementation: typeof fetch = globalThis.fetch,
): Promise<CdpBazaarMerchantResponse> {
  if (!/^0x[0-9a-fA-F]{40}$/.test(payTo)) throw new TypeError("payTo must be an EVM address");
  const url = new URL(`${CDP_X402_BAZAAR_ORIGIN}/merchant`);
  url.searchParams.set("payTo", payTo);
  if (options.limit !== undefined) url.searchParams.set("limit", String(requireBazaarLimit(options.limit, 100)));
  if (options.offset !== undefined) {
    if (!Number.isInteger(options.offset) || options.offset < 0) {
      throw new RangeError("Bazaar offset must be a non-negative integer");
    }
    url.searchParams.set("offset", String(options.offset));
  }
  return publicJson(url, fetchImplementation);
}

export interface PublicX402Challenge {
  id: string;
  name: string;
  resource: string;
  status: number;
  x402Version: number;
  description?: string;
  accepts: Array<{ scheme: string; network: string; amount: string; asset: string; payTo: string; displayAmount: string }>;
  paymentRequired: true;
  liveCheckedAt: string;
}

export interface PolicyCheckRequest {
  grantId: string;
  scope: string;
  purpose: string;
  resource?: string;
  category?: string;
  amount?: number;
  currency?: string;
  idempotencyKey?: string;
}

export interface SpendRequest {
  grantId: string;
  amount: number;
  currency: string;
  merchant?: string;
  category: string;
  purpose: string;
  idempotencyKey: string;
}

export interface PayQuotedX402TestnetRequest {
  grantId: string;
  resourceUrl: string;
  category: string;
  purpose: string;
  idempotencyKey: string;
  currency?: string;
  expectedPayment?: { amount: number; network: string; asset: string; payTo: string };
  method?: "GET" | "POST";
  headers?: Record<string, string>;
  body?: string;
}

export interface PayQuotedX402Request extends PayQuotedX402TestnetRequest {
  approvalId?: string;
}

export type OmniX402McpToolName =
  | "get_market_moving_events"
  | "get_market_risk_context"
  | "resolve_market_entities"
  | "get_market_carry"
  | "get_premarket_roundup";

export interface PayQuotedX402McpTestnetRequest {
  grantId: string;
  serverUrl: string;
  toolName: OmniX402McpToolName;
  arguments: Record<string, unknown>;
  category: string;
  purpose: string;
  idempotencyKey: string;
  currency?: string;
  expectedPayment?: {
    amount: number;
    network: string;
    asset: string;
    payTo: string;
  };
}

export interface X402ConsumptionResult<T = unknown> {
  decision: "paid" | "allow" | "deny" | "requires_approval" | "needs_user_approval";
  reason?: string;
  auditEventId?: string;
  receiptId?: string;
  approvalId?: string;
  approvalUrl?: string;
  expiresAt?: string;
  status?: number;
  resourceBody?: T;
  quote?: {
    paymentRequest?: Record<string, unknown>;
    scheme?: string;
    rawAmount?: string;
    asset?: string;
    description?: string;
  };
  policyResult?: Record<string, unknown>;
}

export interface FreshX402Resource {
  schema?: string;
  freshness: { status: "fresh" | "stale" | "unknown" | string };
}

export type X402ResultValidationCode =
  | "payment_not_completed"
  | "receipt_missing"
  | "resource_body_missing"
  | "resource_not_fresh"
  | "schema_mismatch";

export class AgentCapabilityValidationError extends Error {
  constructor(
    readonly code: X402ResultValidationCode,
    message: string,
    readonly result: X402ConsumptionResult<unknown>,
  ) {
    super(message);
    this.name = "AgentCapabilityValidationError";
  }
}

/**
 * Require the canonical ACM paid-resource contract before agent code acts on a result.
 * This validates gateway output; it does not verify a chain transaction independently.
 */
export function requireFreshPaidResult<T extends FreshX402Resource>(
  result: X402ConsumptionResult<T>,
  options: { expectedSchema?: string } = {},
): T {
  if (result.decision !== "paid") {
    throw new AgentCapabilityValidationError(
      "payment_not_completed",
      `Expected a paid x402 result, received ${result.decision}${result.reason ? `:${result.reason}` : ""}`,
      result,
    );
  }
  if (!result.receiptId) {
    throw new AgentCapabilityValidationError(
      "receipt_missing",
      "Paid x402 result did not include a settlement receipt",
      result,
    );
  }
  if (!result.resourceBody) {
    throw new AgentCapabilityValidationError(
      "resource_body_missing",
      "Paid x402 result did not include a resource body",
      result,
    );
  }
  if (result.resourceBody.freshness?.status !== "fresh") {
    throw new AgentCapabilityValidationError(
      "resource_not_fresh",
      `Expected fresh x402 data, received ${result.resourceBody.freshness?.status ?? "missing"}`,
      result,
    );
  }
  if (options.expectedSchema && result.resourceBody.schema !== options.expectedSchema) {
    throw new AgentCapabilityValidationError(
      "schema_mismatch",
      `Expected schema ${options.expectedSchema}, received ${result.resourceBody.schema ?? "missing"}`,
      result,
    );
  }
  return result.resourceBody;
}

export interface AgentCapabilityClientOptions {
  apiKey?: string;
  fetch?: typeof fetch;
}

export class AgentCapabilityClient {
  private readonly baseUrl: string;
  private readonly apiKey: string | undefined;
  private readonly fetchImplementation: typeof fetch;

  constructor(baseUrl: string, options: AgentCapabilityClientOptions = {}) {
    this.baseUrl = baseUrl.replace(/\/$/, "");
    this.apiKey = options.apiKey;
    this.fetchImplementation = options.fetch ?? globalThis.fetch;
  }

  registerAgent(request: RegisterAgentRequest): Promise<AgentIdentity> {
    return this.post("/v1/agents/register", request);
  }

  listAgents(): Promise<AgentIdentity[]> {
    return this.get("/v1/agents");
  }

  createGrant(request: CreateGrantRequest = {}): Promise<Grant> {
    return this.post("/v1/grants", request);
  }

  listGrants(filter: { userId?: string; agentId?: string; includeRevoked?: boolean } = {}): Promise<Grant[]> {
    const params = new URLSearchParams();
    if (filter.userId) params.set("user_id", filter.userId);
    if (filter.agentId) params.set("agent_id", filter.agentId);
    if (filter.includeRevoked) params.set("include_revoked", "true");
    return this.get(`/v1/grants${params.size ? `?${params}` : ""}`);
  }

  checkPermission(request: PolicyCheckRequest): Promise<Record<string, unknown>> {
    return this.post("/v1/policy/check", request);
  }

  getPreferences(grantId: string, category: string, purpose: string): Promise<Record<string, unknown>> {
    return this.get(`/v1/context/preferences/${encodeURIComponent(category)}`, { "x-grant-id": grantId, "x-purpose": purpose });
  }

  getCoarseLocation(grantId: string, purpose: string): Promise<Record<string, unknown>> {
    return this.get("/v1/location/coarse", { "x-grant-id": grantId, "x-purpose": purpose });
  }

  requestSpend(request: SpendRequest): Promise<Record<string, unknown>> {
    return this.post("/v1/spend/request", request);
  }

  payQuotedX402Testnet(request: PayQuotedX402TestnetRequest): Promise<X402ConsumptionResult> {
    return this.post("/v1/pay/x402/testnet/quoted", request);
  }

  consumeX402Testnet<T = unknown>(request: PayQuotedX402TestnetRequest): Promise<X402ConsumptionResult<T>> {
    return this.post("/v1/pay/x402/testnet/quoted", request);
  }

  consumeX402McpTestnet<T = unknown>(
    request: PayQuotedX402McpTestnetRequest,
  ): Promise<X402ConsumptionResult<T>> {
    return this.post("/v1/pay/x402/mcp/testnet/quoted", request);
  }

  payQuotedX402<T = unknown>(request: PayQuotedX402Request): Promise<X402ConsumptionResult<T>> {
    return this.post("/v1/pay/x402/quoted", request);
  }

  consumeX402<T = unknown>(request: PayQuotedX402Request): Promise<X402ConsumptionResult<T>> {
    return this.post("/v1/pay/x402/quoted", request);
  }

  approveApproval(approvalId: string): Promise<Record<string, unknown>> {
    return this.post(`/v1/approvals/${encodeURIComponent(approvalId)}/approve`, {});
  }

  revokeGrant(grantId: string): Promise<Grant> {
    return this.post(`/v1/grants/${encodeURIComponent(grantId)}/revoke`, {});
  }

  getMemory(userId = "user_demo"): Promise<MemorySnapshot> {
    return this.get(`/v1/memory?user_id=${encodeURIComponent(userId)}`);
  }

  importDemoDining(userId = "user_demo"): Promise<MemorySnapshot> {
    return this.post("/v1/imports/demo-dining", { userId });
  }

  importShoppingEvidence(request: ShoppingEvidenceImportRequest): Promise<{ memory: MemorySnapshot; summary: { source: string; rowsProcessed: number; acceptedSignals: number; candidatesCreated: number; rawEvidenceStored: false } }> {
    return this.post("/v1/imports/shopping-evidence", request);
  }

  onboardProfile(request: OnboardingProfileRequest): Promise<MemorySnapshot> {
    return this.post("/v1/onboarding/profile", request);
  }

  captureCoarseLocation(request: CoarseLocationRequest): Promise<MemorySnapshot> {
    return this.post("/v1/onboarding/location/coarse", request);
  }

  suggestPreference(request: AgentMemorySuggestionRequest): Promise<MemorySnapshot | Record<string, unknown>> {
    return this.post("/v1/memory/suggestions", request);
  }

  getConfirmedAttribute(grantId: string, attribute: string, purpose: string): Promise<Record<string, unknown>> {
    return this.get(`/v1/context/attributes/${encodeURIComponent(attribute)}`, {
      "x-grant-id": grantId,
      "x-purpose": purpose,
    });
  }

  getWalletStatus(): Promise<DemoWalletStatus> {
    return this.get("/v1/wallet/status");
  }

  getWalletBalances(): Promise<DemoWalletBalanceReport> {
    return this.get("/v1/wallet/balances");
  }

  getMainnetWalletStatus(): Promise<MainnetWalletStatus> {
    return this.get("/v1/wallet/mainnet-status");
  }

  getMainnetWalletBalances(): Promise<MainnetWalletBalanceReport> {
    return this.get("/v1/wallet/mainnet-balances");
  }

  getTestnetFundingInstructions(): Promise<TestnetFundingInstructions> {
    return this.get("/v1/wallet/funding-instructions");
  }

  listPublicX402Resources(query?: string, limit = 8): Promise<{ source: string; query: string; resources: BazaarResource[] }> {
    const parameters = new URLSearchParams();
    if (query) parameters.set("q", query);
    parameters.set("limit", String(limit));
    return this.get(`/v1/x402/public/resources?${parameters}`);
  }

  inspectPublicX402Challenge(id: string): Promise<PublicX402Challenge> {
    return this.get(`/v1/x402/public/challenge?id=${encodeURIComponent(id)}`);
  }

  getVectorMemoryStatus(): Promise<VectorMemoryStatus> {
    return this.get("/v1/memory/vector/status");
  }

  indexVectorMemory(userId = "user_demo"): Promise<VectorMemoryIndexResult> {
    return this.post("/v1/memory/vector/index", { userId });
  }

  searchMemory(grantId: string, query: string, purpose: string, limit = 5): Promise<SemanticMemorySearchResult | Record<string, unknown>> {
    return this.post("/v1/memory/vector/search", { grantId, query, purpose, limit });
  }

  confirmCandidate(candidateId: string, userId = "user_demo"): Promise<MemorySnapshot> {
    return this.post(`/v1/candidates/${encodeURIComponent(candidateId)}/confirm`, { userId });
  }

  rejectCandidate(candidateId: string, userId = "user_demo"): Promise<MemorySnapshot> {
    return this.post(`/v1/candidates/${encodeURIComponent(candidateId)}/reject`, { userId });
  }

  private async get<T>(path: string, headers: Record<string, string> = {}): Promise<T> {
    return this.responseJson<T>(await this.fetchImplementation(`${this.baseUrl}${path}`, {
      headers: this.headers(headers),
    }));
  }

  private async post<T>(path: string, body: unknown): Promise<T> {
    return this.responseJson<T>(await this.fetchImplementation(`${this.baseUrl}${path}`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify(body),
    }));
  }

  private headers(headers: Record<string, string>): Record<string, string> {
    return this.apiKey
      ? { authorization: `Bearer ${this.apiKey}`, ...headers }
      : headers;
  }

  private async responseJson<T>(response: Response): Promise<T> {
    const body = (await response.json()) as T;
    if (!response.ok) throw new AgentCapabilityApiError(response.status, body);
    return body;
  }
}

export class AgentCapabilityApiError extends Error {
  constructor(readonly status: number, readonly body: unknown) {
    super(`Agent Capability Middleware API request failed with ${status}`);
    this.name = "AgentCapabilityApiError";
  }
}

/** @deprecated Use AgentCapabilityClient. */
export { AgentCapabilityClient as AgentPermissionWalletClient };
/** @deprecated Use AgentCapabilityApiError. */
export { AgentCapabilityApiError as AgentPermissionWalletApiError };
import type { ShoppingEvidenceImportRequest } from "./shopping-evidence.js";
export * from "./shopping-evidence.js";
export * from "./offers.js";
export * from "./partner-check.js";
export * from "./omni.js";
export * from "./payment.js";
