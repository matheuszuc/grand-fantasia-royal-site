import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { parse } from 'dotenv';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const configPath = join(root, '.env.test');
let configuration;
try {
  configuration = parse(readFileSync(configPath));
  const database = new URL(configuration.DATABASE_URL);
  if (!['postgres:', 'postgresql:'].includes(database.protocol) ||
      database.hostname !== '127.0.0.1' || database.port !== '55432' ||
      !decodeURIComponent(database.pathname).endsWith('_test') ||
      !decodeURIComponent(database.username).endsWith('_test') ||
      database.password === 'CHANGE_ME') {
    throw new Error('Use o PostgreSQL de teste em 127.0.0.1:55432, com banco e usuario terminados em _test e senha propria.');
  }
} catch (error) {
  console.error('Configure backend/.env.test a partir de .env.test.example antes de executar testes.', error.code ?? error.message);
  process.exit(1);
}

// Herda apenas variaveis do sistema operacional, nunca credenciais/configuracao da aplicacao.
const systemKeys = new Set(['path', 'systemroot', 'windir', 'comspec', 'pathext', 'temp', 'tmp', 'tmpdir', 'home', 'userprofile', 'appdata', 'localappdata', 'lang', 'lc_all']);
const isolatedEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) => systemKeys.has(key.toLowerCase())));
Object.assign(isolatedEnv, configuration, {
  // A suite existente exercita development; testes de seguranca selecionam producao explicitamente.
  NODE_ENV: 'development',
  DOTENV_CONFIG_PATH: configPath,
});

function testFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? testFiles(path) : entry.name.endsWith('.test.ts') ? [path] : [];
  }).sort();
}
const args = process.argv.includes('--migrate')
  ? ['node_modules/prisma/build/index.js', 'migrate', 'deploy']
  : ['--require', './scripts/node-test-bootstrap.cjs', '--import', 'tsx', '--test', '--test-concurrency=1', ...testFiles(join(root, 'src')).filter(path => !process.env.ROYAL_TEST_FILTER || path.replaceAll('\\', '/').includes(process.env.ROYAL_TEST_FILTER))];
const child = spawnSync(process.execPath, args, { cwd: root, env: isolatedEnv, stdio: 'inherit' });
if (child.error) console.error(child.error.message);
process.exitCode = child.status ?? 1;
