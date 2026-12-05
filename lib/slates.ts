// lib/slates.ts

export type TimeSlot = 'EARLY' | 'AFTERNOON' | 'LATE' | 'ALL';
export type SpecificTimeSlot = Exclude<TimeSlot, 'ALL'>;

export function getTimeSlotFromDate(date: Date): TimeSlot {
  // Convert date to EDT hour
  const edtTime = new Date(date.toLocaleString('en-US', { timeZone: 'America/New_York' }));
  const hours = edtTime.getHours();

  if (hours >= 12 && hours < 14) return 'EARLY';
  if (hours >= 14 && hours < 19) return 'AFTERNOON';
  if (hours >= 19) return 'LATE';
  return 'EARLY'; // Default fallthrough for morning kickoffs
}

export function getTodayDateString(): string {
  return getDateInTimeZone(new Date());
}

export function getDateInTimeZone(
  date: Date | string,
  timeZone = 'America/New_York'
): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(date));
}

export function toggleTimeSlotSelection(
  current: SpecificTimeSlot[],
  slot: TimeSlot,
  multiple: boolean
): SpecificTimeSlot[] {
  if (slot === 'ALL') return [];
  if (!multiple) return [slot];
  if (current.includes(slot)) return current.filter((value) => value !== slot);
  return [...current, slot];
}