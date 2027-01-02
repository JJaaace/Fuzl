import {
  budgetCheck, budgetMeaning, discoveryBoosts, participantForFact, placeEvidence, proposalFactUsable,
  travelMode, travelVector, venueActivityIntent, workKey,
} from '@fuzl/planning';
import type {
  AccountPreferenceValues, AssessedPlace, ChatVenueSearch, DiscoveryPreference, PlanningSummary, VenueActivityIntent,
} from '@fuzl/planning';
import type { SearchContext } from '../places/store.js';

export interface ParticipantPreferences {
  participantId: string;
  values: AccountPreferenceValues;
}

type RankingOption = AssessedPlace & { priceSource?: string };
const travelModes = { drive: 'driving', walk: 'walking', bicycle: 'cycling' } as const;
const preferenceKinds = ['familiar', 'new'] as const;

export function outingDiscoveryPreference(summary: PlanningSummary, intent: VenueActivityIntent): DiscoveryPreference | undefined {
  const preferences = new Set<DiscoveryPreference>();
  if (intent.novelty) preferences.add('new');
  for (const fact of summary.facts) {
    if (fact.guest || (fact.kind !== 'activity' && fact.kind !== 'preference') || !proposalFactUsable(fact, summary)) continue;
    const text = fact.description ?? '';
    if (/\b(?:(?:somewhere|something) familiar|familiar (?:places?|favorites?|options?)|go back to|return to|revisit)\b/i.test(text)) preferences.add('familiar');
    if (/\b(?:balanced discovery|either familiar or new|mix of familiar and new)\b/i.test(text)) return 'balanced';
  }
  return preferences.size > 1 ? 'balanced' : preferences.values().next().value;
}

export function outingPreferenceFacts(summary: PlanningSummary) {
  return summary.facts.filter(fact => proposalFactUsable(fact, summary)).map(fact => {
    const id = participantForFact(fact, summary);
    const activity = fact.kind === 'activity' || fact.kind === 'preference'
      ? venueActivityIntent({ ...summary, facts: [fact] }, true) : null;
    const overridesActivity = !!activity && (activity.preferred.length + activity.required.length + activity.avoided.length + activity.discouraged.length > 0 || activity.indoor !== null || activity.creative || activity.calm);
    return { fact, id, overridesActivity };
  });
}

