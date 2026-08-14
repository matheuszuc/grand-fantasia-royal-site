const DAY_MS = 24 * 60 * 60 * 1000;

export function previousDateKey(dateKey: string) {
  return new Date(Date.parse(`${dateKey}T12:00:00Z`) - DAY_MS).toISOString().slice(0, 10);
}

export function calculateInvitationActivity(input: {
  activityDateKey: string;
  previousSnapshotDateKey: string | null;
  previousTotalXp: bigint | null;
  previousTotalGold: bigint | null;
  totalXp: bigint;
  totalGold: bigint;
  missionCompleted: boolean;
  currentStreak: number;
  lastActivityDateKey: string | null;
}) {
  const expectedPreviousDateKey = previousDateKey(input.activityDateKey);
  const hasConsecutiveSnapshot = input.previousSnapshotDateKey === expectedPreviousDateKey;
  const metricsIncreased = hasConsecutiveSnapshot && (
    input.totalXp > (input.previousTotalXp ?? input.totalXp) ||
    input.totalGold > (input.previousTotalGold ?? input.totalGold)
  );
  const active = metricsIncreased || input.missionCompleted;
  const continuesStreak = input.lastActivityDateKey === expectedPreviousDateKey;
  const nextStreak = active ? (continuesStreak ? input.currentStreak + 1 : 1) : 0;

  return { active, metricsIncreased, nextStreak };
}
