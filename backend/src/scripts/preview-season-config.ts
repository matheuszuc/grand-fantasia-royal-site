// Previa SOMENTE LEITURA da troca de temporada (Escala + Loja de Royal Coin).
// Nao aplica nada: quem aplica e a migration
// 20261019000000_season_reward_scale_and_store_packages, via `prisma migrate deploy`.
// Uso (antes do deploy): npm run season:preview -- --dry-run
import {
  SEASON_RETIRED_PACKAGE_CODES,
  SEASON_REWARD_CONTENTS,
  SEASON_REWARD_RANKS,
  SEASON_STORE_PACKAGES
} from "../modules/rewards/season-config.js";

if (!process.argv.includes("--dry-run")) {
  console.error("Este script e somente leitura e exige --dry-run. As mudancas sao aplicadas pela migration no deploy.");
  process.exit(1);
}

// Import dinamico: o --dry-run e conferido antes de carregar env/conexao.
const { prisma } = await import("../database/prisma.js");

function formatContents(contents: ReadonlyArray<readonly [number, number, string?]>) {
  return contents.map(([itemId, quantity, label]) => (label ? `"${label}"x${quantity}` : `${itemId}x${quantity}`)).join(" ");
}

async function main() {
  await prisma.$transaction(async (tx) => {
    await tx.$executeRawUnsafe("SET TRANSACTION READ ONLY");

    const tiers = await tx.rewardTier.findMany({
      where: { code: { in: SEASON_REWARD_RANKS.map((rank) => rank.rankKey) } },
      include: {
        options: { where: { optionKey: "A" }, include: { contents: { orderBy: { displayOrder: "asc" } } } }
      }
    });
    const tiersByCode = new Map(tiers.map((tier) => [tier.code, tier]));

    console.info("\n=== ESCALA (antes -> depois) ===");
    for (const rank of SEASON_REWARD_RANKS) {
      const tier = tiersByCode.get(rank.rankKey);
      const option = tier?.options[0];
      const before = tier
        ? `${tier.requiredUpTotal} pts, caixa ${option?.boxItemId ?? "-"}${tier.isActive ? "" : " (inativo)"}`
        : "(nao existe)";
      console.info(`${rank.label}: ${before} -> ${rank.requiredPoints} pts, caixa ${rank.defaultBoxItemId}`);
      console.info(`  conteudo antes : ${option ? formatContents(option.contents.map((c) => [c.itemId, c.quantity, c.label ?? undefined] as const)) : "-"}`);
      console.info(`  conteudo depois: ${formatContents(SEASON_REWARD_CONTENTS[rank.rankKey] ?? [])}`);
    }

    const packages = await tx.storePackage.findMany({ orderBy: [{ displayOrder: "asc" }, { upAmount: "asc" }] });
    const packagesByCode = new Map(packages.map((pkg) => [pkg.code, pkg]));

    console.info("\n=== LOJA (antes -> depois) ===");
    for (const target of SEASON_STORE_PACKAGES) {
      const current = packagesByCode.get(target.code);
      const before = current
        ? `${current.upAmount} RC (bonus ${current.bonusAmount}) R$ ${(current.priceCents / 100).toFixed(2)}${current.isActive ? "" : " (inativo)"}`
        : "(novo)";
      console.info(`${target.code}: ${before} -> ${target.upAmount} RC (bonus ${target.bonusAmount}) R$ ${(target.priceCents / 100).toFixed(2)} ativo`);
    }
    for (const code of SEASON_RETIRED_PACKAGE_CODES) {
      const current = packagesByCode.get(code);
      console.info(`${code}: ${current ? (current.isActive ? "ativo" : "inativo") : "(nao existe)"} -> inativo (mantido no banco)`);
    }
    const untouched = packages.filter((pkg) =>
      !SEASON_STORE_PACKAGES.some((target) => target.code === pkg.code) &&
      !(SEASON_RETIRED_PACKAGE_CODES as readonly string[]).includes(pkg.code));
    for (const pkg of untouched) console.info(`${pkg.code}: nao e alterado pela migration (${pkg.isActive ? "ativo" : "inativo"})`);

    const pending = await tx.order.groupBy({
      by: ["packageCode"],
      where: { packageCode: { in: [...SEASON_RETIRED_PACKAGE_CODES] }, status: "pending_payment" },
      _count: { _all: true },
      _sum: { rewardAmount: true, amountCents: true }
    });
    console.info("\n=== PEDIDOS PENDENTES EM PACOTES RETIRADOS (honrados pelo valor gravado no pedido) ===");
    if (pending.length === 0) console.info("nenhum");
    for (const row of pending) {
      console.info(`${row.packageCode}: ${row._count._all} pedido(s), ${row._sum.rewardAmount ?? 0} RC, R$ ${((row._sum.amountCents ?? 0) / 100).toFixed(2)}`);
    }

    // A allowlist de entrega aceita so caixas da Escala ativa: caixa antiga ainda na fila
    // seria recusada depois da migration. Esvazie (processe) esta fila antes do deploy.
    const newBoxIds = SEASON_REWARD_RANKS.map((rank) => rank.defaultBoxItemId);
    const queuedOldBoxes = await tx.gameDelivery.groupBy({
      by: ["status", "itemId"],
      where: { type: "REWARD_BOX", status: { notIn: ["delivered", "cancelled"] }, itemId: { notIn: newBoxIds } },
      _count: { _all: true }
    });
    console.info("\n=== ENTREGAS DE CAIXA ANTIGA AINDA NA FILA (processar antes do deploy) ===");
    if (queuedOldBoxes.length === 0) console.info("nenhuma");
    for (const row of queuedOldBoxes) console.warn(`status ${row.status}, item ${row.itemId}: ${row._count._all}`);

    const referencedIds = [
      ...SEASON_REWARD_RANKS.map((rank) => rank.defaultBoxItemId),
      ...Object.values(SEASON_REWARD_CONTENTS).flatMap((contents) => contents.filter(([itemId]) => itemId > 0).map(([itemId]) => itemId))
    ];
    const uniqueIds = [...new Set(referencedIds)];
    const found = new Set((await tx.item.findMany({ where: { id: { in: uniqueIds } }, select: { id: true } })).map((item) => item.id));
    const missing = uniqueIds.filter((id) => !found.has(id));
    const missingBoxes = SEASON_REWARD_RANKS.filter((rank) => !found.has(rank.defaultBoxItemId));
    console.info("\n=== ITENS AUSENTES NA TABELA items ===");
    console.info(missing.length === 0 ? "nenhum" : missing.join(", "));
    if (missingBoxes.length > 0) {
      console.warn(`ATENCAO: caixas de entrega ausentes: ${missingBoxes.map((rank) => rank.defaultBoxItemId).join(", ")}`);
    }
  });
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
