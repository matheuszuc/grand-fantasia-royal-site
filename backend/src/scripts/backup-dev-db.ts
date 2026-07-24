import { mkdirSync } from "node:fs";
import { spawn } from "node:child_process";
import { resolve } from "node:path";

import "dotenv/config";

function getTimestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

function getDatabaseUrl() {
  const value = process.env.DATABASE_URL;

  if (!value) {
    throw new Error("DATABASE_URL nao configurada.");
  }

  return value;
}

async function main() {
  const databaseUrl = getDatabaseUrl();
  const databaseName = new URL(databaseUrl).pathname.replace(/^\//, "") || "database";
  const backupDir = resolve(process.cwd(), "backups");
  const outputPath = resolve(backupDir, `${databaseName}-${getTimestamp()}.dump`);

  mkdirSync(backupDir, { recursive: true });

  const pgDump = spawn("pg_dump", ["--format=custom", "--file", outputPath, databaseUrl], {
    stdio: "inherit",
    shell: false
  });

  const exitCode = await new Promise<number | null>((resolveExit) => {
    pgDump.on("close", resolveExit);
  });

  if (exitCode !== 0) {
    throw new Error(`pg_dump falhou com codigo ${exitCode}. Verifique se pg_dump esta no PATH.`);
  }

  console.info("Backup criado:", outputPath);
}

main().catch((error) => {
  console.error("Falha ao criar backup:", error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
