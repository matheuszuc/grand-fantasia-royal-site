import { prisma } from "../src/database/prisma.js";
import { normalizeEmail } from "../src/utils/normalize-email.js";

async function main() {
  const email = process.argv[2];

  if (!email) {
    throw new Error("Usage: npm run reward-operator:promote -- email@example.com");
  }

  const emailNormalized = normalizeEmail(email);
  const existing = await prisma.user.findUnique({ where: { emailNormalized } });

  if (!existing) {
    throw new Error("User not found.");
  }
  if (existing.role === "ADMIN") {
    throw new Error("Refusing to replace ADMIN role with REWARD_OPERATOR.");
  }

  const user = await prisma.user.update({
    where: { emailNormalized },
    data: { role: "REWARD_OPERATOR" },
    select: { id: true, email: true, role: true }
  });

  console.log(`User ${user.email} promoted to ${user.role}.`);
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
