import type { PlanningSummary } from './model.js';
import type { AssessedPlace, PlaceCandidate } from './places.js';
import { proposalFactUsable } from './plan-proposals.js';

const signals = {
  museum: /\b(?:museums?|galler(?:y|ies))\b/i,
  cafe: /\b(?:caf[eé]s?|coffee|dessert)\b/i,
  bowling: /\bbowl(?:ing)?\b/i,
  park: /\b(?:parks?|walk|picnic|outdoors)\b/i,
  restaurant: /\b(?:dinner|lunch|restaurants?)\b/i,
};
type Activity = keyof typeof signals;
interface Request { categories: Activity[]; history: boolean }
export interface VenueActivityIntent {
  required: Request[]; preferred: Request[]; avoided: Activity[]; alternatives: boolean;
  categories: Activity[]; calm: boolean; novelty: boolean; label: string | null;
}
const all = Object.keys(signals) as Activity[];
const open = /\b(?:open to|anything|other ideas|other activities|alternatives|not required)\b/i;

// Read only usable planning claims. This is category selection, never evidence
// that a listing is quiet, inexpensive, accessible or a hidden gem.
export function venueActivityIntent(summary: PlanningSummary, includePrivate = false): VenueActivityIntent {
  const facts = summary.facts.filter(f => (includePrivate || !f.guest) && proposalFactUsable(f, summary) &&
    (f.kind === 'activity' || f.kind === 'preference'));
  const required: Request[] = [], preferred: Request[] = [], avoided: Activity[] = [];
  const texts = facts.map(f => 'description' in f ? f.description ?? '' : '');
  let alternatives = texts.some(text => open.test(text));
  facts.forEach((fact, index) => {
    const text = texts[index];
    const indoors=/\b(?:indoors?|inside)\b/i.test(text)&&!(/\b(?:no|avoid|not)\s+(?:the )?(?:indoors?|inside)\b/i.test(text));
    // An indoor requirement narrows the search to plausibly indoor activity
    // categories; it is still a venue-specific unresolved check.
    if(indoors&&fact.strength==='firm')required.push({categories:all.filter(category=>category!=='park'),history:false});
    const categories = all.filter(category => signals[category].test(text));
    const negative = categories.filter(category => {
      const match = text.match(signals[category]);
      return match && /\b(?:no|avoid|skip|not|never)\s+(?:a |an |any |the )?$/i.test(text.slice(0, match.index));
    });
    if (fact.strength === 'firm') avoided.push(...negative);
    const positive = categories.filter(category => !negative.includes(category));
    if (!positive.length) {
      if (fact.kind === 'activity' && fact.strength === 'firm' && !negative.length && !indoors && text.trim()) required.push({categories:[],history:false});
      return;
    }
    const request = { categories: positive, history: positive.includes('museum') && /\b(?:history|historical|heritage)\s+museums?\b/i.test(text) };
    preferred.push(request);
    if (fact.strength === 'firm') required.push(request);
    else if (fact.strength === 'flexible' && /\b(?:could|maybe|prefer|possibly)\b/i.test(text)) alternatives = true;
  });
  const calm = texts.some(text => /\b(?:quiet|calm|low-key|not too loud)\b/i.test(text));
  const novelty = texts.some(text => /\b(?:hidden gems?|unique|different|new)\b/i.test(text));
  // A broad acknowledgement must not dilute a supported narrower preference.
  // Firm requirements remain independent and are always checked first.
  const focused=preferred.filter(request=>!(!request.history&&request.categories.length===1&&request.categories[0]==='museum'&&preferred.some(other=>other.history&&other.categories.includes('museum'))));
  const named = [...new Set(focused.flatMap(request => request.categories))];
  const pool = required.length ? all.filter(category => required.every(request => request.categories.includes(category)))
    : named.length && !alternatives ? named
      : [...new Set([...named, ...(calm ? ['museum', 'park', 'cafe'] as const : all)])];
  const prefersIndoors=texts.some(text=>/\b(?:indoors?|inside)\b/i.test(text)&&! /\b(?:no|avoid|not)\s+(?:the )?(?:indoors?|inside)\b/i.test(text));
  const categories = pool.filter(category => !avoided.includes(category));
  if(prefersIndoors&&!required.length&&!named.length)categories.sort((a,b)=>Number(a==='park')-Number(b==='park'));
  const label = named.length === 1 ? named[0] === 'museum' && focused.every(request => request.history) ? 'history museum' : named[0]
    : named.length ? 'requested activity' : null;
  return { required, preferred:focused, avoided, alternatives, categories, calm, novelty, label };
}

export function venueActivityMatch(candidate: PlaceCandidate, intent: VenueActivityIntent, historyEvidence = false) {
  const history = candidate.category === 'museum' && (historyEvidence ||
    /\b(?:history|historical|heritage)\s+museum\b/i.test(candidate.name) && !/\bnatural history\b/i.test(candidate.name));
  const matches = (request: Request) => request.categories.includes(candidate.category as Activity) && (!request.history || candidate.category !== 'museum' || history);
  if (intent.avoided.includes(candidate.category as Activity) || !intent.required.every(matches)) return 'excluded';
  if (!intent.preferred.length || intent.preferred.some(matches)) return 'match';
  return intent.alternatives ? 'alternative' : 'excluded';
}

export function selectRelevantVenues<T extends AssessedPlace & { priceSource?: string }>(items: T[], intent: VenueActivityIntent, historyIds: ReadonlySet<string> = new Set()) {
  const matching = items.map(item => ({ item, match: venueActivityMatch(item.candidate, intent, historyIds.has(item.candidate.id)) }))
    .filter(entry => entry.match !== 'excluded' && entry.item.status !== 'does-not-fit');
  // Fit categories always come before evidence and diversity. Preserve the
  // existing deterministic order (including approved memory) as the final tie.
  const score = (item: T) => Number(!!item.priceSource) * 3 + Number(item.candidate.price.coverage === 'total');
  matching.sort((a, b) => Number(a.match === 'alternative') - Number(b.match === 'alternative') ||
    Number(b.item.status === 'fits') - Number(a.item.status === 'fits') || score(b.item) - score(a.item));
  const selected: typeof matching = [];
  for (const entry of matching) {
    if (selected.length === 3) break;
    if ((!intent.preferred.length || entry.match === 'alternative') && selected.some(previous =>
      previous.match === entry.match && previous.item.candidate.category === entry.item.candidate.category)) continue;
    selected.push(entry);
  }
  return selected.map(({ item, match }) => ({ ...item,
    ...(match === 'alternative' ? { alternativeTo: intent.label ?? 'requested activity' } : {}),
    activityLabel: item.candidate.category === 'museum' && (historyIds.has(item.candidate.id) || /\b(?:history|historical|heritage)\s+museum\b/i.test(item.candidate.name) && !/\bnatural history\b/i.test(item.candidate.name)) ? 'History museum' : undefined,
  }));
}
