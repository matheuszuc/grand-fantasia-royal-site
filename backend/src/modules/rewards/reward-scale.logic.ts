export type RewardScaleClaimOption = {
  id: string | null;
  isActive: boolean;
  optionKey: string;
};

export type ResolveRewardScaleOptionResult<TOption extends RewardScaleClaimOption> =
  | { ok: true; option: TOption }
  | { ok: false; reason: "NO_ACTIVE_OPTIONS" | "OPTION_NOT_FOUND" | "OPTION_REQUIRED" };

export function resolveRewardScaleOptionForClaim<TOption extends RewardScaleClaimOption>(
  options: TOption[],
  rewardOptionId?: string
): ResolveRewardScaleOptionResult<TOption> {
  const activeOptions = options.filter((option) => option.isActive);

  if (activeOptions.length === 0) {
    return { ok: false, reason: "NO_ACTIVE_OPTIONS" };
  }

  if (rewardOptionId) {
    const option = activeOptions.find((candidate) => candidate.id === rewardOptionId);

    return option ? { ok: true, option } : { ok: false, reason: "OPTION_NOT_FOUND" };
  }

  if (activeOptions.length === 1) {
    const option = activeOptions[0];

    if (option) {
      return { ok: true, option };
    }
  }

  return { ok: false, reason: "OPTION_REQUIRED" };
}
