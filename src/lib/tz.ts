// Time-zone safe day boundaries.
//
// The server runs in UTC, so `new Date(y, m, d)` means midnight in UTC, not
// midnight at the venue. For a Manila venue that put the start of "today" at
// 8 AM, and sales rung up before 8 counted toward the day before. These
// helpers work out the real instant of a venue's local midnight, whatever
// time zone the server is in.

/** Calendar parts of an instant as seen in a time zone (month is 0-based). */
export function zonedParts(date: Date, timeZone: string) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone, hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric',
    hour: 'numeric', minute: 'numeric', second: 'numeric', weekday: 'short',
  }).formatToParts(date)
  const get = (type: string) => parts.find(p => p.type === type)?.value ?? ''
  const weekday = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'].indexOf(get('weekday'))
  return {
    year: Number(get('year')),
    month: Number(get('month')) - 1,
    day: Number(get('day')),
    hour: Number(get('hour')),
    minute: Number(get('minute')),
    second: Number(get('second')),
    weekday,
  }
}

/** How far a time zone is ahead of UTC at a given instant, in milliseconds. */
function offsetMs(date: Date, timeZone: string): number {
  const p = zonedParts(date, timeZone)
  const asUtc = Date.UTC(p.year, p.month, p.day, p.hour, p.minute, p.second)
  return asUtc - Math.floor(date.getTime() / 1000) * 1000
}

/**
 * The instant of local midnight on a calendar day in a time zone. Month is
 * 0-based and out-of-range days roll over like Date.UTC, so (y, m, d - 6) is
 * six days earlier and (y, m - 1, 1) is the first of last month.
 */
export function zonedMidnight(timeZone: string, year: number, month: number, day: number): Date {
  const guess = Date.UTC(year, month, day)
  let result = guess - offsetMs(new Date(guess), timeZone)
  // Check once more at the result, in case a daylight-saving change sits between.
  result = guess - offsetMs(new Date(result), timeZone)
  return new Date(result)
}

/** Local-midnight instant of the day `daysFromToday` away from `now` in a time zone. */
export function zonedDayStart(timeZone: string, now: Date, daysFromToday = 0): Date {
  const p = zonedParts(now, timeZone)
  return zonedMidnight(timeZone, p.year, p.month, p.day + daysFromToday)
}
