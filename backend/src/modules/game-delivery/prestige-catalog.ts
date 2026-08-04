// Catalogo de tipos de fama/prestigio (gf_gs.prestige.prestige_id) — fonte UNICA da verdade.
// Alimenta tres consumidores para nao duplicar a lista: (1) a whitelist de validacao do
// adjustPrestigeBodySchema (anti-typo, rejeita id fora da lista), (2) o nome exibido na
// resposta/auditoria do ajuste, e (3) o endpoint GET /admin/game/prestige-types, que a
// ferramenta desktop consome para montar o dropdown sem recodificar esta lista no Electron.
// Mapeamento fornecido pelo produto; qualquer alteracao de nome/id acontece SO aqui.

export type PrestigeType = { id: number; name: string };
export type PrestigeCategory = { category: string; types: PrestigeType[] };

export const PRESTIGE_CATALOG: PrestigeCategory[] = [
  {
    category: "Cidades",
    types: [
      { id: 1, name: "Kaslow" },
      { id: 2, name: "Ilya" },
      { id: 3, name: "Jale" },
      { id: 4, name: "Elsaland" },
      { id: 200, name: "Santa Kaslow" },
      { id: 201, name: "Vingança de Ilya" },
      { id: 202, name: "Mercenários de Jale" },
      { id: 203, name: "Associação de Gás Kaslow" },
      { id: 204, name: "Associação de Arte Jale" }
    ]
  },
  {
    category: "Comércios",
    types: [
      { id: 5, name: "Quatro Mares" },
      { id: 6, name: "Coco Vermelho" },
      { id: 7, name: "Angoniela" },
      { id: 11, name: "Livros de Quill" },
      { id: 20, name: "Guardião de Saphael (GvG)" }
    ]
  },
  {
    category: "Sprite Rep",
    types: [
      { id: 12, name: "Mineração Jale" },
      { id: 13, name: "Coleta Ilya" },
      { id: 14, name: "Caça Kaslow" },
      { id: 17, name: "Sprite Sombrio" },
      { id: 21, name: "Mensageiro Sprite" },
      { id: 15, name: "Caçadores de Demônios" }
    ]
  },
  {
    category: "Combate",
    types: [
      { id: 100, name: "Classe" },
      { id: 16, name: "PvP (Coração de Saphael)" },
      { id: 18, name: "GvG" },
      { id: 19, name: "Clube PK" }
    ]
  },
  {
    category: "Alteres",
    types: [
      { id: 22, name: "Bodor" },
      { id: 23, name: "Alice" },
      { id: 24, name: "Ronto" },
      { id: 25, name: "Smulca" },
      { id: 26, name: "Ewan" },
      { id: 27, name: "Bahado" },
      { id: 28, name: "Quill" },
      { id: 29, name: "Mosunk" },
      { id: 30, name: "Juno" },
      { id: 31, name: "Siropas" },
      { id: 32, name: "Congelado/Ilyana" },
      { id: 33, name: "Ginny" }
    ]
  }
];

// Mapa id -> nome, derivado do catalogo. Base da whitelist e da rotulagem.
const prestigeIdToName = new Map<number, string>();
for (const category of PRESTIGE_CATALOG) {
  for (const type of category.types) {
    prestigeIdToName.set(type.id, type.name);
  }
}

// Conjunto de prestige_id validos (whitelist do schema). Rejeita qualquer id fora da lista.
export const PRESTIGE_ID_SET: ReadonlySet<number> = new Set(prestigeIdToName.keys());

// Nome amigavel de um prestige_id, ou undefined se fora do catalogo.
export function getPrestigeName(id: number): string | undefined {
  return prestigeIdToName.get(id);
}
