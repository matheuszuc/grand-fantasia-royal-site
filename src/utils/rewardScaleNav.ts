export const PUBLIC_REWARD_SCALE_PATH = '/escala'
export const PRIVATE_REWARD_SCALE_PATH = '/painel/escala'

export type RewardScaleAccess = {
  isAuthenticated: boolean
  isAuthLoading: boolean
  isEnabled: boolean
  isScaleLoading: boolean
}

// Header link: only point at the private Scale once session and flag are known,
// so the link never flips while either is still loading.
export function rewardScaleHref(access: RewardScaleAccess) {
  const ready = !access.isAuthLoading && !access.isScaleLoading
  return ready && access.isAuthenticated && access.isEnabled
    ? PRIVATE_REWARD_SCALE_PATH
    : PUBLIC_REWARD_SCALE_PATH
}

// /escala entry: redirect a signed-in user to the protected Scale; everyone else
// (anonymous, or flag disabled) keeps the public placeholder.
export function rewardScaleEntryDecision(access: RewardScaleAccess): 'loading' | 'redirect' | 'public' {
  if (access.isAuthLoading || (access.isAuthenticated && access.isScaleLoading)) return 'loading'
  return access.isAuthenticated && access.isEnabled ? 'redirect' : 'public'
}
