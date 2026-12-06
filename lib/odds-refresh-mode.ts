import { sql } from '@/lib/db';

export type OddsRefreshMode = 'cached' | 'live';

export async function getOddsRefreshMode(): Promise<OddsRefreshMode> {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  await sql`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
    )
  `;
  await sql`
    INSERT INTO app_settings (key, value)
    VALUES ('odds_refresh_mode', '"cached"'::jsonb)
    ON CONFLICT (key) DO NOTHING
  `;
  const rows = await sql`
    SELECT value #>> '{}' AS value
    FROM app_settings
    WHERE key = 'odds_refresh_mode'
  `;
  return rows[0]?.value === 'live' ? 'live' : 'cached';
}

export async function setOddsRefreshMode(mode: OddsRefreshMode) {
  if (!sql) throw new Error('DATABASE_URL is not configured');
  await getOddsRefreshMode();
  await sql`
    UPDATE app_settings
    SET value = ${JSON.stringify(mode)}::jsonb,
        updated_at = CURRENT_TIMESTAMP
    WHERE key = 'odds_refresh_mode'
  `;
  return mode;
}
