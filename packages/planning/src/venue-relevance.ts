import type { PlanningSummary } from './model.js';
import type { AssessedPlace, PlaceCandidate } from './places.js';
import { normalizePlaceName } from './place-location.js';
import { proposalFactUsable } from './plan-proposals.js';

const signals = {
  museum: /\bmuseums?\b/i,
  gallery: /\b(?:galler(?:y|ies)|art exhibit(?:ion)?s?)\b/i,
  'arts-centre': /\b(?:arts? cent(?:er|re)s?|art studios?|craft workshops?|pottery)\b/i,
  bowling: /\bbowl(?:ing)?\b/i,
  arcade: /\barcades?\b/i,
  'escape-room': /\bescape (?:rooms?|games?)\b/i,
  cinema: /\b(?:cinemas?|movies?|movie theaters?)\b/i,
  aquarium: /\baquariums?\b/i,
  planetarium: /\bplanetariums?\b/i,
  climbing: /\b(?:climbing|bouldering)\b/i,
  park: /\b(?:parks?|picnic|outdoors)\b/i,
  cafe: /\b(?:caf[eé]s?|coffee|dessert)\b/i,
  restaurant: /\b(?:dinner|lunch|restaurants?|food|eat(?:ing)?)\b/i,
};
export type VenueActivity = keyof typeof signals;
interface Request { categories: VenueActivity[]; history: boolean }
export interface VenueActivityIntent {
  required: Request[]; preferred: Request[]; avoided: VenueActivity[]; discouraged: VenueActivity[];
  alternatives: boolean; categories: VenueActivity[]; calm: boolean; novelty: boolean;
  creative: boolean; indoor: 'firm' | 'flexible' | null; nonFood: boolean; youngestAge: number | null; label: string | null;
}
const all = Object.keys(signals) as VenueActivity[];
const food: VenueActivity[] = ['cafe','restaurant'];
const creativeTypes: VenueActivity[] = ['gallery','arts-centre'];
const calmer: VenueActivity[] = ['museum','gallery','arts-centre','aquarium','planetarium','park','cafe'];
const open = /\b(?:open to|anything|other ideas|other activities|alternatives|not required)\b/i;
const foodOnly = /\b(?:not\s+(?:just|only)|(?:different|other|more)\s+(?:from|than)|beyond|besides|instead of|away from)\s+(?:just\s+)?(?:getting\s+|going\s+(?:out\s+)?(?:for|to)\s+)?(?:food|eat(?:ing)?|dinner|lunch|coffee|restaurants?)\b/i;
const negativePrefix = /\b(?:no|avoid|skip|not|never|don't want|do not want)\s+(?:a |an |any |the )?$/i;
const indoorPattern=/\b(?:indoors?|inside)\b/i;

// Only current attributed facts guide search. Categories are activity evidence;
// quietness, novelty, class schedules and admission never follow from a category.
export function venueActivityIntent(summary: PlanningSummary, includePrivate = false): VenueActivityIntent {
  const facts = summary.facts.filter(f => (includePrivate || !f.guest) && proposalFactUsable(f, summary) &&
    (f.kind === 'activity' || f.kind === 'preference'));
  const required: Request[] = [], preferred: Request[] = [], avoided: VenueActivity[] = [], discouraged: VenueActivity[] = [];
  const texts = facts.map(f => 'description' in f ? f.description ?? '' : '');
  let alternatives = texts.some(text => open.test(text));
  let indoor: VenueActivityIntent['indoor'] = null;
  let nonFood = false;
  const ages: number[]=[];
  facts.forEach((fact, index) => {
    const text = texts[index];
    const indoors=indoorPattern.test(text)&&!(/\b(?:no|avoid|not)\s+(?:the )?(?:indoors?|inside)\b/i.test(text));
    if(indoors){
      if(fact.strength==='firm'){indoor='firm';required.push({categories:all.filter(category=>category!=='park'),history:false});}
      else if(!indoor)indoor='flexible';
    }
    // Food-only is an activity alternative, even when food is mentioned in the
    // negative phrase. Keep the original firmness and never turn it positive.
    const rejectsFoodOnly=foodOnly.test(text);
    if(rejectsFoodOnly){nonFood=true;(fact.strength==='firm'?avoided:discouraged).push(...food);alternatives=true;}
    const categories = all.filter(category => signals[category].test(text));
    const negative = categories.filter(category => {
      const match = text.match(signals[category]);
      return match && (negativePrefix.test(text.slice(0, match.index)) || rejectsFoodOnly&&food.includes(category));
    });
    (fact.strength==='firm'?avoided:discouraged).push(...negative);
    const positive = categories.filter(category => !negative.includes(category));
    // Explicit numeric ages only, from a current attributed source. Never infer
    // age from a name, school, family label, or a mention of an age restriction.
    if(fact.strength==='firm')for(const match of text.matchAll(/\b(?:age[d]?\s+(\d{1,2})\b|(\d{1,2})[- ]year[- ]old\b)/gi)){
      const value=Number(match[1]??match[2]);
      const cited=fact.sourceIds.some(id=>summary.sources.some(source=>source.id===id&&new RegExp(`\\b${value}\\b`).test(source.text)));
      if(value<=120&&(!fact.extraction||fact.extraction.reviewed||cited))ages.push(value);
    }
    if (!positive.length) {
      if (fact.kind === 'activity' && fact.strength === 'firm' && !negative.length && !indoors && !rejectsFoodOnly && text.trim()) required.push({categories:[],history:false});
      return;
    }
    const request = { categories: positive, history: positive.includes('museum') && /\b(?:history|historical|heritage)\s+museums?\b/i.test(text) };
    preferred.push(request);
    if (fact.strength === 'firm') required.push(request);
    else if (fact.strength === 'flexible' && /\b(?:could|maybe|prefer|possibly)\b/i.test(text)) alternatives = true;
  });
  const calm = texts.some(text => /\b(?:quiet|calm|low-key|not too loud)\b/i.test(text));
  const novelty = texts.some(text => /\b(?:hidden gems?|unique|different|new)\b/i.test(text));
  const creative = texts.some(text => /\b(?:creative|artistic|hands-on)\b/i.test(text));
  const focused=preferred.filter(request=>!(!request.history&&request.categories.length===1&&request.categories[0]==='museum'&&preferred.some(other=>other.history&&other.categories.includes('museum'))));
  const named = [...new Set(focused.flatMap(request => request.categories))];
  const allowed=all.filter(category=>required.every(request=>request.categories.includes(category))&&!avoided.includes(category));
  // An indoor-only requirement must not dilute a specific activity request.
  const pool=named.length&&!alternatives?named:[...new Set([...named,...(creative?creativeTypes:[]),...(calm?calmer:[]),...all])];
  const categories=pool.filter(category=>allowed.includes(category));
  // Retrieval order also guides partition allocation. Flexible avoidance is
  // carried into ranking; known food-only options become optional alternatives.
  categories.sort((a,b)=>Number(discouraged.includes(a))-Number(discouraged.includes(b))||
    Number(indoor!==null&&a==='park')-Number(indoor!==null&&b==='park'));
  const label = named.length === 1 ? named[0] === 'museum' && focused.every(request => request.history) ? 'history museum' : named[0].replaceAll('-',' ')
    : named.length ? 'requested activity' : null;
  return { required, preferred:focused, avoided, discouraged, alternatives, categories, calm, novelty, creative, indoor, nonFood, youngestAge:ages.length?Math.min(...ages):null, label };
}

export function isHistoryMuseum(candidate: PlaceCandidate, reviewedEvidence=false){
  return candidate.category==='museum'&&(reviewedEvidence||candidate.listing?.historyMuseum===true||
    /\b(?:history|historical|heritage)\s+museum\b/i.test(candidate.name)&&!/\bnatural history\b/i.test(candidate.name));
}
export function venueActivityMatch(candidate: PlaceCandidate, intent: VenueActivityIntent, historyEvidence = false) {
  const history=isHistoryMuseum(candidate,historyEvidence);
  const category=candidate.category as VenueActivity;
  const matches = (request: Request) => request.categories.includes(category) && (!request.history || category !== 'museum' || history);
  if(candidate.category==='any'||intent.avoided.includes(category)||!intent.required.every(matches)||
    intent.indoor==='firm'&&candidate.listing?.indoor===false||intent.youngestAge!==null&&candidate.listing?.minimumAge!==undefined&&intent.youngestAge<candidate.listing.minimumAge)return 'excluded';
  if(intent.discouraged.includes(category)||intent.indoor==='flexible'&&(category==='park'||candidate.listing?.indoor===false)) return 'alternative';
  if (!intent.preferred.length || intent.preferred.some(matches)) return 'match';
  return intent.alternatives ? 'alternative' : 'excluded';
}

export function venuePreferenceScore(candidate:PlaceCandidate,intent:VenueActivityIntent,historyEvidence=false){
  const category=candidate.category as VenueActivity;
  const explicit=intent.preferred.filter(request=>request.categories.includes(category)&&(!request.history||isHistoryMuseum(candidate,historyEvidence))).length;
  // Small heuristics guide activity diversity, not claims of atmosphere.
  return explicit*4+Number(intent.creative&&creativeTypes.includes(category))*2+Number(intent.calm&&calmer.includes(category))+Number(intent.indoor!==null&&candidate.listing?.indoor===true)*2;
}

type RankableVenue=AssessedPlace & {priceSource?:string; datedHoursSupported?:boolean; regularHoursSupported?:boolean};
export function venueEvidenceScore(item:RankableVenue){
  // Total cost > admission only > unknown; published normal hours are weaker
  // than explicit date-specific hours. No points for unverified route/booking.
  return (item.priceSource?(item.candidate.price.coverage==='total'?4:2):0)+
    Number(!!item.datedHoursSupported)*3+Number(!!item.regularHoursSupported)+Number(item.candidate.listing?.indoor===true);
}
export function selectRelevantVenues<T extends RankableVenue>(items: T[], intent: VenueActivityIntent, historyIds: ReadonlySet<string> = new Set(), comparePreferences?: (a: T, b: T) => number) {
  const matching = items.map(item => ({item,match:venueActivityMatch(item.candidate,intent,historyIds.has(item.candidate.id))}))
    .filter(entry=>entry.match!=='excluded'&&entry.item.status!=='does-not-fit');
  const preference=(item:T)=>venuePreferenceScore(item.candidate,intent,historyIds.has(item.candidate.id));
  matching.sort((a,b)=>Number(a.match==='alternative')-Number(b.match==='alternative')||
    Number(b.item.status==='fits')-Number(a.item.status==='fits')||preference(b.item)-preference(a.item)||venueEvidenceScore(b.item)-venueEvidenceScore(a.item)||
    (a.match==='match'&&b.match==='match'?comparePreferences?.(a.item,b.item)??0:0));
  const selected:typeof matching=[];
  const brands=new Set<string>();
  for(const entry of matching){
    if(selected.length===3)break;
    // For an open-ended request, compare activity types instead of padding with
    // close substitutes. Specific activity requests may compare different venues.
    const brand=normalizePlaceName(entry.item.candidate.listing?.brand??entry.item.candidate.name);
    if(brands.has(brand)||(!intent.preferred.length||entry.match==='alternative')&&selected.some(previous=>previous.match===entry.match&&previous.item.candidate.category===entry.item.candidate.category))continue;
    brands.add(brand);selected.push(entry);
  }
  return selected.map(({item,match})=>({...item,
    ...(match==='alternative'?{alternativeTo:food.includes(item.candidate.category as VenueActivity)&&intent.nonFood?'an activity beyond food':intent.label??'the group’s preferences'}:{}),
    activityLabel:isHistoryMuseum(item.candidate,historyIds.has(item.candidate.id))?'History museum':undefined,
  }));
}
