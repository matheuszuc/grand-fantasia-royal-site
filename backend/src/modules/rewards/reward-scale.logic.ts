export type RewardScaleClaimOption = {
  id: string | null;
  isActive: boolean;
  optionKey: string;
};

export type ResolveRewardScaleOptionResult<TOption extends RewardScaleClaimOption> =
  | { ok: true; option: TOption }
  | {
      ok: false;
      reason: "NO_ACTIVE_OPTIONS" | "OPTION_NOT_FOUND" | "OPTION_INACTIVE" | "OPTION_REQUIRED";
    };

export function resolveRewardScaleOptionForClaim<TOption extends RewardScaleClaimOption>(
  options: TOption[],
  selection: {
    optionKey?: string;
    rewardOptionId?: string;
  } = {}
): ResolveRewardScaleOptionResult<TOption> {
  const normalizedOptionKey = selection.optionKey?.trim().toUpperCase();
  const hasChoiceOptions =
    options.some((option) => option.optionKey.toUpperCase() === "A") &&
    options.some((option) => option.optionKey.toUpperCase() === "B");
  const activeOptions = options.filter((option) => option.isActive);

  if (normalizedOptionKey || selection.rewardOptionId) {
    const option = normalizedOptionKey
      ? options.find((candidate) => candidate.optionKey.toUpperCase() === normalizedOptionKey)
      : options.find((candidate) => candidate.id === selection.rewardOptionId);

    if (!option) {
      return { ok: false, reason: "OPTION_NOT_FOUND" };
    }

    if (!option.isActive) {
      return { ok: false, reason: "OPTION_INACTIVE" };
    }

    return { ok: true, option };
  }

  if (hasChoiceOptions) {
    return { ok: false, reason: "OPTION_REQUIRED" };
  }

  if (activeOptions.length === 0) {
    return { ok: false, reason: "NO_ACTIVE_OPTIONS" };
  }

  if (activeOptions.length === 1) {
    const option = activeOptions[0];

    if (option) {
      return { ok: true, option };
    }
  }

  return { ok: false, reason: "OPTION_REQUIRED" };
}
