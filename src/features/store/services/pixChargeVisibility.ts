export function canOpenPixCharge(status: string, paymentProvider: string | null): boolean {
  return status === 'pending_payment' && paymentProvider === 'woovi'
}
