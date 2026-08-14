CREATE TABLE "invitation_codes" (
  "id" UUID NOT NULL,
  "inviter_user_id" UUID NOT NULL,
  "code" VARCHAR(64) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "invitation_codes_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invitations" (
  "id" UUID NOT NULL,
  "invitation_code_id" UUID NOT NULL,
  "inviter_user_id" UUID NOT NULL,
  "invited_user_id" UUID NOT NULL,
  "current_streak" INTEGER NOT NULL DEFAULT 0,
  "last_activity_date" DATE,
  "validated_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "invitations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invitation_activity_snapshots" (
  "id" UUID NOT NULL,
  "invitation_id" UUID NOT NULL,
  "activity_date" DATE NOT NULL,
  "total_xp" BIGINT NOT NULL,
  "total_gold" BIGINT NOT NULL,
  "character_name" TEXT,
  "mission_completed" BOOLEAN NOT NULL DEFAULT false,
  "active" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invitation_activity_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "invitation_mission_events" (
  "id" UUID NOT NULL,
  "invitation_id" UUID NOT NULL,
  "source_reference" TEXT NOT NULL,
  "activity_date" DATE NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "invitation_mission_events_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "invitation_codes_inviter_user_id_key" ON "invitation_codes"("inviter_user_id");
CREATE UNIQUE INDEX "invitation_codes_code_key" ON "invitation_codes"("code");
CREATE UNIQUE INDEX "invitations_invited_user_id_key" ON "invitations"("invited_user_id");
CREATE INDEX "invitations_inviter_user_id_created_at_idx" ON "invitations"("inviter_user_id", "created_at");
CREATE INDEX "invitations_validated_at_idx" ON "invitations"("validated_at");
CREATE UNIQUE INDEX "invitation_activity_snapshots_invitation_id_activity_date_key" ON "invitation_activity_snapshots"("invitation_id", "activity_date");
CREATE INDEX "invitation_activity_snapshots_activity_date_idx" ON "invitation_activity_snapshots"("activity_date");
CREATE UNIQUE INDEX "invitation_mission_events_source_reference_key" ON "invitation_mission_events"("source_reference");
CREATE INDEX "invitation_mission_events_invitation_id_activity_date_idx" ON "invitation_mission_events"("invitation_id", "activity_date");

ALTER TABLE "invitation_codes" ADD CONSTRAINT "invitation_codes_inviter_user_id_fkey" FOREIGN KEY ("inviter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invitation_code_id_fkey" FOREIGN KEY ("invitation_code_id") REFERENCES "invitation_codes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_inviter_user_id_fkey" FOREIGN KEY ("inviter_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_invited_user_id_fkey" FOREIGN KEY ("invited_user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "invitation_activity_snapshots" ADD CONSTRAINT "invitation_activity_snapshots_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "invitation_mission_events" ADD CONSTRAINT "invitation_mission_events_invitation_id_fkey" FOREIGN KEY ("invitation_id") REFERENCES "invitations"("id") ON DELETE CASCADE ON UPDATE CASCADE;
