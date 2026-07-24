CREATE TABLE "daily_login_game_events" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "source" TEXT NOT NULL DEFAULT 'GAME_HTTP',
  "account_name" TEXT NOT NULL,
  "character_id" INTEGER,
  "character_name" TEXT,
  "world_id" INTEGER,
  "zone_id" INTEGER,
  "entered_at" TIMESTAMP(3) NOT NULL,
  "event_date_brasilia" DATE NOT NULL,
  "source_reference" TEXT NOT NULL,
  "status" TEXT NOT NULL,
  "result" TEXT,
  "processed_at" TIMESTAMP(3),
  "user_id" UUID,
  "daily_login_cycle_id" UUID,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "daily_login_game_events_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_login_game_events_source_check" CHECK ("source" IN ('GAME_HTTP')),
  CONSTRAINT "daily_login_game_events_status_check" CHECK ("status" IN ('received', 'processed', 'ignored')),
  CONSTRAINT "daily_login_game_events_result_check" CHECK (
    "result" IS NULL OR "result" IN (
      'VISIT_REGISTERED',
      'ALREADY_REGISTERED_TODAY',
      'USER_NOT_LINKED',
      'CYCLE_COMPLETED',
      'INVALID_EVENT'
    )
  )
);

CREATE UNIQUE INDEX "daily_login_game_events_source_source_reference_key"
  ON "daily_login_game_events"("source", "source_reference");

CREATE UNIQUE INDEX "daily_login_game_events_user_id_event_date_brasilia_key"
  ON "daily_login_game_events"("user_id", "event_date_brasilia");

CREATE INDEX "daily_login_game_events_account_name_entered_at_idx"
  ON "daily_login_game_events"("account_name", "entered_at");

CREATE INDEX "daily_login_game_events_status_created_at_idx"
  ON "daily_login_game_events"("status", "created_at");

CREATE INDEX "daily_login_game_events_result_created_at_idx"
  ON "daily_login_game_events"("result", "created_at");

CREATE INDEX "daily_login_game_events_event_date_brasilia_idx"
  ON "daily_login_game_events"("event_date_brasilia");

ALTER TABLE "daily_login_game_events"
  ADD CONSTRAINT "daily_login_game_events_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
