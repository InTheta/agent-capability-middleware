// All prices and costs use the same currency in minor units per billing period.
export function project({ accounts, subscription, attempts, usage, approvedVolume, bps, costPerAttempt, fixedCosts }) {
  const inputs = [accounts, subscription, attempts, usage, approvedVolume, bps, costPerAttempt, fixedCosts];
  if (inputs.some(n => !Number.isSafeInteger(n) || n < 0) || bps > 10000)
    throw new RangeError("Use nonnegative integers and at most 10000 basis points");
  const subscriptions = accounts * subscription;
  const metered = attempts * usage;
  const transactionFees = Math.floor(approvedVolume * bps / 10000);
  const expenses = fixedCosts + attempts * costPerAttempt;
  const revenue = subscriptions + metered + transactionFees;
  if (![approvedVolume * bps, revenue, expenses].every(Number.isSafeInteger))
    throw new RangeError("Scenario exceeds safe integer range");
  return { subscriptions, metered, transactionFees, expenses, revenue, contribution: revenue - expenses };
}
