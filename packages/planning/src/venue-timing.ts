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
  const proposedWindows = timingFacts.flatMap(fact => {
    // A native sender can propose a search window without speaking for anyone's availability.
    if (fact.subject.kind !== 'unknown' || fact.status !== 'proposed' || fact.extraction?.reportedStatus !== 'proposed' ||
        fact.extraction.scope !== 'current' || !fact.exactDate || !fact.startTime || !fact.endTime) return [];
    const senders = new Set(fact.sourceIds.map(id => summary.sources.find(source => source.id === id && source.id.startsWith('cs-'))?.speakerId));
    const [sender] = senders;
    if (senders.size !== 1 || !sender?.startsWith('csp-') || !summary.speakers.some(speaker => speaker.id === sender && speaker.participantId !== null)) return [];
    return [{ date: fact.exactDate, start: fact.startTime, end: fact.endTime }];
  });
  const dates = [...new Set([...claims.flatMap(fact => fact.exactDate ? [fact.exactDate] : []), ...proposedWindows.map(window => window.date)])];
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
  const proposals = new Map(proposedWindows.filter(window => window.date === date).map(window => [window.start + window.end, window]));
  if (!intent.start && proposals.size > 1) return { message: 'The chat proposes different time windows. Choose one in Refine.' };
  const proposal = intent.start ? undefined : proposals.values().next().value;
  if (proposal && punctual[0] && proposal.start !== punctual[0]) {
    return { message: 'The proposed start differs from another recorded start. Review both times in Refine.' };
  }
  const earliest = starts.at(-1);
  const latest = ends[0];
  if (earliest && latest && earliest >= latest) {
    return { message: 'The recorded availability windows don’t overlap. Review availability before searching.' };
  }
  // A generated time leaves an hour to prepare and rounds up to the next half-hour.
  // Explicit clock times are never rounded or pushed later.
  const buffer = date === today.date ? Math.ceil((minutes(today.time) + 60) / 30) * 30 : 0;
  const requestedStart = intent.start ?? proposal?.start ?? punctual[0];
  const generated = !requestedStart;
  const startMinutes = requestedStart ? minutes(requestedStart) : Math.max(buffer, earliest ? minutes(earliest) : 17 * 60);
  if (generated && !earliest && date === today.date && startMinutes > 21 * 60) {
    return dates.length || intent.date
      ? { message: 'There’s no practical start left on the requested day. Change the time or date in Refine.' }
      : { message: 'There’s no practical start left today. Choose tomorrow if it works for the group.',
        alternative: { date: tomorrow(today.date), start: '17:00' } };
  }
  const start = clock(startMinutes);
  const end = intent.end ?? proposal?.end ?? latest ?? (generated && startMinutes <= 22 * 60 + 30 ? clock(startMinutes + 60) : null);
  const instant = startMinutes < 1440 ? localInstant(date, start, zone) : null;
  if (instant === null || (end && localInstant(date,end,zone) === null)) {
    return { message: 'The proposed window contains an invalid or ambiguous local time. Choose the time in Refine.' };
  }
  if (instant <= now) return { message: 'The proposed start has already passed. Choose a future time in Refine.' };
  if (generated && latest && start >= latest) {
    return { message: 'No suggested start fits before the recorded end time. Choose a start in Refine.' };
  }
  if ((earliest && start < earliest) || (latest && (start >= latest || !!end && end > latest))) {
    return { message: 'The proposed window falls outside the recorded availability. Review the time and availability before searching.' };
  }
  if (end && end <= start) return { message: 'The end time must be after the start. Review the window in Refine.' };
  return { query: { ...intent, date, start, end, timeZone: zone },
    timing: intent.start ? 'organizer' : !generated || earliest || latest ? 'conversation' : 'default' };
}
