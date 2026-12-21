# Recommendation flow reliability — December 21, 2026

## Recorded failures and trace

Read-only hosted inspection used the nine original Weekend messages, two active signed-in identities, content version 11, shared revision 0. No plan was confirmed in this thread. The other confirmed plans were outside this work.

| Eastern time | Receipt | Completed stages | Actual stop |
| --- | --- | --- | --- |
| Dec 20 8:07:05 PM | `22559d47-c561-41e5-b239-34215d27385e` | Resolved area, Gemini extraction, source validation | Both personal schedule starts null, ends 16:00, yearless Dec 26. Default 17:00 outside the window. No venue search. |
| Dec 21 9:33:19 AM | `a52b1f1e-ee4e-4752-b473-3754b3b226ed` | Geoapify area lookup | Request digest matches `Columbus OH`, no override. No comma meant state was missing from structured geocode; two results labelled Columbus OH (Franklin County and US) forced choice. Zero extracted messages. |
| Dec 21 9:33:29 AM | `0d51112d-2d5c-4426-8114-0c0611effe79` | Selected area, nine eligible message references | Extraction HTTP 503, terminal failed. No validated model result or venue discovery. |
| Dec 21 9:33:44 AM | `110dc707-1815-4e2f-a8f7-6df511c3e85e` | Selected area, nine eligible message references | Exact diagnostic `cf889fcc-524e-4a09-9dc6-d84bc28c2de4` records `provider_http`, `http_response`, upstream HTTP 503 / `UNAVAILABLE` / `provider_service_failure`, app HTTP 502, extraction stage. Backend model `gemini-3.5-flash-lite`. Production log at 9:33:49 AM, about 5.1 seconds after receipt creation. No token usage, candidate or finish reason available from HTTP error. |

The historical time error preceded the shared-suffix fix at `38e2ed0`. The raw successful provider output is unavailable. The prior validator reproducibly stripped 14:00 from a shared PM suffix, and the earlier stored extraction omitted both starts. The current strict replay of the original summary and message references independently revalidates both personal windows. The source-version list and private-context hash match the current thread. Calendar hints remain identical across midnight. Proposed 2026-12-26 14:00–16:00 America/New_York; personal caps 25 and 20, effective USD 20 ceiling; two 30-minute driving constraints; indoor category restriction. The canonical exact year remains unresolved and facts remain unreviewed. The actual text names Columbus without a state, but the later explicit area receipt proves Columbus OH by the original request digest. No provider call or writes during diagnosis.

Google's [troubleshooting guide](https://ai.google.dev/gemini-api/docs/troubleshooting) and developer [503/429 explanation](https://discuss.ai.google.dev/t/handling-429-503-errors-from-the-gemini-api/124640) distinguish unavailable service from rate/quota exhaustion. No global incident, billing configuration failure or app deadline is established by this response. No automatic retry or alternate provider.

## Changes

- Native Make a plan can request a conversation-derived area. The backend uses a conservative explicit outing phrase, excludes personal origins and conflicting destinations, and asks one compact question when evidence is insufficient. An unchanged legacy area clarification can recover the earlier state-qualified submission only when its request hash matches; new receipts retain the search intent. State suffixes without punctuation are normalized. Nearby duplicate exact city/state/time-zone records are coalesced, while different cities/states, far-apart rows and ambiguous matches require clarification. The search center is still provider-supplied.
- Validated extraction is reused for identical message versions, session/shared/content revisions, context hash and reference date. For initial legacy receipts, source quotes and stable identities are rechecked, the canonical validator runs again, and across midnight every schedule date hint must agree. No stale plan, unchecked provider content, or edited quote is recycled. Fresh fit, timing, source and private checks still run on every new comparison. Reuse is visible in the chat reply. Failed HTTP receipts retain only safe technical diagnostics. Pending/duplicate/stale/cancelled protections remain.
- A firm indoor preference excludes outdoor park candidates without proving a venue's actual indoor accessibility. One listing page is searched. An exact OSM attraction tagged `fee=no` may show zero admission with other costs unknown; conflicting/conditional tags and unsupported price fields remain unknown. The specific OSM listing is linked and distinguished from reviewed official pricing. Confirmation still validates evidence freshness and firm constraints. [Geoapify Places](https://apidocs.geoapify.com/docs/places/) · [OSM fee tag](https://wiki.openstreetmap.org/wiki/Key:fee). Broader official cost, date-specific hours, travel and photo coverage remain incomplete.
- Warm public-area results have a bounded two-minute cache. Native 9-message extraction has an 8,000-token floor, scaled by message count/input length up to the existing 16,000 maximum. Compact extraction instructions, minimal thinking, 30-second native extraction deadline, 6.5-second area/discovery deadlines, 45-second planner budget inside the existing 55-second client and 60-second host deadlines. A late result cannot publish after cancellation/deadline. Optional photo lookup overlaps the final mandatory revision read and has a two-second ceiling; missing photo evidence is honest. No additional AI selection for venue generation. Safe stage logs record elapsed milliseconds, extraction size, provider usage/call counts and outcome. No credentials, raw messages, origins or private limits in logs.

## Verification

530 offline passes / 21 DB-only skips; 107 disposable PostgreSQL passes; typecheck, lint and build passed. The Weekend integration uses the real Gemini envelope/schema/source adapter, real Geoapify resolver/listing adapter, actual ChatPlanner and disposable PostgreSQL with synthetic HTTP responses. Three distinct indoor cards, no park, no invented total, unchanged private canary, valid source-linked date/time/caps, zero-fee listing evidence, duplicate replay and changed-content 503 verified. Existing voting, confirmation, source-validation, truncation/cancellation/late results and conflict tests pass. New optional enrichment test uses a photo promise that never settles and publishes a complete comparison under the cap. No hosted DB mutation or live API during implementation.

| Fixture stage | Fresh elapsed | Cached repeat |
| --- | ---: | ---: |
| Receipt begin + context | 9 ms | 4 ms |
| Destination | 1 ms | 0 ms |
| Extraction | 5 ms | 0 ms |
| Validation + timing | 2 ms | 1 ms |
| Discovery | 2 ms | 1 ms |
| Fit | 9 ms | 9 ms |
| Enrichment + revision | 3 ms | 2 ms |
| Receipt | 4 ms | 3 ms |
| Total | 35 ms | 22 ms |

Synthetic usage 1,100 input / 915 output tokens, 4,085-byte validated summary, one simulated Gemini and two simulated Geoapify HTTP requests. Repeat zero Gemini and one simulated Geoapify call. Deliberately stalled photos published in 2,040 ms; changed content induced a single 503 and stopped before venue discovery in 13 ms. These measurements are fixture execution on the Mac, not external API latency. Chrome fixture failure then deliberate retry shows three cards at 1366 and 390 px, zero overflow, errors or provider requests; click-to-visible cards 0.66/0.62 s (script includes a 500 ms settling wait). Real physical-phone and travel routing remain pending.

## Meeting backup and acceptance

Use the already-running local offline fixture at http://127.0.0.1:5173/?design=chat&venues=1&relevance=open. Click Make a plan; the Plan view labels its fictional venues and estimates. Vote/change vote, review and confirm within this fixture if demonstrating. For an authentic saved-result demonstration use the existing confirmed Boston Old State House plan with its original unresolved fields. No fabricated venue photo, cost or booking. One separately authorized hosted planning acceptance after the verified release; stop on failure and inspect the resulting receipt.
