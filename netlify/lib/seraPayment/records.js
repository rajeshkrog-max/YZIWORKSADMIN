// Sera Interview payments as the admin page shows them (scope feature 27). Pure. Only the fields listed
// here ever leave the server: no card data (Razorpay never sends it to us), no tokens, no résumé.

/** paid | failed (Razorpay told us a try failed) | unpaid (the checkout was never finished). */
const stateOf = (o) => (o.status === 'verified' ? 'paid' : o.lastFailure ? 'failed' : 'unpaid')

export function paymentRecord(order, interviewStatus = null) {
  const status = stateOf(order)
  return {
    orderId: order.orderId,
    paymentId: order.paymentId ?? null,
    createdAt: order.createdAt ?? null,
    amountPaise: order.amountPaise ?? null,
    currency: order.currency ?? 'INR',
    email: order.email ?? null,
    phone: order.phone ?? null,
    status,
    failureReason: status === 'failed' ? (order.lastFailure.reason ?? order.lastFailure.code ?? null) : null,
    interviewUsed: status === 'paid' ? Boolean(order.used) : null,
    interviewStatus: order.used ? interviewStatus : null,
    // Charged more than once for one order: someone is owed a refund.
    extraPaymentIds: order.extraPaymentIds ?? [],
    // How we learned it was paid: Razorpay's webhook, our later check with Razorpay, or the payer's page.
    confirmedBy: status !== 'paid' ? null : order.verifiedVia === 'webhook' ? 'webhook' : order.reconciled ? 'recheck' : 'page',
  }
}

/** Newest first. `interviewStatusOf(sessionId)` may be async. At most `limit` rows, with totals over all. */
export async function paymentRecords(orders, interviewStatusOf, { limit = 200 } = {}) {
  const sorted = [...orders].sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')))
  const totals = { paid: 0, paidPaise: 0, failed: 0, unpaid: 0, paidNotUsed: 0, refundNeeded: 0 }
  for (const o of sorted) {
    const status = stateOf(o)
    totals[status] += 1
    if (status === 'paid') totals.paidPaise += o.amountPaise ?? 0
    if (status === 'paid' && !o.used) totals.paidNotUsed += 1
    if (o.extraPaymentIds?.length) totals.refundNeeded += 1
  }
  const items = []
  for (const o of sorted.slice(0, limit)) {
    items.push(paymentRecord(o, o.used && o.usedBySessionId ? await interviewStatusOf(o.usedBySessionId) : null))
  }
  return { items, totals, shown: items.length, count: sorted.length }
}
