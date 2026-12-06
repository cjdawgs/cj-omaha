import { sql } from '@/lib/db';

export async function persistSyncStatus(
  values: Record<string, string | number | Record<string, number>>,
) {
  if (!sql) return;
  try {
    await sql`
      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value JSONB NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
      )
    `;
    await sql`
      INSERT INTO app_settings (key, value)
      VALUES ('sync_status', ${JSON.stringify(values)}::jsonb)
      ON CONFLICT (key) DO UPDATE SET
        value = COALESCE(app_settings.value, '{}'::jsonb) || EXCLUDED.value,
        updated_at = CURRENT_TIMESTAMP
    `;
  } catch (error) {
    console.error('Failed to persist sync status:', error);
  }
}
