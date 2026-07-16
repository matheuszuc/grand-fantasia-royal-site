import { Prisma } from "@prisma/client";

import { getSaoPauloMonthRange, getSaoPauloYearMonth } from "./battle-pass.logic.js";

type BattlePassSeasonClient = Pick<Prisma.TransactionClient, "battlePassSeason">;

export async function ensureCurrentBattlePassSeasonTx(
  client: BattlePassSeasonClient,
  now = new Date()
) {
  const { year, month } = getSaoPauloYearMonth(now);
  const { startsAt, endsAt } = getSaoPauloMonthRange(year, month);

  return client.battlePassSeason.upsert({
    where: { year_month: { year, month } },
    update: {
      status: "ACTIVE",
      startsAt,
      endsAt
    },
    create: {
      year,
      month,
      status: "ACTIVE",
      startsAt,
      endsAt
    }
  });
}
