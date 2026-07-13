-- Fallback por e-mail para reCAPTCHA v3 com score na faixa intermediaria (Fase 2).
-- Quando o score fica entre RECAPTCHA_HARD_BLOCK_SCORE e RECAPTCHA_MIN_SCORE, em vez
-- de bloquear, o backend cria um challenge temporario e envia um codigo de 6 digitos
-- por e-mail. O codigo NUNCA e armazenado em texto puro: apenas o hash SHA-256
-- (code_hash). O token opaco do challenge tambem so vive como hash (challenge_token_hash,
-- unique). payload guarda o minimo para finalizar a acao original (login ou
-- registro) apos a validacao do codigo -- no registro guarda passwordHash
-- (Argon2id), nunca a senha em texto puro. O fluxo de migracao de conta e
-- intencionalmente excluido do fallback (quebraria a atualizacao atomica da
-- senha no banco legado do jogo), entao apenas login e registro usam esta tabela.

CREATE TABLE "recaptcha_fallback_challenges" (
    "id" UUID NOT NULL,
    "challenge_token_hash" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "score" DOUBLE PRECISION,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "expires_at" TIMESTAMP(3) NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "ip_hash" TEXT,
    "user_agent_hash" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "recaptcha_fallback_challenges_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "recaptcha_fallback_challenges_challenge_token_hash_key" ON "recaptcha_fallback_challenges"("challenge_token_hash");
CREATE INDEX "recaptcha_fallback_challenges_email_created_at_idx" ON "recaptcha_fallback_challenges"("email", "created_at");
CREATE INDEX "recaptcha_fallback_challenges_expires_at_idx" ON "recaptcha_fallback_challenges"("expires_at");
