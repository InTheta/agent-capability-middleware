// Stripe test-mode transfers. Live keys are refused before any request, and every
// Stripe object must report livemode false before it counts as evidence.
const origin = "https://api.stripe.com";
const version = "2026-12-16.endive";

export function stripeTestTransport(key, request = fetch) {
  if (typeof key !== "string" || !/^(sk|rk)_test_[A-Za-z0-9_]+$/.test(key))
    throw new Error("Stripe transport accepts test-mode keys only");

  // Returns {data} on success and {rejected:true} when Stripe definitively did
  // nothing. Anything else throws, because the outcome is unknown.
  async function call(path, form, idempotencyKey) {
    const response = await request(origin + path, {
      method: form ? "POST" : "GET",
      headers: {
        authorization: "Bearer " + key, "stripe-version": version,
        ...(form && { "content-type": "application/x-www-form-urlencoded", "idempotency-key": idempotencyKey }),
      },
      body: form && new URLSearchParams(form).toString(),
      redirect: "error", signal: AbortSignal.timeout(10_000),
    });
    const data = await response.json();
    if (response.ok) return { data };
    if ([400, 401, 402, 403, 404].includes(response.status) && data?.error?.type &&
        !["idempotency_error", "api_error"].includes(data.error.type)) return { rejected: true };
    throw new Error("Stripe outcome unknown");
  }

  function evidence(transfer, { reference, fingerprint, body }) {
    if (transfer?.object !== "transfer" || transfer.livemode !== false ||
        !/^tr_\w+$/.test(transfer.id) || transfer.amount !== body.amount ||
        transfer.currency !== body.currency || transfer.destination !== body.destination ||
        transfer.transfer_group !== reference || transfer.metadata?.acm_fingerprint !== fingerprint)
      throw new Error("Stripe transfer does not match the approved payment");
    return { reference, fingerprint, status: "test_completed", providerReference: transfer.id };
  }

  async function submit(instruction) {
    const { reference, fingerprint, body } = instruction;
    if (!/^acct_\w+$/.test(body.destination)) return { reference, fingerprint, status: "failed" };
    const { data, rejected } = await call("/v1/transfers", {
      amount: String(body.amount), currency: body.currency, destination: body.destination,
      transfer_group: reference, "metadata[acm_fingerprint]": fingerprint,
    }, reference);
    return rejected ? { reference, fingerprint, status: "failed" } : evidence(data, instruction);
  }

  // Read only. An absent transfer proves nothing: the submission may be in flight.
  async function lookup(instruction) {
    const { data } = await call("/v1/transfers?limit=2&transfer_group=" + encodeURIComponent(instruction.reference));
    if (!Array.isArray(data?.data) || data.data.length !== 1) return undefined;
    return evidence(data.data[0], instruction);
  }

  async function lookupRefund(instruction, transferId) {
    const { data } = await call("/v1/transfers/" + encodeURIComponent(transferId));
    evidence(data, instruction);
    if (data.id !== transferId) throw new Error("Stripe returned another transfer");
    if (data.reversed !== true || data.amount_reversed !== data.amount) return { status: "refund_pending" };
    // The reversal list can be absent, so fall back to the fully reversed transfer.
    return { status: "refunded", reference: data.reversals?.data?.[0]?.id ?? transferId };
  }

  // Stripe refuses to reverse more than the transfer, so a repeat cannot over-refund.
  async function refund(instruction, transferId, attempt) {
    const { amount } = instruction.body;
    const { data, rejected } = await call("/v1/transfers/" + encodeURIComponent(transferId) + "/reversals",
      { amount: String(amount) }, instruction.reference + "_refund_" + attempt);
    if (rejected) {
      // An earlier attempt may already have reversed it. Check before reporting failure.
      const current = await lookupRefund(instruction, transferId);
      return current.status === "refunded" ? current : { status: "failed" };
    }
    if (data?.object !== "transfer_reversal" || !/^trr_\w+$/.test(data.id) ||
        data.transfer !== transferId || data.amount !== amount)
      throw new Error("Stripe reversal does not match the refund");
    return { status: "refunded", reference: data.id };
  }

  return { submit, lookup, refund, lookupRefund };
}
