export function draftTotals(items: { quantity: number; unitPrice: number }[], payments: { amount: number }[]) {
  const valid = items.every((item) => Number.isSafeInteger(item.quantity) && item.quantity > 0 && Number.isSafeInteger(item.unitPrice) && item.unitPrice >= 0)
    && payments.every((payment) => Number.isSafeInteger(payment.amount) && payment.amount >= 0);
  if (!valid) return { valid: false, itemsTotal: 0n, paymentsTotal: 0n };
  return { valid: true, itemsTotal: items.reduce((sum, item) => sum + BigInt(item.quantity) * BigInt(item.unitPrice), 0n),
    paymentsTotal: payments.reduce((sum, payment) => sum + BigInt(payment.amount), 0n) };
}
