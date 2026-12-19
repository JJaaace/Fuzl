# Recommendation relevance — December 18, 2026

## Behavior

With a deliberately selected area, **Make a plan** uses the existing source-linked conversation and shared planning facts. No category or venue is required. Date/time/category controls remain optional in **Refine**, and the existing timing picker and availability checks are unchanged.

Previously named activities added a small score while unrelated nearby listings could fill the remaining cards. The planner now derives a small activity intent from current, usable activity/preference facts. Historical, conflicting, unattributed and unsupported-source claims cannot narrow discovery. A firm activity must match; another person's openness does not relax it. Firm exclusions also remain in force. A specific request keeps matching activities together. Explicitly flexible suggestions can have a separate **Optional alternatives** section, with the different activity stated. There are at most three cards in total.

Open-ended requests choose varied activity types from the existing museum, park, café, bowling and restaurant catalog. A low-key preference searches museums, parks and cafés as possibilities. This is not evidence that a particular venue is quiet. Open searches show at most one card of each activity type; sparse coverage produces fewer cards. Existing fit categories and deterministic assessment run before selection. Evidence distinguishes candidates within those boundaries; existing ranking order resolves ties. Unknown price, hours, accessibility and travel remain unresolved. An unverified trip does not become a verified fit.

For **history museum**, a generic museum category is insufficient. Matching uses an explicit history-museum listing name (excluding natural-history titles) or dated, branch-matched official activity evidence in the existing reviewed registry. Old State House and Old South Meeting House have this evidence, checked December 18 against their [official Old State House page](https://revolutionaryspaces.org/discover/old-state-house/) and [Old South Meeting House page](https://revolutionaryspaces.org/discover/old-south-meeting-house/). The source is accessible inside the card's evidence control. Unidentified museum themes cannot pad the primary comparison. These two reviewed matches do not establish general museum subtype, price, photo or atmosphere coverage nationwide.

No match produces a short explanation and an explicit Refine action, such as widening the radius while keeping the requirements. Private constraints can exclude a candidate, but private amounts, owners and notes do not enter these explanations or discovery requests. Confirmed outings stay separate from new comparisons. Voting, polling/live tally updates, ownership, organizer approval and request recovery use the existing systems.

## Request bound and limits

The existing [Geoapify Places request](https://apidocs.geoapify.com/docs/places/) supports multiple category filters. This change keeps one area lookup, at most one extraction and one Places request limited to 20 listings. It adds no search loops, automatic retries, provider fallback, new credentials or services. Category filters contain no chat, private budgets or origins. No migration. Personalized travel and broader photo coverage are deferred.

Category and preference interpretation is a deterministic, bounded English vocabulary, applied after source validation. It is not a general semantic or popularity search. “Hidden gem,” “unique” and “quiet” are desired qualities, not provider-supported claims; the cards say they need checking. The nearest 20 listings are not exhaustive, and listing names/registry entries do not cover every museum subtype. Successful live recommendation quality for these new rules remains unverified.

A firm activity outside the supported catalog, or incompatible firm activity categories, stops before Places instead of silently becoming an open-ended search. The response asks for review of those requirements. A private-only exclusion remains generic and does not reveal which person or private detail caused it.

## Fixture demo

Run `npm run dev`. Open one of these URLs, then choose **Make a plan**:

- [Open-ended preferences](http://127.0.0.1:5173/?design=chat&venues=1&relevance=open): three different synthetic activities, unknown travel and separate admission/total cost.
- [Specific history museum](http://127.0.0.1:5173/?design=chat&venues=1&relevance=specific): one matching synthetic museum.
- [Flexible museum suggestion](http://127.0.0.1:5173/?design=chat&venues=1&relevance=flexible): museum first, separate optional alternatives.
- [No matching history museum](http://127.0.0.1:5173/?design=chat&venues=1&relevance=no-match): no unrelated cards; **Refine the search** opens the existing controls.

All four are manually authored local development scenarios with simulated identities, venues and replies. Each includes an explicit proposed future window so the relevance demo stays usable after the real planner's late-day cutoff. That window and its source are frozen when the fixture is created. They make no planning-provider calls. They are not production acceptance evidence.

## Verification

Typecheck (including the root Vercel function entry), lint and builds passed. Offline suite: **458 passed, 19 database-only skips**. Disposable PostgreSQL: **105 passed**, cluster removed. The existing native comparison database test exercises both accounts voting and changing votes, matching persisted tallies, ownership, private routes, explicit confirmation and new proposals retaining the prior confirmed venue. Its synthetic extraction now preserves “Could do bowling” instead of stripping that flexibility. New API tests cover open-ended diversity, specific history, firm/flexible/excluded activities, sparse results, source scope, private activity filtering, bounded category requests, budget exclusions and unknown values. New DOM tests exercise the new fixture flow, changing votes, unchanged applied venue receipts after generation, actionable no-match recovery and confirmation of a flexible alternative. A confirmed alternative displays as the chosen shared plan, without an optional-alternatives heading or description.

Real local Chrome: inspected screenshots for all four states at **1280 × 900** and **390 × 844**, checked console/page/request errors and page overflow, and opened Refine using keyboard Enter. Initial fixture source mapping and an incorrect demo message were corrected; the alternative heading now sits outside its grid so a lone primary card has a readable width. Repeated final checks found no unexpected errors or horizontal overflow. Screenshots are under ignored `artifacts/beta/relevance/`. Reduced-motion fixture checks also ran. These are emulated viewports, not physical phones or Safari.

An intermediate disposable run hit an existing raw-string privacy assertion. A synthetic fractional timestamp reproduces its private-amount substring collision. The test now supplies a fixed response clock; its exact amount/name privacy assertions remain unchanged. No production privacy code was relaxed. Other intermediate failures were fixture expectations or test typing corrected before the final run.

**User-reported hosted evidence before this change:** live venue options appeared and both accounts could vote and switch votes with matching updates without reloading. This task did not repeat that live check, modify the confirmed plan, or use live Gemini/Geoapify requests. Real Safari, device checks and live recommendation relevance under the new rules remain pending. Existing bundle-size advisory remains.

## Changed files

| Purpose | Files |
| --- | --- |
| Shared intent, selection and fixtures | `packages/planning/src/venue-relevance.ts`, `venue-relevance-fixtures.ts`, `chat-venues.ts`, `index.ts` |
| Server integration and evidence | `apps/api/src/chat/venues.ts`, `planning.ts`, `venue-sources.ts`, `fixtures.ts`, `venues.test.ts`; `apps/api/src/extraction/prompt.ts` |
| Deterministic privacy test clock | `apps/api/src/places/database.integration.test.ts` |
| Cards, fixture entry points and regression tests | `apps/web/src/chat/ChatVenueCards.tsx`, `chat.css`, `ChatDemo.tsx`, `demo.ts`, `chat.test.tsx` |
| Documentation | `docs/CHAT_VENUES.md`, `docs/PROGRESS.md`, this report |
