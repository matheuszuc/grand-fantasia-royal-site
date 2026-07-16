import { Prisma } from "@prisma/client";

import { AppError } from "../../utils/safe-error.js";
import {
  DAILY_LOGIN_DEFAULT_ITEM_ID,
  DAILY_LOGIN_DEFAULT_QUANTITY,
  DAILY_LOGIN_DEFAULT_REWARD_TYPE,
  DAILY_LOGIN_TOTAL_DAYS,
  buildDefaultDailyLoginRewards
} from "./daily-login.config.js";
import {
  getSaoPauloMonthRange,
  getSaoPauloYearMonth
} from "./daily-login.logic.js";

type DailyLoginSeasonClient = Pick<
  Prisma.TransactionClient,
  "dailyLoginSeason" | "dailyLoginReward"
>;

export type DailyLoginSeasonStatus = "ACTIVE" | "SCHEDULED";

const incompleteSeasonError = new AppError(
  409,
  "CONFLICT",
  "Temporada do Login Diario incompleta."
);

function assertValidMonth(year: number, month: number) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new AppError(400, "BAD_REQUEST", "Mes do Login Diario invalido.");
  }
}

async function ensureDefaultRewards(client: DailyLoginSeasonClient, seasonId: string) {
  await client.dailyLoginReward.createMany({
    data: buildDefaultDailyLoginRewards(seasonId),
    skipDuplicates: true
  });

  await client.dailyLoginReward.updateMany({
    where: {
      seasonId,
      OR: [
        { rewardType: { not: DAILY_LOGIN_DEFAULT_REWARD_TYPE } },
        { itemId: { not: DAILY_LOGIN_DEFAULT_ITEM_ID } },
        { quantity: { not: DAILY_LOGIN_DEFAULT_QUANTITY } }
      ]
    },
    data: {
      rewardType: DAILY_LOGIN_DEFAULT_REWARD_TYPE,
      itemId: DAILY_LOGIN_DEFAULT_ITEM_ID,
      quantity: DAILY_LOGIN_DEFAULT_QUANTITY
    }
  });

  const [totalRewards, fixedRewards] = await Promise.all([
    client.dailyLoginReward.count({
      where: {
        seasonId
      }
    }),
    client.dailyLoginReward.count({
      where: {
        seasonId,
        rewardType: DAILY_LOGIN_DEFAULT_REWARD_TYPE,
        itemId: DAILY_LOGIN_DEFAULT_ITEM_ID,
        quantity: DAILY_LOGIN_DEFAULT_QUANTITY
      }
    })
  ]);

  if (totalRewards !== DAILY_LOGIN_TOTAL_DAYS || fixedRewards !== DAILY_LOGIN_TOTAL_DAYS) {
    throw incompleteSeasonError;
  }
}

export async function ensureDailyLoginSeasonForYearMonthTx(
  client: DailyLoginSeasonClient,
  year: number,
  month: number,
  status: DailyLoginSeasonStatus = "ACTIVE"
) {
  assertValidMonth(year, month);

  const { startsAt, endsAt } = getSaoPauloMonthRange(year, month);
  const season = await client.dailyLoginSeason.upsert({
    where: {
      year_month: {
        year,
        month
      }
    },
    update: {
      status,
      startsAt,
      endsAt
    },
    create: {
      year,
      month,
      status,
      startsAt,
      endsAt
    }
  });

  await ensureDefaultRewards(client, season.id);

  return season;
}

export async function ensureCurrentDailyLoginSeasonTx(
  client: DailyLoginSeasonClient,
  now = new Date()
) {
  const { year, month } = getSaoPauloYearMonth(now);

  return ensureDailyLoginSeasonForYearMonthTx(client, year, month, "ACTIVE");
}
