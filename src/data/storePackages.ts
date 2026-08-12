export function formatApAmount(amount: number) {
  return new Intl.NumberFormat('pt-BR').format(amount)
}

// bonusAmount e apenas informativo (exibicao "base + bonus" na loja) - o credito real
// (site + jogo) sempre usa o valor TOTAL (apAmount), nunca o base isolado.
export function describeStorePackageAmount(apAmount: number, bonusAmount: number, bonusLabel: string) {
  if (bonusAmount <= 0) {
    return { hasBonus: false, text: `${formatApAmount(apAmount)} Royal Coin` }
  }

  const baseAmount = apAmount - bonusAmount

  return {
    hasBonus: true,
    baseText: `${formatApAmount(baseAmount)} Royal Coin`,
    bonusText: `+ ${formatApAmount(bonusAmount)} ${bonusLabel}`,
  }
}

export function formatCurrencyFromCents(amountCents: number, currency = 'BRL') {
  return new Intl.NumberFormat('pt-BR', {
    currency,
    style: 'currency',
  }).format(amountCents / 100)
}
