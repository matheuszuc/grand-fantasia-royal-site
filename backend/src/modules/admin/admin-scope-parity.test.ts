import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { adminApiKeyScopeSchema } from "./admin.schemas.js";

const srcRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const routeFiles = [
  "modules/battle-pass/admin-battle-pass.routes.ts",
  "modules/dashboard/dashboard.routes.ts",
  "modules/game-delivery/admin-game.routes.ts",
  "modules/integrations/admin-discord.routes.ts",
  "modules/orders/admin-orders.routes.ts",
  "modules/ranking/ranking.routes.ts",
  "modules/rewards/admin-rewards.routes.ts",
  "modules/security/security-report.routes.ts"
];

test("todo scope especifico exigido por rota administrativa pertence ao enum emitivel", () => {
  const scopes = routeFiles.flatMap((relativePath) => {
    const source = readFileSync(join(srcRoot, relativePath), "utf8");
    return [...source.matchAll(/requireAdminToolAuth\(\s*["']([^"']+)["']\s*\)/g)].map(
      (match) => match[1]!
    );
  });

  assert.ok(scopes.includes("orders_read"));
  assert.ok(scopes.length > 0);
  for (const scope of scopes) {
    assert.equal(adminApiKeyScopeSchema.safeParse(scope).success, true, `scope ausente: ${scope}`);
    assert.notEqual(scope, "*", "rotas devem declarar um scope especifico");
  }
});
