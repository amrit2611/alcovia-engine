// RULE 2: nothing is sent during quiet hours (default 20:00 to 08:00 IST).
// A message due then moves to the end of quiet hours. It is never skipped.
// Pure function: no database, no real clock, so it is easy to test.

export type QuietHoursConfig = {
  timezone: string; // e.g. "Asia/Kolkata"
  quietStartMinute: number; // minutes after local midnight, 1200 = 20:00
  quietEndMinute: number; // 480 = 08:00
};

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

// How far ahead of UTC the timezone is at this instant, in ms (IST = +5h30).
function tzOffsetMs(date: Date, timezone: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    hourCycle: "h23",
    year: "numeric", month: "numeric", day: "numeric",
    hour: "numeric", minute: "numeric", second: "numeric",
  }).formatToParts(date);
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  const localAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
  return localAsUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Earliest time at or after `date` when a message may be sent. */
export function nextAllowedSend(date: Date, config: QuietHoursConfig): Date {
  const { timezone, quietStartMinute: start, quietEndMinute: end } = config;
  if (start === end) return date; // no quiet hours

  const offset = tzOffsetMs(date, timezone);
  const local = date.getTime() + offset; // "local wall time" counted as if it were UTC
  const localMidnight = Math.floor(local / DAY) * DAY;
  const minuteOfDay = Math.floor((local - localMidnight) / MINUTE);

  const wraps = start > end; // 20:00 -> 08:00 crosses midnight
  const quiet = wraps ? minuteOfDay >= start || minuteOfDay < end : minuteOfDay >= start && minuteOfDay < end;
  if (!quiet) return date;

  // Late evening (after start, window crosses midnight): the window ends tomorrow.
  const endDay = wraps && minuteOfDay >= start ? localMidnight + DAY : localMidnight;
  return new Date(endDay + end * MINUTE - offset);
}
