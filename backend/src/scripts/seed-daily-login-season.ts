import { prisma } from "../database/prisma.js";
import {
  DAILY_LOGIN_DEFAULT_ITEM_ID,
  DAILY_LOGIN_DEFAULT_QUANTITY,
  getSaoPauloYearMonth
} from "../modules/daily-login/daily-login.logic.js";
import { ensureDailyLoginSeasonForYearMonthTx } from "../modules/daily-login/daily-login.seasons.js";

function nextMonth(year: number, month: number) {
  return month === 12
    ? { year: year + 1, month: 1 }
    : { year, month: month + 1 };
}

async function seedSeason(year: number, month: number, status: "ACTIVE" | "SCHEDULED") {
  const season = await prisma.$transaction((tx) =>
    ensureDailyLoginSeasonForYearMonthTx(tx, year, month, status)
  );

  const rewardCount = await prisma.dailyLoginReward.count({
    where: {
      seasonId: season.id,
      itemId: DAILY_LOGIN_DEFAULT_ITEM_ID,
      quantity: DAILY_LOGIN_DEFAULT_QUANTITY
    }
  });

  console.info("daily login season seeded", {
    seasonId: season.id,
    year,
    month,
    status,
    startsAt: season.startsAt.toISOString(),
    endsAt: season.endsAt.toISOString(),
    rewardCount,
    itemId: DAILY_LOGIN_DEFAULT_ITEM_ID,
    quantity: DAILY_LOGIN_DEFAULT_QUANTITY
  });
}

async function main() {
  const current = getSaoPauloYearMonth(new Date());
  const shouldSeedNext = process.argv.includes("--include-next");

  await seedSeason(current.year, current.month, "ACTIVE");

  if (shouldSeedNext) {
    const next = nextMonth(current.year, current.month);
    await seedSeason(next.year, next.month, "SCHEDULED");
  }
}

main()
  .catch((error) => {
    console.error("daily login seed failed", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