export function accountPreferenceOrder<T extends RankingOption>(
  options: readonly T[], profiles: readonly ParticipantPreferences[], summary: PlanningSummary,
  query: ChatVenueSearch, context: SearchContext, explicitDiscovery: DiscoveryPreference | undefined,
) {
  const selected = context.participation?.mode === 'available' ? new Set(context.participation.roster.filter(person => person.selected).map(person => person.id)) : null;
  const active = profiles.filter(profile => !selected || selected.has(profile.participantId));
  if (!active.length) return undefined;
  const facts = outingPreferenceFacts(summary);
  const people = active.map(profile => {
    const owned = facts.filter(entry => entry.fact.subject.kind === 'group' || entry.id === profile.participantId);
    return {
      ...profile,
      useActivities: query.category === 'any' && !owned.some(entry => entry.overridesActivity),
      useSpending: !owned.some(({ fact }) => fact.kind === 'budget'),
      useTravel: !owned.some(({ fact }) => fact.kind === 'travel'),
    };
  });
  const discovery = new Map<DiscoveryPreference, Set<T>>();
  if (!explicitDiscovery) for (const preference of preferenceKinds) {
    discovery.set(preference, new Set((['fits', 'needs-checking'] as const).flatMap(status =>
      [...discoveryBoosts(options.filter(option => option.status === status), preference)])));
  }
  const travel = context.travel;
  const travelIds = travel?.scope.roster.filter(person => person.selected).map(person => person.id) ?? [];
  const flexibleLimits = facts.filter(({ fact }) => (fact.kind === 'budget' || fact.kind === 'travel') && fact.strength === 'flexible');
  const evidence = options.map(option => {
    const place = placeEvidence(option.candidate);
    const minutes = travel && !place.evidence.listingChanged && !(place.addressConflict && place.addressNeedsChecking)
      ? travelVector(travel, workKey(option.candidate), place.effective.address, query) : null;
    const price = option.candidate.price;
    const knownTotal = !!option.priceSource && price.coverage === 'total' && price.basis === 'per-person' &&
      price.amount !== null && !option.candidate.listing?.conflicts?.includes('price');
    return { option, minutes, knownTotal };
  });
  const currencies = new Set(evidence.filter(option => option.knownTotal).map(option => option.option.candidate.price.currency));
  const comparableRoutes = evidence.some(option => option.minutes !== null);
  const scores = new Map(evidence.map(({ option, minutes, knownTotal }) => {
    const price = option.candidate.price;
    const savedScores = people.map(person => {
      const { values } = person;
      const amount = knownTotal ? price.amount : null;
      const duration = minutes?.[travelIds.indexOf(person.participantId)];
      const savedMode = values.travelMode && values.travelMode !== 'unknown' ? travelModes[values.travelMode] : null;
      const preferences: number[] = [];
      if (person.useActivities && Array.isArray(values.activities)) preferences.push(Number(values.activities.some(category => category === option.candidate.category)));
      if (person.useSpending && values.spending && values.spending !== 'unknown' && currencies.has(values.spending.currency)) {
        const { currency, minimum, maximum } = values.spending;
        preferences.push(amount === null || price.currency !== currency ? 0 : amount >= minimum && amount <= maximum ? 1 : -1);
      }
      if (person.useTravel && comparableRoutes && travelIds.includes(person.participantId) &&
        (savedMode ? travel?.setup.mode === savedMode : typeof values.travelLimitMinutes === 'number')) {
        preferences.push(duration === undefined ? 0
          : typeof values.travelLimitMinutes !== 'number' || duration <= values.travelLimitMinutes ? 1 : -1);
      }
      const boosts = values.discovery === 'familiar' || values.discovery === 'new' ? discovery.get(values.discovery) : undefined;
      if (boosts?.size) preferences.push(Number(boosts.has(option)));
      return preferences.length ? preferences.reduce((sum, value) => sum + value, 0) / preferences.length : 0;
    });
    const outingScores = new Map<string, number>();
    for (const { fact, id } of flexibleLimits) {
      let vote: number | undefined;
      if (fact.kind === 'budget' && knownTotal) {
        const status = budgetCheck(option.candidate, budgetMeaning(fact, summary), 'budget', true).status;
        if (status !== 'needs-checking') vote = status === 'fits' ? 1 : -1;
      }
      if (fact.kind === 'travel' && minutes && fact.maxMinutes !== null && fact.comparison !== 'unknown' &&
        (fact.mode?.toLowerCase() === 'bicycle' ? 'cycling' : travelMode(fact.mode)) === travel?.setup.mode) {
        const duration = fact.subject.kind === 'group' ? Math.max(...minutes) : minutes[travelIds.indexOf(id ?? '')];
        if (duration !== undefined) vote = (fact.comparison === 'under' ? duration < fact.maxMinutes : duration <= fact.maxMinutes) ? 1 : -1;
      }
      // Repeated limits from one participant contribute once per dimension.
      const key = `${fact.kind}:${id ?? 'group'}`;
      if (vote !== undefined) outingScores.set(key, Math.min(vote, outingScores.get(key) ?? vote));
    }
    return [option, {
      outing: [...outingScores.values()].reduce((sum, vote) => sum + vote, 0),
      total: savedScores.reduce((sum, score) => sum + score, 0),
      least: Math.min(...savedScores),
    }] as const;
  }));
  // If the saved fields offer no distinction, preserve the usual comparison.
  const first = scores.values().next().value;
  if (!first || [...scores.values()].every(score => score.total === first.total && score.least === first.least)) return undefined;
  return (a: T, b: T) => {
    const left = scores.get(a)!, right = scores.get(b)!;
    return right.outing - left.outing || right.total - left.total || right.least - left.least;
  };
}
