export const DAILY_LOGIN_TOTAL_DAYS = 30;
export const DAILY_LOGIN_TIME_ZONE = "America/Sao_Paulo";
export const DAILY_LOGIN_DEFAULT_ITEM_ID = 40362;
export const DAILY_LOGIN_DEFAULT_QUANTITY = 1;
export const DAILY_LOGIN_DEFAULT_REWARD_TYPE = "ITEM";

export function buildDefaultDailyLoginRewards(seasonId: string) {
  return Array.from({ length: DAILY_LOGIN_TOTAL_DAYS }, (_, index) => ({
    seasonId,
    day: index + 1,
    rewardType: DAILY_LOGIN_DEFAULT_REWARD_TYPE,
    itemId: DAILY_LOGIN_DEFAULT_ITEM_ID,
    quantity: DAILY_LOGIN_DEFAULT_QUANTITY
  }));
}
