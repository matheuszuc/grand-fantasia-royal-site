import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("login bloqueado e suspenso executam verificacao dummy Argon2id", async () => {
  const source = await readFile(new URL("../auth/auth.service.ts", import.meta.url), "utf8");
  const locked = source.slice(source.indexOf("if (isAccountLocked(user) && !lockBypassedByKnownIp)"), source.indexOf("if (isBlockedUserStatus(user.status))"));
  const blocked = source.slice(source.indexOf("if (isBlockedUserStatus(user.status))"), source.indexOf("const passwordMatches"));
  assert.match(locked, /verifyLoginPassword\(undefined, parsedInput\.password\)/);
  assert.match(blocked, /verifyLoginPassword\(undefined, parsedInput\.password\)/);
});
