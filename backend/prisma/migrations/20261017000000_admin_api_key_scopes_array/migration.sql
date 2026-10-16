-- API keys passam a ter uma LISTA de scopes. Cada key existente vira uma lista com o
-- seu scope atual, inclusive "*", que continua aceito pelo middleware ate a key
-- expirar ou ser revogada. A emissao de novas keys com "*" e recusada na aplicacao.
ALTER TABLE "admin_api_keys" ADD COLUMN "scopes" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[];

UPDATE "admin_api_keys" SET "scopes" = ARRAY["scope"];

ALTER TABLE "admin_api_keys" ALTER COLUMN "scopes" DROP DEFAULT;
ALTER TABLE "admin_api_keys" ADD CONSTRAINT "admin_api_keys_scopes_not_empty"
  CHECK (cardinality("scopes") > 0);

ALTER TABLE "admin_api_keys" DROP COLUMN "scope";
