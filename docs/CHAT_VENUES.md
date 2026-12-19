# Preference-first venue comparisons

In a saved conversation, discuss the outing and choose **Make a plan**. With an outing area already selected, Fuzl starts immediately. If the area is missing, it asks for a US city/state or five-digit ZIP. Use **Refine** to change the date, start, end, radius, time zone, or activity filter. **Open to ideas** is the default. The optional preference note is posted to the chat when you start planning so other members can see it and review its source.

The server uses the resolved area's local date as the extraction reference unless the organizer supplied a conversation reference date. It keeps explicit future times and chooses a start inside usable availability windows. When the chat has no usable timing, it proposes today at 5 PM or later, leaving at least an hour and rounding generated times to the next half-hour. When the earliest practical default is after 9 PM, Fuzl offers tomorrow and waits for a choice. Past times, ambiguous dates and incompatible windows stay unresolved. No proposed time establishes attendance.

The search uses possible activity types from the chat. For example, a quiet outing can suggest parks, museums, and cafés without treating any venue as verified quiet. Geoapify receives the area, radius and category filters. It does not receive chat, budgets, or origin notes. Gemini receives at most one bounded source-linked extraction per generation when there are eligible messages. A normal search uses one area lookup and one Places request. Ambiguous areas stop after lookup and impossible timing stops before Places. Private session constraints are evaluated server-side.

The cards compare up to three venues. Specific requests prioritize the requested activity; explicit flexible alternatives appear separately. Open-ended searches favor different activity types and sparse listings produce fewer cards. Category alone does not verify atmosphere or a museum subtype. Members can change their votes. The organizer reviews the evidence and explicitly confirms the chosen venue. Further planning requests keep the previous confirmed outing visible. Booking and publication to a separate guest plan remain explicit. [Relevance rules, fixture demos and verification](RECOMMENDATION_RELEVANCE.md).

## Venue evidence and limits

