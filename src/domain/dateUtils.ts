/**
 * SANAD v1.8 — Pure LocalDate Utilities
 * Implements Section 7.3 (rest days, local evaluation date, clock skew) & q-08/q-12/q-22.
 */

import type { LocalDateStr, LearningDayChange } from './types';

export function parseLocalDate(dateStr: LocalDateStr): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function formatLocalDate(date: Date): LocalDateStr {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function todayLocalDate(now: Date = new Date()): LocalDateStr {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(dateStr: LocalDateStr, days: number): LocalDateStr {
  const dt = parseLocalDate(dateStr);
  dt.setUTCDate(dt.getUTCDate() + days);
  return formatLocalDate(dt);
}

/** Returns (a - b) in whole calendar days */
export function diffDays(a: LocalDateStr, b: LocalDateStr): number {
  const msPerDay = 86_400_000;
  return Math.round((parseLocalDate(a).getTime() - parseLocalDate(b).getTime()) / msPerDay);
}

export function compareDates(a: LocalDateStr, b: LocalDateStr): number {
  return diffDays(a, b);
}

export function weekdayOf(dateStr: LocalDateStr): number {
  return parseLocalDate(dateStr).getUTCDay();
}

export function getRestWeekdaysForDate(
  dateStr: LocalDateStr,
  defaultRestWeekdays: number[],
  history?: LearningDayChange[]
): number[] {
  if (!history || history.length === 0) return defaultRestWeekdays;
  let active = defaultRestWeekdays;
  const sorted = [...history].sort((x, y) => compareDates(x.effectiveFrom, y.effectiveFrom));
  for (const entry of sorted) {
    if (compareDates(dateStr, entry.effectiveFrom) >= 0) {
      active = entry.restWeekdays;
    }
  }
  return active;
}

export function isRestDay(
  dateStr: LocalDateStr,
  restWeekdays: number[],
  explicitRestDates: Set<LocalDateStr> = new Set(),
  history?: LearningDayChange[]
): boolean {
  if (explicitRestDates.has(dateStr)) return true;
  const effective = getRestWeekdaysForDate(dateStr, restWeekdays, history);
  return effective.includes(weekdayOf(dateStr));
}

/**
 * Moves a due date falling on a rest day to the first subsequent learning day (Section 7.3).
 * Does NOT change intervalDays!
 */
export function shiftOffRestDay(
  dateStr: LocalDateStr,
  restWeekdays: number[],
  explicitRestDates: Set<LocalDateStr> = new Set(),
  history?: LearningDayChange[]
): LocalDateStr {
  let cursor = dateStr;
  let guard = 0;
  while (isRestDay(cursor, restWeekdays, explicitRestDates, history) && guard < 14) {
    cursor = addDays(cursor, 1);
    guard++;
  }
  return cursor;
}

/**
 * Counts scheduled learning days missed strictly between lastActiveDate and today (exclusive of both).
 * Section 7.4 item 4: calendar rest days do NOT count as missed learning days!
 */
export function countMissedLearningDays(
  lastActiveDate: LocalDateStr,
  currentDate: LocalDateStr,
  restWeekdays: number[],
  explicitRestDates: Set<LocalDateStr> = new Set(),
  history?: LearningDayChange[]
): number {
  const span = diffDays(currentDate, lastActiveDate);
  if (span <= 1) return 0;
  let missed = 0;
  for (let i = 1; i < span; i++) {
    const day = addDays(lastActiveDate, i);
    if (!isRestDay(day, restWeekdays, explicitRestDates, history)) {
      missed++;
    }
  }
  return missed;
}
