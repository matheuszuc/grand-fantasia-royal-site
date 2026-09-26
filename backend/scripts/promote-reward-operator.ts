import { fileURLToPath } from "node:url";
import { resolve } from "node:path";

import { prisma } from "../src/database/prisma.js";
import { normalizeEmail } from "../src/utils/normalize-email.js";

export async function promoteRewardOperator(email: string, db: Pick<typeof prisma, "user"> = prisma) {
  const emailNormalized = normalizeEmail(email);
  const user = await db.user.findUnique({
    where: { emailNormalized },
    select: { id: true, role: true, status: true }
  });
  if (!user) throw new Error("Conta nao encontrada.");
  if (user.role === "ADMIN") throw new Error("Conta ADMIN nao pode ser alterada por este script.");
  if (user.role === "REWARD_OPERATOR") return "already_operator" as const;
  if (user.role !== "USER" || user.status !== "active") {
    throw new Error("Somente contas USER ativas podem ser promovidas.");
  }
  const result = await db.user.updateMany({
    where: { id: user.id, role: "USER", status: "active" },
    data: { role: "REWARD_OPERATOR" }
  });
  if (result.count !== 1) {
    const current = await db.user.findUnique({ where: { id: user.id }, select: { role: true } });
    if (current?.role === "REWARD_OPERATOR") return "already_operator" as const;
    throw new Error("A conta mudou durante a promocao; nenhuma role foi alterada.");
  }
  return "promoted" as const;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const email = process.argv[2];
  if (!email) throw new Error("Usage: npm run reward-operator:promote -- email@example.com");
  promoteRewardOperator(email).then((result) => {
    console.log(result === "promoted" ? "Conta promovida para REWARD_OPERATOR." : "Conta ja possui role REWARD_OPERATOR.");
  }).catch((error) => {
    console.error(error instanceof Error ? error.message : "Falha na promocao.");
    process.exitCode = 1;
  }).finally(async () => prisma.$disconnect());
}
