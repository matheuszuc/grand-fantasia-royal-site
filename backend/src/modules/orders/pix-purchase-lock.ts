import pg from "pg";
import { env } from "../../config/env.js";

// Session advisory lock: serializes all app instances without holding a SQL
// transaction across the Woovi request. Hash collisions only serialize more keys.
const pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 20, allowExitOnIdle: true });

export async function withPixPurchaseLock<T>(key: string, run: () => Promise<T>): Promise<T> {
  const client = await pool.connect();
  let locked = false;
  let broken = false;
  try {
    await client.query("SELECT pg_advisory_lock(hashtext('royal_pix_purchase'), hashtext($1))", [key]);
    locked = true;
    return await run();
  } finally {
    if (locked) {
      try { await client.query("SELECT pg_advisory_unlock(hashtext('royal_pix_purchase'), hashtext($1))", [key]); }
      catch { broken = true; }
    }
    client.release(broken);
  }
}
