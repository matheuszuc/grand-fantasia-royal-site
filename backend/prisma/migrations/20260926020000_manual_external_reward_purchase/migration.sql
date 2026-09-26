-- A origem da compra externa tem trilha propria; a unicidade (source_type, source_id)
-- ja existe em user_reward_cycle_progress_events.
ALTER TABLE "user_reward_cycle_progress_events"
  DROP CONSTRAINT "urc_progress_source_type_check";

ALTER TABLE "user_reward_cycle_progress_events"
  ADD CONSTRAINT "urc_progress_source_type_check" CHECK (
    "source_type" IN ('payment_purchase', 'manual_future', 'manual_external_purchase')
  );
