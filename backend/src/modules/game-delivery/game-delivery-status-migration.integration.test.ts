import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import test from "node:test";

import pg from "pg";

import { env } from "../../config/env.js";

const { Client } = pg;

test("migration aceita unknown_external_outcome em uma constraint PostgreSQL real", { timeout: 15_000 }, async () => {
  const client = new Client({ connectionString: env.DATABASE_URL });
  await client.connect();

  try {
    await client.query(`
      CREATE TEMP TABLE "game_deliveries" (
        "status" TEXT NOT NULL,
        CONSTRAINT "game_deliveries_status_check"
          CHECK ("status" IN ('pending', 'processing', 'delivered', 'failed', 'skipped'))
      );
      CREATE TEMP TABLE "idempotency_keys" (
        "scope" TEXT NOT NULL,
        CONSTRAINT "idempotency_keys_scope_check"
          CHECK ("scope" IN (
            'order_create', 'payment_webhook', 'reward_delivery', 'wallet_credit',
            'wallet_debit', 'reward_tier_claim', 'reward_cycle_progress',
            'battle_pass_premium_order_create'
          ))
      );
    `);

    const migration = await readFile(
      resolve("prisma/migrations/20260821010000_harden_game_delivery_integrity/migration.sql"),
      "utf8"
    );
    await client.query(migration);
    await client.query(`INSERT INTO "game_deliveries" ("status") VALUES ('unknown_external_outcome')`);
    await client.query(`INSERT INTO "idempotency_keys" ("scope") VALUES ('admin_game_action')`);

    const result = await client.query<{ status: string }>(`SELECT "status" FROM "game_deliveries"`);
    assert.equal(result.rows[0]?.status, "unknown_external_outcome");
  } finally {
    await client.end();
  }
});
