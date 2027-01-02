import { budgetCheck, budgetMeaning, discoveryEvidence, placeEvidence, venueActivityIntent, venueActivityMatch } from '@fuzl/planning';
import type { AccountPreferenceValues, ChatVenueResults, GroupVisitHistory, PersonalFitRow, PlanningSummary } from '@fuzl/planning';
import { outingDiscoveryPreference, outingPreferenceFacts } from './preference-ranking.js';
import { currentVenuePrice, knownVenueClosure, overMaximum, routeModeMatches, venueEvidence } from './venues.js';
import type { ChatRoutes } from './venues.js';

// The store supplies only the current viewer's defaults and route. Copy is
// deliberately bounded and never quotes a source or exposes a threshold.
export async function personalVenueFit(venues: ChatVenueResults, summary: PlanningSummary, personIds: string[],
  values: AccountPreferenceValues | undefined, route: ChatRoutes[number] | undefined, now: number,
  visitHistory: () => Promise<GroupVisitHistory>) {
  const owned = outingPreferenceFacts(summary).filter(({ fact, id }) => !fact.guest &&
    (fact.subject.kind === 'group' || typeof id === 'string' && personIds.includes(id)));
  const scoped = { ...summary, facts: owned.map(({ fact }) => fact) };
  const intent = venueActivityIntent(scoped);
  const outingDiscovery = outingDiscoveryPreference(scoped, intent);
  const budgets = scoped.facts.filter(fact => fact.kind === 'budget').map(fact => budgetMeaning(fact, scoped));
  const travel = scoped.facts.filter(fact => fact.kind === 'travel');
  const activityOverride = owned.some(entry => entry.overridesActivity);
  const discovery = outingDiscovery ?? values?.discovery;
  const history = discovery === 'new' || discovery === 'familiar' ? await visitHistory() : undefined;
  const options = venues.selected ? venues.options.filter(option => option.candidate.id === venues.selected) : venues.options;

  function activity(option: ChatVenueResults['options'][number], evidence: ReturnType<typeof venueEvidence>): PersonalFitRow {
    const kind = 'activity';
    const { candidate } = option;
    if (candidate.category === 'any') return { kind, status: 'unknown', detail: 'The venue activity type is unknown.' };
    if (activityOverride) {
      const match = venueActivityMatch(candidate, intent, !!evidence?.historyMuseum);
      if (match !== 'match') return intent.preferred.some(request => request.history) && candidate.category === 'museum' && !evidence?.historyMuseum
        ? { kind, status: 'unknown', detail: 'The listing type is known. The requested museum focus needs checking.' }
        : { kind, status: 'conflict', detail: 'This listing differs from an activity requested for this outing.' };
      if (intent.indoor && candidate.listing?.indoor !== true || intent.youngestAge !== null && candidate.listing?.minimumAge === undefined) {
        return { kind, status: 'unknown', detail: 'The listed activity can be compared, but access requirements need checking.' };
      }
      if (intent.preferred.length || intent.indoor || intent.youngestAge !== null) return { kind, status: 'match', detail: 'The listing supports the activity requested for this outing.' };
      return { kind, status: 'info', detail: 'Using the activity guidance for this outing.' };
    }
    if (venues.query.category !== 'any') return candidate.category === venues.query.category
      ? { kind, status: 'match', detail: 'The listed activity matches this outing’s search.' }
      : { kind, status: 'conflict', detail: 'The listed activity differs from this outing’s search.' };
    if (!Array.isArray(values?.activities)) return { kind, status: 'info', detail: 'No saved activity choice to compare.' };
    return values.activities.includes(candidate.category)
      ? { kind, status: 'match', detail: 'The listed activity matches one of your saved choices.' }
      : { kind, status: 'conflict', detail: 'The listed activity is outside your saved choices.' };
  }

  function spending(option: ChatVenueResults['options'][number], evidence: ReturnType<typeof venueEvidence>, unresolvedLocation: boolean): PersonalFitRow {
    const kind = 'spending';
    const usual = values?.spending;
    const verified = !unresolvedLocation && !option.candidate.listing?.conflicts?.includes('price') && currentVenuePrice(option, now, evidence);
    const price = option.candidate.price;
    if (budgets.length) {
      const checks = verified ? budgets.map(limit => budgetCheck(option.candidate, limit, 'budget', true).status) : [];
      if (checks.includes('does-not-fit') || verified && budgets.some(limit => overMaximum(option.candidate, limit))) return {
        kind, status: 'conflict', detail: price.coverage === 'admission-only' ? 'Published admission alone exceeds an outing limit.' : 'The published total conflicts with an outing spending requirement.',
      };
      if (checks.length && checks.every(check => check === 'fits')) return { kind, status: 'match', detail: 'The published per-person total meets the applicable outing spending requirements.' };
      return { kind, status: 'unknown', detail: 'A comparable all-in price and per-person limit are needed to check this outing’s spending.' };
    }
    if (usual && usual !== 'unknown') {
      if (verified && price.currency === usual.currency && price.amount !== null && price.coverage === 'total') return price.amount >= usual.minimum && price.amount <= usual.maximum
        ? { kind, status: 'match', detail: 'The published per-person total is within your usual range.' }
        : { kind, status: 'conflict', detail: 'The published per-person total is outside your usual range.' };
      if (verified && overMaximum(option.candidate, { amount: usual.maximum, currency: usual.currency })) return { kind, status: 'conflict', detail: 'Published admission alone exceeds your usual range.' };
      return { kind, status: 'unknown', detail: 'A comparable all-in price is needed to check your usual range.' };
    }
    return verified && price.coverage === 'total' ? { kind, status: 'info', detail: 'No saved spending range to compare.' }
      : { kind, status: 'unknown', detail: 'A current all-in price has not been verified.' };
  }

  function travelFit(option: ChatVenueResults['options'][number], unresolvedLocation: boolean): PersonalFitRow {
    const kind = 'travel';
    const minutes = route?.minutes[option.candidate.id];
    const mode = route?.mode ?? 'drive';
    if (minutes == null || unresolvedLocation) return { kind, status: 'unknown', detail: 'A current private route estimate is needed to check travel.' };
    if (travel.length) {
      const checks = travel.map(fact => {
        if (!fact.mode || !routeModeMatches(mode, fact.mode) || fact.maxMinutes === null || fact.comparison === 'unknown') return 'unknown';
        return (fact.comparison === 'under' ? minutes < fact.maxMinutes : minutes <= fact.maxMinutes) ? 'match' : 'conflict';
      });
      if (checks.includes('conflict')) return { kind, status: 'conflict', detail: 'Your estimate exceeds an applicable outing travel limit.' };
      if (checks.every(check => check === 'match')) return { kind, status: 'match', detail: 'Your estimate meets the applicable outing travel limits for this mode.' };
      return { kind, status: 'unknown', detail: 'A comparable route in the requested mode and a stated limit are needed.' };
    }
    const usualMode = values?.travelMode;
    const usualLimit = values?.travelLimitMinutes;
    if (usualMode && usualMode !== 'unknown' && usualMode !== mode) return { kind, status: 'conflict', detail: 'This estimate uses a different mode from your usual choice.' };
    if (typeof usualLimit === 'number') return minutes <= usualLimit
      ? { kind, status: 'match', detail: 'Your estimate is within your usual travel limit.' }
      : { kind, status: 'conflict', detail: 'Your estimate exceeds your usual travel limit.' };
    if (usualMode === mode) return { kind, status: 'match', detail: 'This estimate uses your usual travel mode.' };
    return { kind, status: 'info', detail: 'Your estimate is available. No saved travel mode or limit to compare.' };
  }

  function discoveryFit(option: ChatVenueResults['options'][number], unresolvedLocation: boolean): PersonalFitRow {
    const kind = 'discovery';
    if (!discovery || discovery === 'unknown') return { kind, status: 'info', detail: 'No discovery choice to compare.' };
    if (discovery === 'balanced') return { kind, status: 'info', detail: outingDiscovery ? 'This outing allows familiar and new places.' : 'Your balanced choice allows familiar and new places.' };
    const visit = discoveryEvidence(unresolvedLocation ? null : option.candidate.sourceUrl, undefined, history).visit;
    if (visit === 'recorded') return discovery === 'familiar'
      ? { kind, status: 'match', detail: 'A completed group visit matches this listing.' }
      : { kind, status: 'conflict', detail: 'A previous group visit matches this listing. Your own visits are unknown.' };
    return { kind, status: 'unknown', detail: visit === 'no-recorded-visit'
      ? 'No group visit is recorded. Your own visits are unknown.' : 'There is too little matched group history to check this choice.' };
  }

  return options.map(option => {
    const { candidate } = option;
    const evidence = venueEvidence(candidate, now);
    const details = placeEvidence(candidate);
    const unresolvedLocation = !!candidate.listing?.issue || !!candidate.listing?.conflicts?.includes('address') ||
      details.evidence.listingChanged || details.addressConflict && details.addressNeedsChecking;
    const unavailable = knownVenueClosure(candidate, venues.query, now);
    return { optionId: candidate.id, rows: [
      unavailable ? { kind: 'activity', status: 'conflict', detail: 'Current venue evidence reports a closure for this outing.' } as const
        : unresolvedLocation ? { kind: 'activity', status: 'unknown', detail: 'The branch identity needs checking before activity fit can be established.' } as const
          : activity(option, evidence),
      spending(option, evidence, unresolvedLocation), travelFit(option, unresolvedLocation || unavailable), discoveryFit(option, unresolvedLocation),
    ] };
  });
}
