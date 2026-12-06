BEGIN;

ALTER TABLE app_props
  ADD COLUMN IF NOT EXISTS sport_type VARCHAR(16) NOT NULL DEFAULT 'ncaaf',
  ADD COLUMN IF NOT EXISTS game_date DATE,
  ADD COLUMN IF NOT EXISTS gsis_id VARCHAR(20),
  ADD COLUMN IF NOT EXISTS espn_athlete_id VARCHAR(20),
  ADD COLUMN IF NOT EXISTS pfr_id VARCHAR(20),
  ADD COLUMN IF NOT EXISTS model_payload JSONB DEFAULT '{}'::jsonb NOT NULL;

UPDATE app_props
SET
  sport_type = CASE WHEN league = 'NFL' THEN 'nfl' ELSE 'ncaaf' END,
  game_date = ("gameTime" AT TIME ZONE 'America/New_York')::date
WHERE sport_type IS DISTINCT FROM CASE WHEN league = 'NFL' THEN 'nfl' ELSE 'ncaaf' END
   OR game_date IS DISTINCT FROM ("gameTime" AT TIME ZONE 'America/New_York')::date;

UPDATE app_props
SET model_payload = '{}'::jsonb
WHERE model_payload IS NULL;

DO $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('app_props_sport_type_constraint'));
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'app_props'::regclass
      AND conname = 'chk_app_props_sport'
  ) THEN
    ALTER TABLE app_props
      DROP CONSTRAINT IF EXISTS app_props_sport_type_check;
    ALTER TABLE app_props
      ADD CONSTRAINT chk_app_props_sport
      CHECK (sport_type IN ('nfl', 'ncaaf'));
  END IF;
END
$$;

CREATE INDEX IF NOT EXISTS app_props_sport_type_game_date_idx
  ON app_props (sport_type, game_date);
CREATE INDEX IF NOT EXISTS idx_app_props_sport_active
  ON app_props (sport_type, game_date);
DROP INDEX IF EXISTS app_props_sport_type_game_date_idx;

COMMIT;
