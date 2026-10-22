import { env } from "../../config/env.js";
import { gfDatabaseService, type BattlefieldRecordRow } from "../game-delivery/gf-database.service.js";
import { getClassName } from "./class-map.js";

// Ordem de exibicao dos cards. A chave e o sufixo da coluna hight_* de battlefield_career.
export const RECORD_CATEGORIES = ["kill", "damage", "altar_damage", "cure", "score"] as const;
export type RecordCategory = (typeof RECORD_CATEGORIES)[number];

export type RecordEntry = {
  category: RecordCategory;
  // null = ninguem tem valor > 0 ainda ("Sem recorde ainda").
  holder: { playerName: string; className: string; value: number } | null;
};

export function toRecordEntries(rows: BattlefieldRecordRow[]): RecordEntry[] {
  const byCategory = new Map(rows.map((row) => [row.category, row]));
  return RECORD_CATEGORIES.map((category) => {
    const row = byCategory.get(category);
    const value = Number(row?.value ?? 0);
    return {
      category,
      holder: row && value > 0
        ? { playerName: row.player_name, className: getClassName(Number(row.player_class)), value }
        : null
    };
  });
}

// Recordes de todos os tempos. Leitura pura no GF DB; nada aqui toca a season,
// baselines ou o reset do Ranking Royal. Cache curto + coalescencia como o ranking.
export class RankingRecordsService {
  private cache: { expiresAt: number; value: Promise<RecordEntry[]> } | null = null;

  async getRecords(): Promise<RecordEntry[]> {
    const now = Date.now();
    if (this.cache && this.cache.expiresAt > now) return this.cache.value;
    const entry = { expiresAt: now + 30_000, value: Promise.resolve([] as RecordEntry[]) };
    entry.value = this.readRecords().catch((error) => {
      if (this.cache === entry) this.cache = null;
      throw error;
    });
    this.cache = entry;
    return entry.value;
  }

  clearCache() {
    this.cache = null;
  }

  private async readRecords() {
    if (!env.GAME_DELIVERY_ENABLED || !gfDatabaseService.isConfigured()) return toRecordEntries([]);
    return toRecordEntries(await gfDatabaseService.getBattlefieldRecords());
  }
}

export const rankingRecordsService = new RankingRecordsService();

export async function getPublicRecords() {
  try {
    return await rankingRecordsService.getRecords();
  } catch (error) {
    console.error("Falha ao carregar recordes do Hall da Fama", { code: (error as { code?: unknown })?.code });
    // A pagina continua estavel quando o banco do jogo estiver indisponivel.
    return toRecordEntries([]);
  }
}
