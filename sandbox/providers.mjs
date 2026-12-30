import { createHash } from "node:crypto";

// These are sandbox instructions for a trusted adapter, never signed transfers.
// Only call dispatch with the immutable payment returned by authorizePayment.
function digest(parts) {
  return createHash("sha256").update(JSON.stringify(parts)).digest("hex");
}

function instruction(payment) {
  const { provider, currency, amountMinor, recipient } = payment;
  if (!Number.isSafeInteger(amountMinor) || amountMinor <= 0) return;
  if (provider === "stripe-test" && currency === "GBP") {
    return { type: "stripe_transfer", amount: amountMinor, currency: "gbp", destination: recipient };
  }
  if (provider === "bank-sandbox" && currency === "GBP") {
    const pence = String(amountMinor).padStart(3, "0");
    return {
      type: "bank_transfer", beneficiaryId: recipient,
      instructedAmount: { amount: pence.slice(0, -2) + "." + pence.slice(-2), currency },
    };
  }
  if (provider === "base-sepolia" && currency === "USDC" &&
      /^0x[0-9a-fA-F]{40}$/.test(recipient) && !/^0x0{40}$/.test(recipient)) {
    return {
      type: "token_transfer", network: "eip155:84532", asset: "USDC",
      recipient, amountAtomic: String(amountMinor),
    };
  }
}

// An injected sandbox implements submit(request) and lookup(request). Both return
// {reference, fingerprint, status}. It must durably deduplicate by reference,
// bind the fingerprint, and only return failed for definitive rejection.
// The local demonstration has no network client and no cross-process storage.
const simulator = {
  async submit({ reference, fingerprint }) {
    return { reference, fingerprint, status: "simulated" };
  },
  async lookup() {
    return undefined;
  },
};

function prepare(payment) {
  if (!payment || typeof payment !== "object") return;
  const { accountId, agentId, idempotencyKey, provider, purpose, recipient } = payment;
  if (![accountId, agentId, idempotencyKey, purpose, recipient].every(
    field => typeof field === "string" && field.trim() === field && field.length && !/\p{Cc}/u.test(field)
  )) return;
  const body = instruction(payment);
  if (!body) return;

  const reference = "sim_" + digest([accountId, idempotencyKey]);
  const fingerprint = digest([reference, agentId, provider, purpose, body]);
  return { provider, reference, fingerprint, body };
}

const histories = new WeakMap();
async function run(payment, transport, lookup) {
  const request = prepare(payment);
  if (!request) return { status: "failed", reference: "invalid_instruction" };
  const { reference, fingerprint } = request;
  if (!histories.has(transport)) histories.set(transport, new Map());
  const history = histories.get(transport);
  const prior = history.get(reference);
  if (prior && prior.fingerprint !== fingerprint) return { status: "failed", reference };
  if (prior && (!lookup || prior.status !== "pending")) return { status: prior.status, reference: prior.reference };

  // Claim before awaiting transport. Timeouts require a read-only lookup.
  const entry = prior ?? { fingerprint, reference, status: "pending" };
  history.set(reference, entry);
  try {
    const reply = lookup ? await transport.lookup(request) : await transport.submit(request);
    if (entry.status === "pending" && reply?.reference === reference && reply.fingerprint === fingerprint &&
        ["simulated", "test_completed", "failed"].includes(reply.status)) {
      entry.status = reply.status;
      entry.reference = reply.providerReference ?? reference;
    }
  } catch {
    // A lost response gives no evidence about whether the provider accepted it.
  }
  return { status: entry.status, reference: entry.reference };
}

export async function dispatch(payment, transport = simulator) {
  return run(payment, transport, false);
}

export async function reconcile(payment, transport = simulator) {
  return run(payment, transport, true);
}

// Route stripe-test payments to a configured test-mode transport. Every other rail
// stays local. Refunds follow the evidence recorded when the payment completed.
export function createProviders({ stripe } = {}) {
  const transport = payment => payment.provider === "stripe-test" && stripe ? stripe : simulator;
  return {
    dispatch: payment => dispatch(payment, transport(payment)),
    reconcile: payment => reconcile(payment, transport(payment)),
    canRefund: status => status === "simulated" || (status === "test_completed" && Boolean(stripe)),
    async refund({ payment, reference, settledStatus, attempt }) {
      if (settledStatus === "simulated") return { status: "refunded", reference: reference + "_refund" };
      return stripe.refund(prepare(payment), reference, attempt);
    },
    async reconcileRefund({ payment, reference, settledStatus }) {
      if (settledStatus === "simulated") return { status: "refunded", reference: reference + "_refund" };
      return stripe.lookupRefund(prepare(payment), reference);
    },
  };
}
