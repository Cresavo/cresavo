import type { Interval } from "../../data/types";

/** A clicked minute rounds down to a quarter of an hour, as everywhere on the calendar. */
export const snapMinutes = (minutes: number) => Math.floor(minutes / 15) * 15;

/** The start a click `offset` pixels down a processing gap opens, kept inside the gap. */
export function minuteInGap(gap: Interval, offset: number, pxPerMin: number): number {
  return Math.min(Math.max(snapMinutes(gap.start + offset / pxPerMin), gap.start), gap.end - 1);
}

/** Why a tapped minute cannot start a booking: outside the person's shift or during lunch. Null when it can. */
export function closedAt(start: number, shift: Interval, lunch: Interval | null): "shift" | "lunch" | null {
  if (start < shift.start || start >= shift.end) return "shift";
  if (lunch && start >= lunch.start && start < lunch.end) return "lunch";
  return null;
}
