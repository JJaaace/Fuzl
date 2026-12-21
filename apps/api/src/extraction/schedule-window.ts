type ClockWindow = { start: string; end: string };

const months = 'Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?';
const namedDay = '(?:' + months + ')';
const dateMention = new RegExp(
  '\\b(?:20\\d{2}-\\d{2}-\\d{2}|' + namedDay + '[.]?\\s+\\d{1,2}(?:st|nd|rd|th)?(?:,?\\s+20\\d{2})?|\\d{1,2}\\s+' + namedDay + '\\s+20\\d{2})\\b', 'gi',
);

// Conservatively decline a repair when citations name more than one calendar
// expression. Even equivalent alternate spellings can require manual review.
export function citedCalendarDayCount(quotes: readonly string[]): number {
  return new Set(quotes.flatMap(quote => [...quote.matchAll(dateMention)].map(match => match[0].toLowerCase()))).size;
}

const clockTime = (hour: string, minute: string | undefined, period: string) =>
  String(Number(hour) % 12 + (/^p/i.test(period) ? 12 : 0)).padStart(2, '0') +
  ':' + (minute ?? '00');

// A trailing AM/PM can qualify both endpoints of an increasing same-period
// range. Parse each quote separately so unrelated messages cannot supply a pair.
export function citedClockWindow(quotes: readonly string[]): ClockWindow | null {
  if (citedCalendarDayCount(quotes) > 1) return null;
  const windows = new Map<string, ClockWindow>();
  const extraTimes = new Set<string>();
  for (const quote of quotes) {
    const range = /(?<![\w:])([1-9]|1[0-2])(?::([0-5]\d))?[ \t]*([ap]\.?m\.?)?[ \t]*(?:to\b|[-–—])[ \t]*([1-9]|1[0-2])(?::([0-5]\d))?[ \t]*([ap]\.?m\.?)(?!\w)/gi;
    const remainder = quote.replace(range, (_match, startHour: string, startMinute: string | undefined, startPeriod: string | undefined, endHour: string, endMinute: string | undefined, endPeriod: string) => {
      const start = clockTime(startHour, startMinute, startPeriod ?? endPeriod);
      const end = clockTime(endHour, endMinute, endPeriod);
      windows.set(start + '/' + end, { start, end });
      return ' ';
    });
    // A separate clock time can qualify or correct the stated range. Leave it
    // unresolved rather than attaching one endpoint to the wrong window.
    for (const match of remainder.matchAll(/(?<![\w:])([1-9]|1[0-2])(?::([0-5]\d))?[ \t]*([ap]\.?m\.?)(?!\w)/gi)) {
      extraTimes.add(clockTime(match[1], match[2], match[3]));
    }
    for (const match of remainder.matchAll(/(?<![\d:])(?:[01]\d|2[0-3]):[0-5]\d(?![\d:])/g)) extraTimes.add(match[0]);
  }
  if (windows.size !== 1) return null;
  const window = windows.values().next().value!;
  if (window.start >= window.end || [...extraTimes].some(time => time !== window.start && time !== window.end)) return null;
  return window;
}
