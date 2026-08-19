import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, extname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

import { adminApiKeyScopeSchema } from "./admin.schemas.js";

// O teste roda tanto pelo tsx (src/*.ts) quanto apos o tsc (dist/*.js). Usa a
// extensao do proprio modulo para apontar para as rotas no mesmo artefato.
const testFilePath = fileURLToPath(import.meta.url);
const routeExtension = extname(testFilePath);
const routesRoot = join(dirname(testFilePath), "..", "..");
const routeFiles = [
  "modules/battle-pass/admin-battle-pass.routes",
  "modules/dashboard/dashboard.routes",
  "modules/game-delivery/admin-game.routes",
  "modules/integrations/admin-discord.routes",
  "modules/orders/admin-orders.routes",
  "modules/ranking/ranking.routes",
  "modules/rewards/admin-rewards.routes",
  "modules/security/security-report.routes"
];

test("todo scope especifico exigido por rota administrativa pertence ao enum emitivel", () => {
  const scopes = routeFiles.flatMap((relativePath) => {
    const source = readFileSync(join(routesRoot, `${relativePath}${routeExtension}`), "utf8");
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
