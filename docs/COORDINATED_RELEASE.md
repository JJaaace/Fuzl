# Coordinated planning and travel-feedback release

December 19, 2026. This joins the previously local [availability/relevance correction](AVAILABILITY_CORRECTIONS.md) and [personal-travel feedback](PERSONAL_TRAVEL.md#location-feedback-investigation--december-19-2026-local-follow-up). Older local-checkpoint statements in those dated reports describe their original observation; this release verifies the combined tree.

## Included behavior

- Source-linked, participant/sender-scoped schedule corrections; qualified search-year proposals without inventing confirmed dates; original numeric limits/currencies and sources retained. Another identity's firm availability remains in force.
- Named shared availability review with individual dates/windows, guest/account/organizer distinctions and direct **Review people** / **Update my availability in Chat** actions. Duplicate names confer no identity or permission. Historical-only incoming facts cannot erase current constraints.
- The combined review caught a response-boundary bug: a long timing explanation could exceed `choose-time.message`'s 250-character limit. The limit is preserved. A short summary plus a validated, bounded schedule-only review list carries details, including a 20-person/60-fact regression. No private budgets, notes or origins enter it.
- Server rejection and visible review guidance for timing-inconsistent unconfirmed comparisons. Existing confirmed snapshots, revisions, voting ownership, private-route visibility and organizer approval remain protected.
- History-museum specificity, with unrelated museums excluded or explicitly optional when alternatives are permitted; fewer relevant results are valid. Smaller Plan heading/time/caveats, no repeated generic fit text, and optional travel setup below cards with direct card access.
- Visible locating → routing → success/error feedback, references, manual entry, status-only recovery and deliberate retry outside collapsed details. Cards mirror actual request state. Single location snapshot, 15-second silent-callback safeguard, stale scope protection and same-person token-refresh recovery preserve temporary/private origins and separate sharing/remembering.

No migration, dependency, paid service, provider fallback, permission grant or hosted roster change is included.

## Evidence distinctions

1. **Date selection:** the old server's incorrect December 19 selection was reproduced from the stored source-linked summary and null timing intent, then corrected locally. The two later account dates were unknown because their sources omitted a year; borrowing the older guest's exact date for their clocks was incorrect. Corrected replay reports the remaining participant conflict rather than discarding it. Raw successful model output was not retained, so provider-null versus validator removal is unknown.
2. **Location:** the original geolocation callback outcome remains unknown. A reported permission grant does not prove a usable snapshot arrived.
3. **Routing:** read-only receipts and the inspected production POST window contained no routing submission/result for that attempt. Live route success remains unverified. All browser location/route results in this release are fixtures.
4. **Confirmation:** read-only before/after checks compare the existing confirmed venue snapshot and shared revision. Release actions must leave Old State House revision 1 unchanged and new options unconfirmed.

The third active guest was identified directly to the user, read-only, by display name, browser-guest status and availability-message excerpts. Raw guest messages, credentials, origins and invitation links are not copied into these release notes. The user will decide whether it is an obsolete test identity; no identity is merged, removed or ignored automatically. Reviewing/removing chat access and deliberately reviewing the planning roster/facts are distinct actions.

## Combined verification

The release runs **`npm test`, `npm run test:db`, `npm run typecheck`, `npm run lint`, `npm run build`** sequentially against the reconciled tree, rather than adding earlier independent totals. Final offline count: **506 passed, 19 DB-only skipped**. Disposable PostgreSQL: **105 passed**, with its owned cluster removed afterward. Type checking, lint and builds must all pass before commit. Existing bundle-size advisory remains.

Chrome MCP and Playwright WebKit exercise the reconciled comparison, travel progress/failure/recovery and named-conflict flows at desktop and 390px: vote switching/shared fixture counts, explicit confirmation followed by new options, unknown costs, private fixture routes, missing/broken images, keyboard links/manual input, reduced motion and overflow/error checks. Screenshots are visually inspected. Ignored evidence: `artifacts/beta/coordinated-release/`. WebKit is not real Safari; a viewport is not a physical phone. No live planning, discovery or routing request is needed or performed during verification.

Deployment status and commit ID are recorded separately in the verified release handoff after push/Vercel completion; a local test pass or public health response is not authenticated hosted acceptance.

## One later controlled acceptance — prepared, not run

Only after the user clarifies the guest identity and explicitly reviews how that decision is reflected in the intended roster/availability:

1. Reload the existing Boston chat. Keep the existing numeric budget evidence and explicit **December 26, 2026, 12:30–1:30 PM Eastern** statements. Click **Make a plan once**. It must preserve those clocks, avoid December 19, retain supported budget sources and either show relevant concrete options or a specific named conflict. On error/conflict, stop; do not Retry.
2. If a current valid comparison appears, click **Use my current location once** on one signed-in account. Observe finding location → calculating → personal card estimates, or a clear visible explanation/reference and manual/status recovery. Stop on failure; no automatic repeat or second origin request. This is one intentional origin/mode request (the adapter may route up to three targets). Permission alone is not success.
3. Leave new options unconfirmed and reopen **Current plan**: Old State House must remain confirmed at revision 1. Record the comparison/request reference and actual result, including unknown costs/hours/photos/travel. No new group or invitation test is needed.

This check is prepared for later, not executed by the release. Broader photo coverage, physical Safari GPS/keyboard and hosted two-account personal-travel consistency remain separate gaps.
