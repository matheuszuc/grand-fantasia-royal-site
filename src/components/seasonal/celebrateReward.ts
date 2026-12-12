// Decorative effects must not affect the result of an API request.
export function celebrateReward() {
  if (document.documentElement.dataset.season !== 'new-year' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const burst = document.createElement('div')
  burst.className = 'ny-confetti'
  burst.setAttribute('aria-hidden', 'true')
  for (let i = 0; i < 42; i++) {
    const particle = document.createElement('i')
    particle.style.setProperty('--x', (Math.random() - .5) * 85 + 'vw')
    particle.style.setProperty('--y', -(10 + Math.random() * 28) + 'vh')
    particle.style.animationDelay = Math.random() * 140 + 'ms'
    burst.append(particle)
  }
  document.body.append(burst)
  window.setTimeout(() => burst.remove(), 1800)
}
