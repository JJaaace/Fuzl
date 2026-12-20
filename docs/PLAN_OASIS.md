# Conversation Plan: oasis and binocular reveal

December 19, 2026. Visual/motion release prepared above `e1a5b36`. Jace authorized commit, push and production deployment after verification; the resulting commit/deployment evidence is recorded in the release handoff. The PDF mockups guide the artwork, not the planning data. No backend, migration, provider, authentication or dependency change.

## Current behavior — December 20

The [planning reliability release](PLAN_RELIABILITY.md) supersedes automatic binocular playback described below. Fresh successful nonempty results reveal in place only when Plan is visible, without an overlay or interaction delay. Replay intro remains explicit. Travel setup follows the cards, reachable through My start; current-plan removal uses a protected revision ledger. The earlier visual-only scope/check counts below are historical evidence, not the current combined release.

## Original experience

The Plan tab uses original inline SVG scenery: warm sky, layered ridges, a waterfall, pool, palm and corner vines. The same scene appears inside the binocular lenses. The current confirmed venue is an expandable cream ticket; **View plan** still opens its saved snapshot. It is not overwritten when new options arrive.

For a new nonempty comparison, `PlanExperience` keys a tab-session “seen” marker by thread and request ID. `PlanIntro` plays a 3.3-second automatic reveal with a focus/glint, a single camera move into the left lens, and a dissolve onto the existing page. Content enters during the final dissolve, with 90ms card offsets. **Skip** and Escape go directly to the final state. **Plan view options → Replay intro** is deliberate and makes no request. Ordinary tab changes, votes and route updates do not replay it. Storage denial falls back to mounted-session memory. Empty/error/pending results do not start an intro.

The overlay is removed afterward; scroll locking and the app root's prior inert state are restored, then the current Plan heading receives focus. Decorative SVGs are hidden from assistive technology; controls and the polite ready announcement are outside that hidden artwork. Reduced motion skips both automatic/manual intro and idle/entry movement. Resize or hiding the page ends the intro cleanly rather than leaving a mismatched camera crop or locked page.

The final page keeps a quiet ticket sway and waterfall-light opacity change. No extra firefly loop was added. Cards retain real photo containment and creator/license links; a labelled illustrated **Photo unavailable** fallback is decorative, not a replacement venue photograph. Costs retain admission/total/fee/unknown distinctions. Aggregate vote pebbles use only the existing count, without claiming who voted. Counts, pressed state and leading-card glow update after accepted responses; ties can light multiple leading cards. Review choice still opens the explicit organizer approval.

The shared nonblocking checks expand from their actual-count chip below the cards; known firm conflicts remain immediately visible and block the existing actions. Proposed time/Change, personal routing disclosures and visible request feedback/recovery, sources/group travel/Details, search refinement, shortlist/RSVP tools and provider credits remain available. The starting-point controls are near the comparison header; on desktop their duplicate manual-entry button is omitted visually in favor of the adjacent disclosure that opens the same editor. Phones retain the direct manual-entry button. Cards stack on phones for readable uncertainty and large controls.

## Files

- `apps/web/src/chat/OasisScene.tsx`: shared original SVG, no external artwork request.
- `PlanIntro.tsx`: timings/colors, camera/cleanup, skip, announcement.
- `PlanExperience.tsx`: comparison eligibility, seen state, replay, focus and skeletons.
- `PlanIntro.test.tsx`: lifecycle/session/reduced-motion/storage/cancellation regressions.
- `plan-oasis.css`: scoped final composition, responsive cards/ticket and motion.
- `ChatPlanPanel.tsx`: presentation wrapper, ticket and pending/empty states.
- `ChatVenueCards.tsx`: preserved data/actions, actual-count disclosure, aggregate pebbles and compact travel chip.
- `VenuePhoto.tsx`: explicit unavailable-state hook, preserving loading/attribution.
- `apps/web/src/styles.css`: stylesheet registration.
- `docs/PROGRESS.md`, `docs/PLAN_COMPARISON.md`, this guide.

## Actual verification

Final combined frontend tree: **509 offline tests passed, 19 DB-only skips**; typecheck, lint and build passed; diff whitespace check passed. Three new intro regressions passed, and existing date/relevance/travel/vote/confirmation regressions stayed green. No disposable database rerun was needed for a frontend-only change; prior 105 DB passes are historical evidence. The existing >500kB bundle advisory remains.

Real local Chromium through `fuzl_playwright` and Playwright WebKit ran the offline conversation fixture at desktop (1366/1440px) and 390px. Checked first automatic opening, no replay on tab switches, explicit replay, Skip and Escape, focus/inert/scroll restoration, reduced motion, responsive overflow, Details/attribution, vote switching/pebbles, explicit fixture confirmation followed by a new proposal, visible injected location denial/manual recovery, no-match/refinement and pending skeleton/cancellation. Final screenshots were visually inspected. A three-second local Chromium frame sample during the intro recorded 188 intervals, p95 18ms, none over 33ms; this is a local observation, not a mid-range phone performance guarantee.

No observed page/console errors, unexpected failed requests or horizontal overflow in the final Chrome/WebKit checks. Initial development checks caught a disclosure-marker layout collision, blank travel-feedback spacing, cancellation-promise handling and focus timing; all were corrected and retested. Browser harness corrections (fixture time, an exact-label selector and remote video save API) were tooling issues, not provider failures.

All recommendations, identities, votes, confirmations and geolocation outcomes in these checks were synthetic. Diagnostic images explicitly say they are not venue photos. No live Gemini, routing, photo-source, hosted write or sign-in email ran during development. Production build/public health and deployed-asset UI checks are recorded separately after release; those are not live provider or authenticated hosted acceptance. Historical GPS callback remains unknown and live routing remains unverified; this design does not close the separate guest/date acceptance gate. Real Safari, physical phone keyboard/OS permissions, assistive-technology review and authenticated hosted flow remain pending.

## Try it

With the existing `npm run dev` processes, open:

<http://127.0.0.1:5173/?design=chat&venues=1&relevance=open&photos=1>

Click **Make a plan** (offline fixture). Let the intro finish; switch Chat → Plan; use the Plan **••• → Replay intro**, Skip or Escape. Vote, move your vote, inspect Details. To see the ticket: Review choice → approve the fixture summary → Confirm shared plan, then Chat → Make a plan again. These fixture actions do not affect Old State House or any real chat. Use `&relevance=no-match` instead of `open` for empty state, or the local demo's slow/error response selector for request states.

Ignored evidence: `artifacts/beta/plan-oasis/`. Key files: `binoculars.png`, `mid-zoom.png`, `final-page.png`, `final-cards.png`, `desktop.png` (current/new ticket), `phone.png`, `phone-options.png`, WebKit width captures, `intro.webm`, `intro-and-voting.webm` and check logs. These remain local review artifacts, not published user data.
