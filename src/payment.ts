/** Each provider identifies one configured rail, network and asset namespace. */
export interface PaymentIntent {
  accountId: string;
  agentId: string;
  provider: string;
  recipient: string;
  currency: string;
  amountMinor: number;
  purpose: string;
  idempotencyKey: string;
}

/** Load this record from the backend's authenticated human review flow. */
export interface PaymentApproval {
  approvalId: string;
  approvedBy: string;
  status: "approved";
  /** Unix time in milliseconds. */
  expiresAt: number;
  payment: PaymentIntent;
}

export type PaymentDecision =
  | { allowed: true; payment: Readonly<PaymentIntent> }
  | { allowed: false; reason: "invalid_intent" | "invalid_approval" | "expired" | "mismatch" | "unavailable" | "already_used" };

const fields = [
  "accountId", "agentId", "provider", "recipient", "currency", "amountMinor", "purpose", "idempotencyKey",
] as const;

function validText(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value === value.trim() && !/\p{Cc}/u.test(value);
}

function snapshot(input: PaymentIntent): Readonly<PaymentIntent> | undefined {
  if (!input || typeof input !== "object" || Array.isArray(input)) return;
  const payment = { ...input };
  if (Object.keys(payment).length !== fields.length) return;
  for (const field of fields) {
    if (!Object.hasOwn(payment, field)) return;
    if (field === "amountMinor") {
      if (!Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0) return;
    } else if (!validText(payment[field])) return;
  }
  return Object.freeze(payment);
}

/**
 * Call on the trusted backend. Authenticate the account and agent independently.
 * consume must atomically check the immutable approval is still active and claim
 * both its ID and the account-scoped idempotency key in durable storage.
 * Only dispatch the returned snapshot. Reconcile uncertain claims before retry.
 */
export async function authorizePayment(
  intent: PaymentIntent,
  approval: PaymentApproval,
  consume: (approvalId: string, accountId: string, idempotencyKey: string) => Promise<boolean>,
): Promise<PaymentDecision> {
  const payment = snapshot(intent);
  if (!payment) return { allowed: false, reason: "invalid_intent" };
  const { approvalId, approvedBy, status, expiresAt, payment: reviewed } = { ...approval };
  const expected = snapshot(reviewed);
  if (!expected || !validText(approvalId) || !validText(approvedBy) ||
      status !== "approved" || !Number.isSafeInteger(expiresAt)) {
    return { allowed: false, reason: "invalid_approval" };
  }
  if (expiresAt <= Date.now()) return { allowed: false, reason: "expired" };
  if (fields.some((field) => payment[field] !== expected[field])) {
    return { allowed: false, reason: "mismatch" };
  }

  try {
    const claimed = await consume(approvalId, payment.accountId, payment.idempotencyKey);
    if (claimed === false) return { allowed: false, reason: "already_used" };
    if (claimed !== true) return { allowed: false, reason: "unavailable" };
  } catch {
    return { allowed: false, reason: "unavailable" };
  }
  if (expiresAt <= Date.now()) return { allowed: false, reason: "expired" };
  return { allowed: true, payment };
}
