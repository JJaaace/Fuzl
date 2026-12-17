import type { ChatVenueIntent, ChatVenueResults, ChatVenueSearch } from './chat-venues.js';
import type { PlanningSummary } from './model.js';
import { localInstant, localParts } from './place-location.js';
import { proposalFactUsable } from './plan-proposals.js';

type TimeChoice = { query: ChatVenueSearch; timing: NonNullable<ChatVenueResults['timing']> } |
  { message: string; alternative?: { date: string; start: string } };

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (value: number) => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
const tomorrow = (date: string) => new Date(Date.parse(date + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

export function suggestVenueTime(intent: ChatVenueIntent, summary: PlanningSummary, zone: string, now: number): TimeChoice {
  const today = localParts(now, zone);
  const timingFacts = summary.facts.filter(fact => fact.kind === 'schedule').filter(fact => fact.extraction?.scope !== 'historical');
  const claims = timingFacts.filter(fact => proposalFactUsable(fact, summary));
  const dates = [...new Set(claims.flatMap(fact => fact.exactDate ? [fact.exactDate] : []))];
  if (!intent.date && (dates.length > 1 || timingFacts.some(fact => fact.status === 'conflicting'))) {
    return { message: 'The chat has conflicting dates or times. Review the intended window before searching.' };
  }
  if (!intent.date && !dates.length && claims.some(fact => fact.description && /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:next|this)\s+week(?:end)?\b/i.test(fact.description))) {
    return { message: 'The chat mentions a day without an exact date. Choose the intended date in Refine.' };
  }
  const date = intent.date ?? dates[0] ?? today.date;
  const matching = claims.filter(fact => !fact.exactDate || fact.exactDate === date);
  const starts = matching.flatMap(fact => fact.startTime ? [fact.startTime] : []).sort();
  const ends = matching.flatMap(fact => fact.endTime ? [fact.endTime] : []).sort();
  const punctual = [...new Set(matching.flatMap(fact => fact.startTime && !fact.endTime && !/\b(?:after|from|earliest)\b/i.test(fact.description ?? '') ? [fact.startTime] : []))];
  if (!intent.start && punctual.length > 1) return { message: 'The chat gives different start times. Choose one in Refine.' };
  const earliest = starts.at(-1);
  const latest = ends[0];
  // A generated time leaves an hour to prepare and rounds up to the next half-hour.
  // Explicit clock times are never rounded or pushed later.
  const buffer = date === today.date ? Math.ceil((minutes(today.time) + 60) / 30) * 30 : 0;
  const generated = !intent.start && !punctual.length;
  const startMinutes = generated
    ? Math.max(buffer, earliest ? minutes(earliest) : 17 * 60)
    : minutes(intent.start ?? punctual[0]);
  if (generated && !earliest && date === today.date && startMinutes > 21 * 60) {
    return dates.length || intent.date
      ? { message: 'There’s no practical start left on the requested day. Change the time or date in Refine.' }
      : { message: 'There’s no practical start left today. Choose tomorrow if it works for the group.',
        alternative: { date: tomorrow(today.date), start: '17:00' } };
  }
  const start = clock(startMinutes);
  const end = intent.end ?? latest ?? (generated && startMinutes <= 22 * 60 + 30 ? clock(startMinutes + 60) : null);
  const instant = startMinutes < 1440 ? localInstant(date, start, zone) : null;
  if (instant === null || instant <= now || (end && (end <= start || localInstant(date,end,zone) === null))) {
    return { message: 'The requested time is past, ambiguous, or outside the available window. Review the date and time in Refine.' };
  }
  if ((earliest && start < earliest) || (latest && (start >= latest || !!end && end > latest))) {
    return { message: 'That start does not fit the recorded window. Review the group’s availability before searching.' };
  }
  return { query: { ...intent, date, start, end, timeZone: zone },
    timing: intent.start ? 'organizer' : !generated || earliest || latest ? 'conversation' : 'default' };
}
