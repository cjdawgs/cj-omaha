import { sql } from '@/lib/db';

export async function ensureAppPropsTable() {
  if (!sql) {
    return false;
  }

  await sql`
    CREATE TABLE IF NOT EXISTS app_props (
      id SERIAL PRIMARY KEY,
      external_id TEXT UNIQUE,
      player VARCHAR(100) NOT NULL,
      team VARCHAR(100) NOT NULL,
      league VARCHAR(20) NOT NULL,
      position VARCHAR(20) DEFAULT 'ATH',
      "propType" VARCHAR(100) NOT NULL,
      "sportsbookLine" NUMERIC NOT NULL,
      sportsbook VARCHAR(100) DEFAULT 'FanDuel',
      odds VARCHAR(20) DEFAULT '-110',
      "workloadScore" NUMERIC,
      "recentProdScore" NUMERIC,
      "matchupScore" NUMERIC,
      "marketScore" NUMERIC,
      "gameTime" TIMESTAMP WITH TIME ZONE,
      source VARCHAR(50) DEFAULT 'manual',
      created_at TIMESTAMP WITH TIME ZONE DEFAULT CURRENT_TIMESTAMP
    )
  `;

  return true;
}
