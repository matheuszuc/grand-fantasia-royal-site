import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import type { DiscordProfile } from "./discord.schemas.js";
import {
  DiscordIntegrationService,
  type DiscordIntegrationRepository,
  type DiscordOAuthConfig
} from "./discord.service.js";

const config: DiscordOAuthConfig = {
  clientId: "client-id",
  clientSecret: "client-secret",
  redirectUri: "http://localhost:3333/api/integrations/discord/callback"
};
const profile: DiscordProfile = {
  id: "123456789012345678",
  username: "royal_player",
  global_name: "Royal Player",
  avatar: "avatar_hash"
};

type RecordValue = Awaited<ReturnType<DiscordIntegrationRepository["findByUserId"]>>;

function createRepository(initialDiscordUserId: string | null = null) {
  let record: NonNullable<RecordValue> = {
    id: "site-user-1",
    discordUserId: initialDiscordUserId,
    discordUsername: initialDiscordUserId ? "royal_player" : null,
    discordGlobalName: initialDiscordUserId ? "Royal Player" : null,
    discordAvatar: initialDiscordUserId ? "avatar_hash" : null,
    discordLinkedAt: initialDiscordUserId ? new Date("2026-07-15T12:00:00Z") : null
  };
  let ownerId: string | null = initialDiscordUserId ? record.id : null;

  const repository: DiscordIntegrationRepository = {
    async findByUserId(userId) {
      return userId === record.id ? record : null;
    },
    async findOwnerByDiscordUserId(discordUserId) {
      return ownerId && discordUserId === profile.id ? { id: ownerId } : null;
    },
    async link(_userId, nextProfile) {
      record = {
        ...record,
        discordUserId: nextProfile.id,
        discordUsername: nextProfile.username,
        discordGlobalName: nextProfile.global_name,
        discordAvatar: nextProfile.avatar,
        discordLinkedAt: new Date()
      };
      ownerId = record.id;
      return record;
    },
    async disconnect() {
      record = {
        ...record,
        discordUserId: null,
        discordUsername: null,
        discordGlobalName: null,
        discordAvatar: null,
        discordLinkedAt: null
      };
      ownerId = null;
      return record;
    }
  };

  return { repository, setOwnerId: (value: string | null) => (ownerId = value) };
}

test("authorization URL requests only the identify scope", () => {
  const { repository } = createRepository();
  const service = new DiscordIntegrationService(repository, fetch, () => config);
  const url = new URL(service.buildAuthorizationUrl("secure-state"));

  assert.equal(url.origin, "https://discord.com");
  assert.equal(url.searchParams.get("scope"), "identify");
  assert.equal(url.searchParams.get("response_type"), "code");
  assert.equal(url.searchParams.get("redirect_uri"), config.redirectUri);
});

test("code exchange fetches the Discord profile without persisting the token", async () => {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchMock: typeof fetch = async (input, init) => {
    calls.push({ url: String(input), init });

    if (calls.length === 1) {
      return new Response(JSON.stringify({ access_token: "temporary-token", token_type: "Bearer" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      });
    }

    return new Response(JSON.stringify(profile), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };
  const { repository } = createRepository();
  const service = new DiscordIntegrationService(repository, fetchMock, () => config);

  assert.deepEqual(await service.exchangeCode("oauth-code"), profile);
  assert.equal(calls.length, 2);
  assert.ok(calls[0]?.init?.signal instanceof AbortSignal);
  assert.ok(calls[1]?.init?.signal instanceof AbortSignal);
  assert.equal(new Headers(calls[1]?.init?.headers).get("Authorization"), "Bearer temporary-token");
});

test("timeout do Discord vira erro seguro sem detalhes tecnicos", async () => {
  const fetchMock: typeof fetch = async (_input, init) => {
    await new Promise<void>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
    throw new Error("unreachable");
  };
  const { repository } = createRepository();
  const service = new DiscordIntegrationService(repository, fetchMock, () => config, () => 5);

  await assert.rejects(
    service.exchangeCode("oauth-code"),
    (error) =>
      error instanceof AppError &&
      error.statusCode === 503 &&
      error.code === "DISCORD_OAUTH_FAILED" &&
      !error.message.toLowerCase().includes("timeout")
  );
});

test("link, reconnect and disconnect keep one Discord per site user", async () => {
  const { repository } = createRepository();
  const service = new DiscordIntegrationService(repository, fetch, () => config);

  assert.equal((await service.link("site-user-1", profile)).linked, true);
  assert.equal((await service.link("site-user-1", profile)).account?.id, profile.id);
  assert.equal((await service.disconnect("site-user-1")).linked, false);
});

test("a Discord linked to another user is rejected", async () => {
  const { repository, setOwnerId } = createRepository();
  setOwnerId("site-user-2");
  const service = new DiscordIntegrationService(repository, fetch, () => config);

  await assert.rejects(
    service.link("site-user-1", profile),
    (error) =>
      error instanceof AppError &&
      error.code === "DISCORD_ALREADY_LINKED" &&
      error.message === "Este Discord ja esta conectado a outra conta do site."
  );
});

test("reconnect cannot overwrite an existing link with another Discord", async () => {
  const { repository } = createRepository(profile.id);
  const service = new DiscordIntegrationService(repository, fetch, () => config);

  await assert.rejects(
    service.link("site-user-1", { ...profile, id: "999999999999999999" }),
    (error) => error instanceof AppError && error.code === "DISCORD_RECONNECT_MISMATCH"
  );
});
