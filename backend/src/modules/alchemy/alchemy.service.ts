import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";

export const ALCHEMY_SEARCH_LIMIT = 20;

export type AlchemyItemResult = { id: number; name: string; iconUrl: string | null };

type ItemRow = { id: number; name: string; icon_name: string | null };

// Mesmo formato de icone usado por Passe de Batalha e Login Diario.
function itemIconUrl(iconName: string | null | undefined) {
  return iconName ? `/icons/${iconName}.png` : null;
}

// Curingas do ILIKE digitados pelo jogador sao tratados como texto literal.
function escapeLike(value: string) {
  return value.replace(/[\%_]/g, (char) => `\${char}`);
}

export const alchemyService = {
  // Busca somente leitura na mesma tabela `items` da wiki. Retorna apenas id, nome e
  // icone, com limite fixo: nao expoe o catalogo completo nem campos internos.
  async searchItems(query: string): Promise<AlchemyItemResult[]> {
    const term = query.trim();
    const numericId = /^\d{1,9}$/.test(term) ? Number.parseInt(term, 10) : null;
    const like = `%${escapeLike(term)}%`;
    const where = numericId !== null
      ? Prisma.sql`("id" = ${numericId} OR "name" ILIKE ${like})`
      : Prisma.sql`"name" ILIKE ${like}`;
    const rows = await prisma.$queryRaw<ItemRow[]>`
      SELECT "id", "name", "icon_name"
      FROM "items"
      WHERE ${where}
      ORDER BY ("id" = ${numericId ?? -1}) DESC, ("name" ILIKE ${`${escapeLike(term)}%`}) DESC, "name" ASC, "id" ASC
      LIMIT ${ALCHEMY_SEARCH_LIMIT}
    `;
    return rows.map((row) => ({ id: row.id, name: row.name, iconUrl: itemIconUrl(row.icon_name) }));
  }
};
