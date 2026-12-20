# Plan comparison — Task 4

[Oasis/intro pass](PLAN_OASIS.md) updates the visual presentation and returns compact starting-point controls near the header. The dated Task 4 layout below is historical; the shared data, source, privacy and approval contracts remain in place.

[Coordinated release and bounded acceptance](COORDINATED_RELEASE.md) reconciles subsequent date/relevance/layout and personal-travel fixes.

For the December 19 timing/relevance follow-up and local verification, see [Availability corrections](AVAILABILITY_CORRECTIONS.md). Optional travel setup now follows the cards and opens directly from their starting-point actions.

The native Conversations **Plan** tab uses the existing recommendations, personal travel, photo evidence, vote and organizer-approval contracts. This pass changes presentation and recovery feedback; it adds no provider, migration, dependency or hosted write.

## What changed

- One shared proposed window, in the outing's time zone, appears above options with **Change** opening existing Refine. Only differing venue-local clocks repeat on cards. An empty comparison retains its searched window.
- A confirmed venue stays in a compact expandable **Current plan** when new suggestions or a pending request coexist. New options explicitly leave it unchanged until organizer confirmation. Opening the old snapshot does not refresh its evidence.
- One, two and three cards have bounded desktop widths and become one column on phones. Cards retain consistent contained photo/fallback areas, creator/license links, short addresses with map/full-address access, actual cost qualifiers and the viewer's personal travel state.
- Shared nonblocking unresolved checks appear once above the cards. Distinct uncertainty and known firm conflicts stay visible; no checks are upgraded. Admission, total cost, zero, missing currency and group prices remain different. Generic “Matches the activity and search area” / “Still needs checking” copy is removed.
- Each card has one **Details** disclosure for source quotes/evidence, full venue links, group-visible travel and checks. Existing private-route visibility is unchanged. The own-row also hides a stale estimate immediately after an origin/mode edit.
- Voting has text/checkmark plus `aria-pressed`, live counts and predictable actions. Organizer **Review choice** becomes primary for the voted option; members see waiting guidance. Choosing still opens the existing explicit source/uncertainty review. Votes are not RSVPs, and confirmation books nothing.
- **Use my current location** is visible alongside manual setup. The Geoapify routing disclosure stays visible before submission. A successful route collapses setup to a compact start/mode control, restores keyboard focus when appropriate and keeps remembered-origin consent separate from sharing minutes.
- The existing request-status/retry controls are consolidated in Plan. A failed request no longer also displays the initial empty-plan invitation. A previous usable comparison and confirmed snapshot remain accessible. Receipt checks and server authorization/retry safeguards are unchanged.

## Files

`apps/web/src/chat/ChatVenueCards.tsx`, `venue-presentation.ts`, `PersonalTravel.tsx`, `ChatPlanPanel.tsx`, `ChatRoom.tsx`, `chat.css`; developer fixtures in `demo.ts` / `ChatDemo.tsx`; regressions in `chat.test.tsx` / `venue-presentation.test.ts`. No backend or shared-contract changes.

## Verification — December 18, 2026

**Automated:** 487 offline tests passed (19 DB-only skips), typecheck, lint and production builds passed. Tests cover cost/currency/zero/total distinctions, shared versus differing local clocks, one/two/three options, visible firm conflicts, stale own-route rows, failed-request recovery and unchanged confirmation through new proposals. The disposable database suite was not rerun for this frontend-only pass; Task 3's 105 passes are prior evidence, not a new Task 4 result. The existing large-bundle advisory remains.

**Rendered fixtures:** isolated Chrome MCP and Playwright WebKit at 1366×900 / 1440×960 and 390×844. Inspected screenshots of one/two/three options, long names, landscape/portrait/missing/broken diagnostic images, unknown cost, firm conflicts, vote switching and shared tallies, organizer/member controls, confirmed/current+new states, initial/loading/cancel/error/empty states, distinct 10/15-minute private fixture routes, unavailable travel, approximate device snapshot, keyboard Details/Change/focus restoration and reduced motion. No observed console/page errors, unexpected failed requests or document overflow. One card measured 410 px wide; two measured 353 px each; three approximately 332–351 px each. Card height decreased about 135 px after visual refinement. Local screenshots/logs are under ignored `artifacts/beta/plan-polish/`.

Diagnostic images explicitly say they are not venue photographs; these screenshots do not prove live photo coverage. Browser geolocation/routing/identities were simulated. A narrow viewport is not a physical phone, and WebKit is not real Safari. No live Gemini, routing, Geoapify or photo-source requests, emails or hosted plan mutations ran during this task. Real OS permissions/keyboard and authenticated production behavior remain separate acceptance gaps.

## Local demo

Run `npm run dev`, then open `http://127.0.0.1:5173/?design=chat&venues=1&relevance=open&photos=1` → **Make a plan**. This is offline. Add `&compare=one`, `two`, `long`, `conflict` or `windows` for targeted presentation fixtures. `&relevance=no-match` exercises the empty comparison. Expand **Local demo · simulated chat** to switch actor, response or routing state; close that development menu before interacting with the page on a phone width.

Vote → **Review choice** → explicitly check review approval → **Confirm shared plan**. From Chat make another fixture proposal: **Current plan** stays compact above **New options**. Change to Sam to vote or enter another private fixture ZIP. Use response/routing error controls only in this demo. These actions never call real providers or create a real invitation.

## One combined live acceptance checklist — Tasks 1–4 (prepared, not run)

Completed evidence already includes the user's real phone invitation/join/message/plan reopening and live vote switching without reload. Do not repeat invitation setup or create another group. The current release still needs the following bounded authenticated check:

1. In the existing two-account Boston chat, keep its selected area, supported numeric spending statements and current confirmed **Old State House revision 1**. If no agreed future window is already present, add only one timing update for **Saturday, December 26, 2026, 12:30–1:30 PM Eastern**, keeping prior requirements. Agree any change from a required activity to open ideas explicitly; do not silently relax someone else's requirement. Organizer presses **Make a plan once**, without mandatory category/date setup. On error, stop and inspect the receipt/reference; no automatic retry.
2. Inspect up to three new options (fewer is valid): exact business/branch links and addresses, supported activity relevance, preserved future clock, admission versus total/fee unknowns and dated hours. Check any displayed photo's exact source, identity and attribution. Missing media stays unavailable; two curated Boston images do not establish broader coverage. Record actual enrichment gaps rather than making another search to hide them.
3. Each real account deliberately requests personal travel **at most once**, using its own approximate starting point/mode (up to three options per request). Compare the personal estimates/limit flags and ensure private origin and unshared minutes are absent from the other account's view. On physical Safari, observe the real location permission and manual keyboard flow; denial/manual entry is a valid fallback. No continuous tracking or live-traffic claim.
4. Both accounts vote, switch votes, then reload and compare the same counts. Open organizer review and cancel it; leave new options unconfirmed. Reopen **Current plan** on both accounts and verify Old State House remains revision 1 and **Nothing booked**. Record timing/usage/provider-request counts and sanitized failures separately from fixtures. Replacing that plan is not authorized by this checklist.

This bounds user actions to one planning request plus at most one personal-route request per account. Their existing bounded adapters may make multiple upstream calls; record actual counts, not “one click = one provider call.” No paid service, billing change or bulk acceptance is authorized here. General uncurated photo yield remains unmeasured if this one search returns only curated/missing images. See [photo coverage](VENUE_PHOTOS.md), [personal travel](PERSONAL_TRAVEL.md) and [relevance](RECOMMENDATION_RELEVANCE.md).
