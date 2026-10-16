import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { setAvatarSchema } from "./profile.schemas.js";
import { profileService } from "./profile.service.js";

test("avatar aceita apenas as chaves do CAP 70 ou null", () => {
  assert.equal(setAvatarSchema.parse({ avatarKey: "rubi" }).avatarKey, "rubi");
  assert.equal(setAvatarSchema.parse({ avatarKey: null }).avatarKey, null);
  assert.throws(() => setAvatarSchema.parse({ avatarKey: "../../etc" }));
  assert.throws(() => setAvatarSchema.parse({}));
});

test("personagens: sem conta vinculada nao consulta o banco do jogo", async () => {
  const findMany = mock.method(profileService, "findLinkedLogins", async () => []);
  const query = mock.method(gfDatabaseService, "getCharacterProfilesByAccountLogins", async () => []);
  try {
    assert.deepEqual(await profileService.getCharacters("user-1"), { linked: false, available: true, characters: [] });
    assert.equal(query.mock.callCount(), 0);
  } finally {
    findMany.mock.restore();
    query.mock.restore();
  }
});

test("personagens: ordena por nivel, traduz a classe e sobrevive ao banco fora do ar", async () => {
  const findMany = mock.method(profileService, "findLinkedLogins", async () => ["conta1"]);
  const query = mock.method(gfDatabaseService, "getCharacterProfilesByAccountLogins", async () => [
    { id: 1, name: "Baixo", level: 40, classId: 7 },
    { id: 2, name: "Alto", level: 70, classId: null },
    { id: 3, name: "Misterio", level: 10, classId: 999 }
  ]);
  try {
    const result = await profileService.getCharacters("user-1");
    assert.deepEqual(result.characters.map((c) => c.name), ["Alto", "Baixo", "Misterio"]);
    assert.equal(result.characters[2]?.className, null);
    assert.equal(result.characters[1]?.className, "Ranger");
    assert.equal(result.characters[0]?.className, null);

    query.mock.mockImplementation(async () => { throw Object.assign(new Error("down"), { code: "ECONNREFUSED" }); });
    assert.deepEqual(await profileService.getCharacters("user-1"), { linked: true, available: false, characters: [] });
  } finally {
    findMany.mock.restore();
    query.mock.restore();
  }
});

test("avatares do ranking: so contas vinculadas e chaves validas", async () => {
  const accounts = mock.method(gfDatabaseService, "getAccountNamesByCharacterIds", async () => new Map([[10, "a"], [11, "b"], [12, "c"]]));
  const findMany = mock.method(profileService, "findAvatarsByLogins", async () => new Map<string, string | null>([["a", "sombra"], ["b", "invalido"]]));
  try {
    const avatars = await profileService.getAvatarsByCharacterIds([10, 11, 12]);
    assert.deepEqual([...avatars], [[10, "sombra"]]);
  } finally {
    accounts.mock.restore();
    findMany.mock.restore();
  }
});
