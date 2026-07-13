-- API keys dedicadas para a ferramenta administrativa externa (Electron). O segredo
-- NUNCA e armazenado em texto puro: apenas o hash SHA-256 (key_hash, unique) e um
-- prefixo nao-secreto (key_prefix) para identificacao na listagem. Revogacao sem
-- deploy via revoked_at. scope limita a key a um conjunto de rotas (ex: "reward_scale",
-- "user_management" ou "*" para acesso total).

CREATE TABLE "admin_api_keys" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "label" TEXT NOT NULL,
    "key_hash" TEXT NOT NULL,
    "key_prefix" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "last_used_at" TIMESTAMP(3),
    "created_by_user_id" UUID NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revoked_at" TIMESTAMP(3),
    "revoked_reason" TEXT,

    CONSTRAINT "admin_api_keys_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "admin_api_keys_key_hash_key" ON "admin_api_keys"("key_hash");
CREATE INDEX "admin_api_keys_user_id_idx" ON "admin_api_keys"("user_id");
CREATE INDEX "admin_api_keys_revoked_at_idx" ON "admin_api_keys"("revoked_at");

ALTER TABLE "admin_api_keys" ADD CONSTRAINT "admin_api_keys_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "admin_api_keys" ADD CONSTRAINT "admin_api_keys_created_by_user_id_fkey" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
