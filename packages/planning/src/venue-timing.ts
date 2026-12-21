import type { AvailabilityReview, ChatVenueIntent, ChatVenueResults, ChatVenueSearch } from './chat-venues.js';
import type { PlanningSummary, PlanningFact } from './model.js';
import { localInstant, localParts } from './place-location.js';
import { participantForFact } from './guests.js';
import { proposalFactUsable } from './plan-proposals.js';

type TimeChoice = { query: ChatVenueSearch; timing: NonNullable<ChatVenueResults['timing']>; timingNote?:string } |
  { message: string; availability?:AvailabilityReview; alternative?: { date: string; start: string } };

const minutes = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3));
const clock = (value: number) => [Math.floor(value / 60), value % 60].map(n => String(n).padStart(2, '0')).join(':');
const tomorrow = (date: string) => new Date(Date.parse(date + 'T12:00:00Z') + 86400000).toISOString().slice(0, 10);

const months=['january','february','march','april','may','june','july','august','september','october','november','december'];
/** A named month/day can propose the reference year; it never changes the source fact's unknown date. */
export function venueDateHints(fact:PlanningFact,summary:PlanningSummary,referenceDate:string){
  if(fact.kind!=='schedule')return [];
  if(fact.exactDate)return [{date:fact.exactDate,assumedYear:false}];
  if(!fact.sourceIds.length||fact.sourceIds.some(id=>!id.startsWith('cs-')))return [];
  const quotes=fact.sourceIds.map(id=>summary.sources.find(source=>source.id===id)?.text??'').join(' ');
  const dates=new Set<string>();
  for(const match of quotes.matchAll(/\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(20\d{2}))?\b/gi)){
    // An explicitly stated year rejected by validation must not be repaired here.
    if(match[3])continue;
    const month=months.findIndex(name=>name.startsWith(match[1].slice(0,3).toLowerCase()))+1;
    const date=`${referenceDate.slice(0,4)}-${String(month).padStart(2,'0')}-${match[2].padStart(2,'0')}`;
    if(Number.isFinite(Date.parse(date))&&new Date(date+'T12:00:00Z').toISOString().slice(0,10)===date)dates.add(date);
  }
  return [...dates].map(date=>({date,assumedYear:true}));
}

export function suggestVenueTime(intent: ChatVenueIntent, summary: PlanningSummary, zone: string, now: number, referenceDate=localParts(now,zone).date): TimeChoice {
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
    return [{ factId:fact.id,date: fact.exactDate, start: fact.startTime, end: fact.endTime }];
  });
  const hints=(fact:PlanningFact)=>venueDateHints(fact,summary,referenceDate);
  const availability:AvailabilityReview=timingFacts.filter(f=>claims.includes(f)||f.status==='conflicting'||proposedWindows.some(window=>window.factId===f.id)).map(fact=>{
    const dates=hints(fact);
    return {factId:fact.id,participantId:participantForFact(fact,summary)??null,dates:dates.slice(0,4),moreDates:dates.length>4,
      start:fact.startTime,end:fact.endTime,status:fact.status,strength:fact.strength,reviewed:fact.extraction?.reviewed??fact.status==='confirmed'};
  });
  const differing=(rows=availability)=>{
    const people=[...new Set(rows.map(row=>row.participantId))];
    return people.slice(0,people.length>3?2:3).map(id=>{
      const name=id?summary.participants.find(p=>p.id===id)?.name??'Participant':'Group proposal';
      const label=name.slice(0,10)+(id&&summary.participants.filter(p=>p.name===name).length>1?` (person ${summary.participants.findIndex(p=>p.id===id)+1})`:'');
      return label+': '+[...new Set(rows.filter(row=>row.participantId===id).flatMap(row=>row.dates.map(d=>d.date)))].slice(0,2).join('/');
    }).join('; ')+(people.length>3?'; more people below':'');
  };
  const dates = [...new Set([...claims.flatMap(fact=>hints(fact).map(hint=>hint.date)), ...proposedWindows.map(window => window.date)])];
  if (!intent.date && (dates.length > 1 || timingFacts.some(fact => fact.status === 'conflicting'))) {
    return { message: `Availability differs. ${differing()}. Review People; each person can update their own dates in Chat.`,availability };
  }
  if (!intent.date && !dates.length && claims.some(fact => fact.description && /\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b|\b(?:next|this)\s+week(?:end)?\b/i.test(fact.description))) {
    return { message: 'The chat mentions a day without an exact date. Choose the intended date in Refine.' };
  }
  const date = intent.date ?? dates[0] ?? today.date;
  const firmPeople=new Map<string,typeof claims>();
  for(const fact of claims){const person=participantForFact(fact,summary);if(person&&fact.strength==='firm'&&hints(fact).length){const values=firmPeople.get(person)??[];values.push(fact);firmPeople.set(person,values);}}
  if([...firmPeople.values()].some(facts=>!facts.some(fact=>hints(fact).some(hint=>hint.date===date))))return {message:`${date} conflicts with firm availability. ${differing()}. Review People; keep others’ dates unchanged.`,availability};
  const matching = claims.filter(fact => !hints(fact).length || hints(fact).some(hint=>hint.date===date));
  const starts = matching.flatMap(fact => fact.startTime ? [fact.startTime] : []).sort();
  const ends = matching.flatMap(fact => fact.endTime ? [fact.endTime] : []).sort();
  const punctual = [...new Set(matching.flatMap(fact => fact.startTime && !fact.endTime && !/\b(?:after|from|earliest)\b/i.test(fact.description ?? '') ? [fact.startTime] : []))];
  if (!intent.start && punctual.length > 1) return { message: 'Start times differ. Review each person’s availability below; update your own time in Chat or review People.',availability };
  const proposals = new Map(proposedWindows.filter(window => window.date === date).map(window => [window.start + window.end, window]));
  if (!intent.start && proposals.size > 1) return { message: 'The chat proposes different time windows. Choose one in Refine.' };
  const proposal = intent.start ? undefined : proposals.values().next().value;
  if (proposal && punctual[0] && proposal.start !== punctual[0]) {
    return { message: 'The proposed start differs from another recorded start. Review both times in Refine.' };
  }
  const earliest = starts.at(-1);
  const latest = ends[0];
  if (earliest && latest && earliest >= latest) {
    return { message: 'The recorded availability windows don’t overlap. Review each person’s times below; update your own availability in Chat or review People.',availability };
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
    return { message: earliest
      ? 'The preparation time leaves no start before the recorded end. Review the availability or choose another time.'
      : 'The recorded end time is earlier than the default start, and no supported start was found. Review People or choose the intended start in Refine.', availability };
  }
  if ((earliest && start < earliest) || (latest && (start >= latest || !!end && end > latest))) {
    return { message: 'The proposed window falls outside the recorded availability. Review each person’s dates and times below; Refine cannot override a firm limit.',availability };
  }
  if (end && end <= start) return { message: 'The end time must be after the start. Review the window in Refine.' };
  return { query: { ...intent, date, start, end, timeZone: zone },
    timing: intent.start ? 'organizer' : !generated || earliest || latest ? 'conversation' : 'default',
    ...(!intent.date&&claims.some(fact=>hints(fact).some(hint=>hint.date===date&&hint.assumedYear))?{timingNote:`Year ${date.slice(0,4)} proposed from the conversation reference date; availability is not confirmed.`}:{}) };
}
