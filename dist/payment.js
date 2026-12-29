const fields = [
    "accountId", "agentId", "provider", "recipient", "currency", "amountMinor", "purpose", "idempotencyKey",
];
function validText(value) {
    return typeof value === "string" && value.length > 0 && value === value.trim() && !/\p{Cc}/u.test(value);
}
function snapshot(input) {
    if (!input || typeof input !== "object" || Array.isArray(input))
        return;
    const payment = { ...input };
    if (Object.keys(payment).length !== fields.length)
        return;
    for (const field of fields) {
        if (!Object.hasOwn(payment, field))
            return;
        if (field === "amountMinor") {
            if (!Number.isSafeInteger(payment.amountMinor) || payment.amountMinor <= 0)
                return;
        }
        else if (!validText(payment[field]))
            return;
    }
    return Object.freeze(payment);
}
/**
 * Call on the trusted backend. Authenticate the account and agent independently.
 * consume must atomically check the immutable approval is still active and claim
 * both its ID and the account-scoped idempotency key in durable storage.
 * Only dispatch the returned snapshot. Reconcile uncertain claims before retry.
 */
export async function authorizePayment(intent, approval, consume) {
    const payment = snapshot(intent);
    if (!payment)
        return { allowed: false, reason: "invalid_intent" };
    const { approvalId, approvedBy, status, expiresAt, payment: reviewed } = { ...approval };
    const expected = snapshot(reviewed);
    if (!expected || !validText(approvalId) || !validText(approvedBy) ||
        status !== "approved" || !Number.isSafeInteger(expiresAt)) {
        return { allowed: false, reason: "invalid_approval" };
    }
    if (expiresAt <= Date.now())
        return { allowed: false, reason: "expired" };
    if (fields.some((field) => payment[field] !== expected[field])) {
        return { allowed: false, reason: "mismatch" };
    }
    try {
        const claimed = await consume(approvalId, payment.accountId, payment.idempotencyKey);
        if (claimed === false)
            return { allowed: false, reason: "already_used" };
        if (claimed !== true)
            return { allowed: false, reason: "unavailable" };
    }
    catch {
        return { allowed: false, reason: "unavailable" };
    }
    if (expiresAt <= Date.now())
        return { allowed: false, reason: "expired" };
    return { allowed: true, payment };
}
