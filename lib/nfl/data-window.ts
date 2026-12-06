export const DEFAULT_NFL_LOOKBACK_DAYS = 120;
export const DEFAULT_NFL_LOOKAHEAD_DAYS = 60;

const boundedDays = (value: number | undefined, fallback: number, maximum: number) =>
  Number.isFinite(value)
    ? Math.min(maximum, Math.max(0, Math.trunc(value as number)))
    : fallback;

export function resolveNflSeason(selectedDate: string) {
  const year = Number(selectedDate.slice(0, 4));
  const month = Number(selectedDate.slice(5, 7));
  return month <= 2 ? year - 1 : year;
}

export function resolveNflDataWindow(
  selectedDate: string,
  lookbackDays = DEFAULT_NFL_LOOKBACK_DAYS,
  lookAheadDays = DEFAULT_NFL_LOOKAHEAD_DAYS,
) {
  const selected = new Date(`${selectedDate}T12:00:00Z`);
  const before = boundedDays(lookbackDays, DEFAULT_NFL_LOOKBACK_DAYS, 730);
  const after = boundedDays(lookAheadDays, DEFAULT_NFL_LOOKAHEAD_DAYS, 365);
  const start = new Date(selected);
  const end = new Date(selected);
  start.setUTCDate(start.getUTCDate() - before);
  end.setUTCDate(end.getUTCDate() + after);
  return {
    start: start.toISOString().slice(0, 10),
    end: end.toISOString().slice(0, 10),
    lookbackDays: before,
    lookAheadDays: after,
  };
}
