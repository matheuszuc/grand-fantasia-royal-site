// Importado ANTES de config/env.ts de proposito: e o cenario que vazava backend/.env.
import "@prisma/client";

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";

import { parse } from "dotenv";

const backendRoot = process.cwd();
const bootstrap = join(backendRoot, "scripts", "node-test-bootstrap.cjs");

test("o processo de teste nao enxerga backend/.env", () => {
  assert.equal(existsSync(join(backendRoot, ".env")), false);
});

test("importar @prisma/client antes do env nao injeta variaveis de backend/.env", () => {
  const productionFile = join(backendRoot, ".env");
  let productionKeys: string[] = [];
  try {
    productionKeys = Object.keys(parse(readFileSync(productionFile)));
  } catch {
    return; // sem backend/.env local nao ha o que vazar
  }
  const testKeys = new Set(Object.keys(parse(readFileSync(join(backendRoot, ".env.test")))));
  const leaked = productionKeys.filter((key) => !testKeys.has(key) && process.env[key] !== undefined && key !== "NODE_ENV");
  assert.deepEqual(leaked, []);
});

test("DATABASE_URL dos testes aponta para 127.0.0.1:55432", () => {
  const url = new URL(process.env.DATABASE_URL ?? "");
  assert.equal(`${url.hostname}:${url.port}`, "127.0.0.1:55432");
});

test("o bootstrap aborta imediatamente se DATABASE_URL apontar para outro host ou porta", () => {
  for (const databaseUrl of [
    "postgresql://gfroyal_test:x@127.0.0.1:5432/gfroyal_test",
    "postgresql://gfroyal_test:x@db.example.com:55432/gfroyal_test"
  ]) {
    const child = spawnSync(process.execPath, ["--require", bootstrap, "-e", "console.log('nao deveria rodar')"], {
      cwd: backendRoot,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      encoding: "utf8"
    });
    assert.equal(child.status, 1);
    assert.match(child.stderr, /127\.0\.0\.1:55432/);
    assert.doesNotMatch(child.stdout, /nao deveria rodar/);
  }
});
