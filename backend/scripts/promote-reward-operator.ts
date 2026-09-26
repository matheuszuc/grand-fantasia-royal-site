import { prisma } from "../src/database/prisma.js";
import { normalizeEmail } from "../src/utils/normalize-email.js";

async function main() {
  const email = process.argv[2];
  if (!email) throw new Error("Usage: npm run reward-operator:promote -- email@example.com");
  const emailNormalized = normalizeEmail(email);
  const result = await prisma.user.updateMany({
    where: { emailNormalized, role: "USER", status: "active" },
    data: { role: "REWARD_OPERATOR" }
  });
  if (result.count !== 1) {
    throw new Error("Conta ativa USER nao encontrada. ADMIN e outras roles nao sao alteradas.");
  }
  console.log(`Reward operator promoted: ${emailNormalized}`);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}).finally(async () => prisma.$disconnect());
