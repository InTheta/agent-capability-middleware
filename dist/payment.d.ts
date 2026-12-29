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
export type PaymentDecision = {
    allowed: true;
    payment: Readonly<PaymentIntent>;
} | {
    allowed: false;
    reason: "invalid_intent" | "invalid_approval" | "expired" | "mismatch" | "unavailable" | "already_used";
};
/**
 * Call on the trusted backend. Authenticate the account and agent independently.
 * consume must atomically check the immutable approval is still active and claim
 * both its ID and the account-scoped idempotency key in durable storage.
 * Only dispatch the returned snapshot. Reconcile uncertain claims before retry.
 */
export declare function authorizePayment(intent: PaymentIntent, approval: PaymentApproval, consume: (approvalId: string, accountId: string, idempotencyKey: string) => Promise<boolean>): Promise<PaymentDecision>;
//# sourceMappingURL=payment.d.ts.map