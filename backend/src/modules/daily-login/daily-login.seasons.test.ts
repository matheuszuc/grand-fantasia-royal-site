import assert from "node:assert/strict";
import test from "node:test";

import {
  DAILY_LOGIN_DEFAULT_ITEM_ID,
  DAILY_LOGIN_DEFAULT_QUANTITY,
  DAILY_LOGIN_TOTAL_DAYS,
  getSaoPauloMonthRange,
  getSaoPauloYearMonth
} from "./daily-login.logic.js";
import {
  ensureCurrentDailyLoginSeasonTx,
  ensureDailyLoginSeasonForYearMonthTx
} from "./daily-login.seasons.js";

type FakeSeason = {
  id: string;
  year: number;
  month: number;
  status: string;
  startsAt: Date;
  endsAt: Date;
};

type FakeReward = {
  id: string;
  seasonId: string;
  day: number;
  rewardType: string;
  itemId: number;
  quantity: number;
};

function createFakeDailyLoginClient() {
  const seasons = new Map<string, FakeSeason>();
  const rewards = new Map<string, FakeReward>();

  const client = {
    dailyLoginSeason: {
      async upsert(args: {
        where: { year_month: { year: number; month: number } };
        update: Pick<FakeSeason, "status" | "startsAt" | "endsAt">;
        create: Omit<FakeSeason, "id">;
      }) {
        const key = `${args.where.year_month.year}-${args.where.year_month.month}`;
        const existing = seasons.get(key);

        if (existing) {
          Object.assign(existing, args.update);
          return existing;
        }

        const created = {
          id: `season-${key}`,
          ...args.create
        };
        seasons.set(key, created);
        return created;
      }
    },
    dailyLoginReward: {
      async createMany(args: { data: Omit<FakeReward, "id">[]; skipDuplicates: boolean }) {
        let count = 0;

        for (const reward of args.data) {
          const key = `${reward.seasonId}-${reward.day}`;
          if (args.skipDuplicates && rewards.has(key)) {
            continue;
          }

          rewards.set(key, {
            id: `reward-${key}`,
            ...reward
          });
          count += 1;
        }

        return { count };
      },
      async updateMany(args: {
        where: { seasonId: string };
        data: Pick<FakeReward, "rewardType" | "itemId">;
      }) {
        let count = 0;

        for (const reward of rewards.values()) {
          if (reward.seasonId !== args.where.seasonId) {
            continue;
          }

          if (
            reward.rewardType !== args.data.rewardType ||
            reward.itemId !== args.data.itemId
          ) {
            Object.assign(reward, args.data);
            count += 1;
          }
        }

        return { count };
      },
      async count(args: {
        where: {
          seasonId: string;
          rewardType?: string;
          itemId?: number;
          quantity?: number | { gt: number };
        };
      }) {
        return [...rewards.values()].filter((reward) => {
          if (reward.seasonId !== args.where.seasonId) return false;
          if (args.where.rewardType && reward.rewardType !== args.where.rewardType) return false;
          if (args.where.itemId && reward.itemId !== args.where.itemId) return false;
          if (typeof args.where.quantity === "number" && reward.quantity !== args.where.quantity) return false;
          if (
            typeof args.where.quantity === "object" &&
            args.where.quantity.gt !== undefined &&
            reward.quantity <= args.where.quantity.gt
          ) return false;
          return true;
        }).length;
      }
    },
    dump() {
      return {
        seasons: [...seasons.values()],
        rewards: [...rewards.values()]
      };
    }
  };

  return client;
}

test("temporada atual existente e reutilizada pela criacao automatica", async () => {
  const client = createFakeDailyLoginClient();
  const first = await ensureDailyLoginSeasonForYearMonthTx(client as never, 2026, 7, "ACTIVE");
  const second = await ensureDailyLoginSeasonForYearMonthTx(client as never, 2026, 7, "ACTIVE");

  assert.equal(second.id, first.id);
  assert.equal(client.dump().seasons.length, 1);
});

test("temporada atual ausente e criada automaticamente com 30 recompensas fixas", async () => {
  const client = createFakeDailyLoginClient();
  const season = await ensureCurrentDailyLoginSeasonTx(
    client as never,
    new Date("2026-07-15T15:00:00.000Z")
  );
  const data = client.dump();
  const rewards = data.rewards.filter((reward) => reward.seasonId === season.id);
  const days = rewards.map((reward) => reward.day).sort((a, b) => a - b);

  assert.equal(data.seasons.length, 1);
  assert.equal(rewards.length, DAILY_LOGIN_TOTAL_DAYS);
  assert.deepEqual(days, Array.from({ length: DAILY_LOGIN_TOTAL_DAYS }, (_, index) => index + 1));
  assert.equal(new Set(days).size, DAILY_LOGIN_TOTAL_DAYS);
  assert.equal(rewards.every((reward) => reward.itemId === DAILY_LOGIN_DEFAULT_ITEM_ID), true);
  assert.equal(rewards.every((reward) => reward.quantity === DAILY_LOGIN_DEFAULT_QUANTITY), true);
});

test("temporada existente troca item padrao sem sobrescrever quantidades aprovadas", async () => {
  const client = createFakeDailyLoginClient();
  const season = await ensureDailyLoginSeasonForYearMonthTx(client as never, 2026, 7, "ACTIVE");
  const firstReward = client.dump().rewards.find(
    (reward) => reward.seasonId === season.id && reward.day === 1
  );
  assert.ok(firstReward);
  firstReward.itemId = 40362;
  firstReward.quantity = 7;

  await ensureDailyLoginSeasonForYearMonthTx(client as never, 2026, 7, "ACTIVE");

  assert.equal(firstReward.itemId, DAILY_LOGIN_DEFAULT_ITEM_ID);
  assert.equal(firstReward.quantity, 7);
});

test("criacao automatica simultanea mantem uma temporada e 30 recompensas", async () => {
  const client = createFakeDailyLoginClient();
  const [first, second] = await Promise.all([
    ensureDailyLoginSeasonForYearMonthTx(client as never, 2026, 8, "ACTIVE"),
    ensureDailyLoginSeasonForYearMonthTx(client as never, 2026, 8, "ACTIVE")
  ]);
  const data = client.dump();
  const rewards = data.rewards.filter((reward) => reward.seasonId === first.id);

  assert.equal(second.id, first.id);
  assert.equal(data.seasons.length, 1);
  assert.equal(rewards.length, DAILY_LOGIN_TOTAL_DAYS);
  assert.equal(new Set(rewards.map((reward) => reward.day)).size, DAILY_LOGIN_TOTAL_DAYS);
});

test("virada do mes respeita America/Sao_Paulo", () => {
  assert.deepEqual(getSaoPauloYearMonth(new Date("2026-08-01T02:59:59.000Z")), {
    year: 2026,
    month: 7
  });
  assert.deepEqual(getSaoPauloYearMonth(new Date("2026-08-01T03:00:00.000Z")), {
    year: 2026,
    month: 8
  });

  const august = getSaoPauloMonthRange(2026, 8);
  assert.equal(august.startsAt.toISOString(), "2026-08-01T03:00:00.000Z");
  assert.equal(august.endsAt.toISOString(), "2026-09-01T03:00:00.000Z");
});
