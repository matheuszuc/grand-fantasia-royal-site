CREATE TABLE "pending_game_accounts" (
  "user_id" UUID NOT NULL,
  "game_login" TEXT NOT NULL,
  "encrypted_password_hash" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "pending_game_accounts_pkey" PRIMARY KEY ("user_id"),
  CONSTRAINT "pending_game_accounts_user_id_fkey"
    FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "pending_game_accounts_game_login_key"
  ON "pending_game_accounts"("game_login");
