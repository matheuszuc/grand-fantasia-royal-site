// Pre-carregado (--require) em todo processo de teste, ANTES de qualquer import da suite.
const fs = require("node:fs");
const path = require("node:path");

// TSX uses process.geteuid() when available and otherwise calls os.userInfo().
// Some locked-down Windows service accounts make os.userInfo() fail before tests load.
// Supplying the Unix-compatible accessor avoids that host-only failure.
if (process.platform === "win32" && typeof process.geteuid !== "function") {
  process.geteuid = () => 0;
}

const backendRoot = path.resolve(__dirname, "..");
const testEnvPath = path.join(backendRoot, ".env.test");
const REQUIRED_DB_HOST = "127.0.0.1";
const REQUIRED_DB_PORT = "55432";

function fail(message) {
  console.error(`[test-bootstrap] ${message}`);
  process.exit(1);
}

// 1) .env.test e a unica fonte de configuracao dos testes. Carregado aqui, antes de
// config/env.ts e de @prisma/client, sem sobrescrever o que o runner ja passou.
// Um caminho inexistente e permitido (testes de startup simulam producao sem arquivo);
// apontar para qualquer outro arquivo real, como backend/.env, nao.
const configuredEnvPath = path.resolve(process.env.DOTENV_CONFIG_PATH ?? "");
if (configuredEnvPath !== testEnvPath && fs.existsSync(configuredEnvPath)) {
  fail(`DOTENV_CONFIG_PATH deve ser ${testEnvPath}. Rode os testes com "npm test".`);
}
require("dotenv").config({ path: testEnvPath, quiet: true });

// 2) O @prisma/client carrega sozinho backend/.env (que na maquina local pode ser o de
// producao) quando importado antes de config/env.ts. Ele so le o arquivo se existsSync
// retornar true, entao o escondemos do processo de teste. Nenhum outro arquivo e afetado.
const hiddenEnvFiles = new Set([path.join(backendRoot, ".env"), path.join(backendRoot, "prisma", ".env")]
  .map((file) => path.resolve(file).toLowerCase()));
const originalExistsSync = fs.existsSync;
fs.existsSync = function existsSyncWithoutProductionEnv(target) {
  if (typeof target === "string" && hiddenEnvFiles.has(path.resolve(target).toLowerCase())) return false;
  return originalExistsSync.apply(this, arguments);
};

// 3) Falha imediata se o banco nao for o Postgres local de teste.
let database;
try {
  database = new URL(process.env.DATABASE_URL ?? "");
} catch {
  fail("DATABASE_URL ausente ou invalida no .env.test.");
}
if (database.hostname !== REQUIRED_DB_HOST || database.port !== REQUIRED_DB_PORT) {
  fail(`DATABASE_URL deve apontar para ${REQUIRED_DB_HOST}:${REQUIRED_DB_PORT} (recebido ${database.hostname}:${database.port || "padrao"}).`);
}
