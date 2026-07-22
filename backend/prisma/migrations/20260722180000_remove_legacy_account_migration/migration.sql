-- Royal accounts are created natively in the site and game databases. Refuse to
-- erase unexpected state silently: any non-native status must be investigated
-- before this cleanup migration is applied.
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM "game_accounts" WHERE "status" NOT IN ('linked', 'disabled')
  ) THEN
    RAISE EXCEPTION 'Legacy or pending game account status found; review before migration';
  END IF;
END $$;

DROP TABLE IF EXISTS "legacy_account_migration_sessions";
DROP TABLE IF EXISTS "account_migration_audit_logs";

ALTER TABLE "game_accounts"
  DROP COLUMN IF EXISTS "migrated_at",
  DROP COLUMN IF EXISTS "requires_email_verification",
  DROP COLUMN IF EXISTS "requires_password_update";

ALTER TABLE "game_accounts" DROP CONSTRAINT IF EXISTS "game_accounts_status_check";
ALTER TABLE "game_accounts"
  ADD CONSTRAINT "game_accounts_status_check" CHECK ("status" IN ('linked', 'disabled'));
