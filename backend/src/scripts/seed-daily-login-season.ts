import { prisma } from "../database/prisma.js";
import {
  DAILY_LOGIN_TOTAL_DAYS,
  getSaoPauloMonthRange,
  getSaoPauloYearMonth
} from "../modules/daily-login/daily-login.logic.js";

const DAILY_LOGIN_ITEM_ID = 40362;
const DAILY_LOGIN_ITEM_QUANTITY = 1;

function nextMonth(year: number, month: number) {
  return month === 12
    ? { year: year + 1, month: 1 }
    : { year, month: month + 1 };
}

async function seedSeason(year: number, month: number, status: "ACTIVE" | "SCHEDULED") {
  const { startsAt, endsAt } = getSaoPauloMonthRange(year, month);
  const season = await prisma.dailyLoginSeason.upsert({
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

  for (let day = 1; day <= DAILY_LOGIN_TOTAL_DAYS; day += 1) {
    await prisma.dailyLoginReward.upsert({
      where: {
        seasonId_day: {
          seasonId: season.id,
          day
        }
      },
      update: {
        rewardType: "ITEM",
        itemId: DAILY_LOGIN_ITEM_ID,
        quantity: DAILY_LOGIN_ITEM_QUANTITY
      },
      create: {
        seasonId: season.id,
        day,
        rewardType: "ITEM",
        itemId: DAILY_LOGIN_ITEM_ID,
        quantity: DAILY_LOGIN_ITEM_QUANTITY
      }
    });
  }

  const rewardCount = await prisma.dailyLoginReward.count({
    where: {
      seasonId: season.id,
      itemId: DAILY_LOGIN_ITEM_ID,
      quantity: DAILY_LOGIN_ITEM_QUANTITY
    }
  });

  console.info("daily login season seeded", {
    seasonId: season.id,
    year,
    month,
    status,
    startsAt: startsAt.toISOString(),
    endsAt: endsAt.toISOString(),
    rewardCount,
    itemId: DAILY_LOGIN_ITEM_ID,
    quantity: DAILY_LOGIN_ITEM_QUANTITY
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