Set `VENUE_SEARCH_ENABLED=true` and `GEOAPIFY_API_KEY` privately in the backend alongside Gemini configuration. Existing plan limits and deliberate retry behavior still apply. See [Geoapify Places](https://apidocs.geoapify.com/docs/places/places) and [pricing](https://www.geoapify.com/pricing/).

Geoapify listings alone do not establish total cost, exact photos, or dated hours. Fuzl uses a small reviewed registry for the exact Boston listings identified during hosted acceptance. The Old State House and Old South Meeting House have public adult admission, official visitor directions, regular hours and licensed exterior photos. Admission is labeled separately from total per-person cost. The Faneuil Hall museum's published weekend closure is checked in its local time. Published regular hours cannot confirm availability or special opening on the outing date. This reviewed coverage is local to those matched listings. Unknowns remain visible, and unmatched photos show **Photo unavailable**.

New comparisons can also resolve exact-place Wikimedia photographs through provider-linked OSM/Wikidata identities. This is a reusable path, not nationwide commercial photo coverage; unsupported matches still show Photo unavailable. [Photo matching, rights, request bounds and actual verification](VENUE_PHOTOS.md). Older confirmed snapshots are not refreshed.

The optional backend `FUZL_VENUE_EVIDENCE_JSON` replaces the bundled registry. Entries match provider ID, name, address and coordinates. Support may include:

- `photo` with original HTTPS Wikimedia Commons image, corresponding file page, contributor credit and `CC BY 2.0`, `CC BY 4.0`, `CC BY-SA 4.0`, `CC BY-SA 3.0` or `CC0 1.0`.
- `price` with amount, currency, coverage (`total` for a supported all-in per-person price, or `admission-only`), check date and source URL.
- `visitor` with official visitor address, check date and source URL. The provider listing remains available for comparison.
- `hours` with venue time zone, weekdays known closed (0 = Sunday), optional regular start and end, check date and source URL.

Pricing, directions and hours expire after seven days. The photo remains linked to its license and is re-used only on the exact listing match. No source crawling or new paid provider was added.

A signed-in member can open **Where are you starting from?** on Plan. **Use my current location** takes one deliberate browser snapshot; ZIP, neighborhood and optional address entry remain available. Driving, walking and cycling reuse Geoapify. Each person sees only their own estimate unless another member explicitly shares minutes. Optional tab-only remembering is separate from sharing. Origins never enter Gemini or group responses. [Personal travel, privacy, cache rules and exact fixture demo](PERSONAL_TRAVEL.md).

## Local demo

Start `npm run dev` and open [the venue demo](http://127.0.0.1:5173/?design=chat&venues=1). The Boston area is already set. Choose **Make a plan** and compare the synthetic options. Use the timing chip to open **Refine** and try a 1 PM start, then use **Where are you starting from?**, vote, and **Review choice → Confirm shared plan**. The fixture uses the outing’s local clock and makes no planning-provider calls. The hosted authenticated path requires its existing accounts and configuration.

## Boston budget-citation verification

The December 17, 2026 production attempt (`583ba163-5ff4-4007-be04-e20aa9b1e8c7`) returned HTTP 502 `invalid_output` during extraction. The matching server event was `source_validation` / `facts[6].fact.amount` / `number_not_in_quote`. The model supplied a numeric cap with no matching number in that fact's cited quotes. The diagnostic does not retain the amount, quote or raw response. The search produced no new venue choices. Old State House remained confirmed at shared revision 1.

The extraction prompt and Gemini budget field descriptions now direct the model to cite the original line stating the limit, even when a later message says to keep the previous limit. If the original amount or currency is missing from the bounded context, it stays unknown. Validation still rejects a numeric claim that fails its source check. The synthetic regression checks valid and invalid citations through the Gemini adapter with intercepted responses. The disposable database check verifies that a rejected extraction creates a failed receipt, stops before venue search and preserves the existing confirmed plan.

Once the fix is deployed, verify with a single deliberate **Make a plan** request in the existing **Boston venue acceptance** chat. Reuse the synthetic museum conversation when its December 19, 2026, 12:30–1:30 PM Eastern window is still in the future. Confirm the earlier numeric limits are in the chat, followed by a reminder to keep those limits. If the window has passed, use one new explicitly dated future window. Start directly from Chat with the default **Open to ideas** setting. Check the returned timing and that each extracted budget cites the original speaker’s numeric line. Check venue evidence where available and leave the old confirmed plan in place. Stop after that one request. On failure, record the sanitized error reference and stage only. On success, any two-account vote checks use the resulting comparison and require no additional planning request.

## Boston time-review diagnosis

The December 17 `78ab8f7` live receipt reached **Choose a time**. The stored request fingerprint matched the default Boston intent with no date, start or end overrides and zone `America/New_York`. The extraction kept `2026-12-19`, `12:30`–`13:30`, linked to the original native message, with an unknown availability subject. Another member's attributed availability had an end of `14:00` and no start. A historical copy of that cutoff was ignored. The proposed window falls within the current cutoff.

The picker previously excluded the proposed window because its availability subject was unknown. It took the date and `14:00` end from the attributed claim and generated a `17:00` start. This hit the `end <= start` condition. A single current, complete proposal with a recorded native sender can now supply the search window. Attributed facts remain the source of personal availability. The picker checks those limits against the proposal and gives specific explanations for an end time that leaves no room for a suggested start, conflicting availability, past starts and invalid local times. Old State House and its saved summary stayed at revision 1. The replay and regression used no live provider requests.

**December 18 budget correction.** The earlier report of two available limits came from a diagnostic SQL query that included a null `regexp_match` result as a budget row. Inspection of the source messages found one explicit limit, USD 25, and the later reminder. The stored extraction retained that limit as current with its original source. The corrected diagnostic excludes null matches. No budget was dropped in that receipt. The combined synthetic regression checks both the reminder and the 12:30–13:30 proposal, including separate people with different supported currencies. Budget and source validation remain in force.

## Recovering a planning request

If a planning POST fails, Fuzl reads the original request receipt once. This read performs no provider request. A stored failed receipt is terminal, releases the planning block and offers an explicit Retry where the server permits it. A pending receipt or unavailable status keeps the original request under **Check request status**. That action reads the same receipt and never starts another plan. The heading shows the available recovery action. It no longer asks the user to try again while retry is blocked.

Production reference `31fa0b7b-3646-42b4-8a36-23f5aa737423` matched upstream HTTP 503 `UNAVAILABLE` from Gemini. The server had already stored a failed, retryable extraction receipt and cleared its active lease. The browser previously treated every provider 5xx as an uncertain outcome until a manual status read. The corrected workflow resolves that mismatch through the receipt. Existing confirmed plans stay visible during failure and recovery. Provider availability and successful venue discovery require their own live acceptance evidence.

## Plan comparison presentation

[Task 4 comparison guide](PLAN_COMPARISON.md) records compact Current plan/new options, shared timing, personal travel controls, vote/review behavior, fixture evidence and the single prepared combined acceptance checklist. No confirmed evidence is silently refreshed.
