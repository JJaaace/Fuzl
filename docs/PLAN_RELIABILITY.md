# Planning reliability — December 20, 2026

This release builds on deployed `c36ca9f`. Diagnosis used existing production logs and read-only receipts, followed by synthetic tests. No live planning/routing request or hosted plan/member mutation was made for diagnosis. The organizer's explicit December 20 Refine choice is intentional, not a reset defect.

## Exact extraction failure

Reference `2e99d7a7-7398-44e5-99ae-8013497be1c6`, receipt `95aa03c4-38f0-4efe-b30f-fe6aa9cfb434`, December 20 at 08:49:42 Eastern:

- Google returned HTTP **200**. The adapter rejected `candidates[0].finishReason`, rule **truncated_response**, at **provider_envelope**, before JSON/source validation. In this adapter that rule means **MAX_TOKENS**. Fuzl mapped this to `incomplete_output` / 502.
- The failed receipt is terminal, with no accepted plan/extraction and no active request lease on the thread. It records 21 input source versions. No partial facts were accepted.
- This is not the earlier 503, nor evidence of a prompt safety block. The original diagnostic did not retain usage, part/candidate counts or prompt feedback. Exact token usage and partial content cannot be reconstructed. No raw model content is retained for debugging.
- The single-request Gemini output ceiling was 6,000 tokens. Native conversations can contain 40 messages and 60 source-linked facts, with quotes and uncertainty. Gemini now has a separate bounded **16,000** token ceiling, explicit minimal thinking and concise/reused-source guidance. OpenAI remains unchanged. This removes the demonstrated small cap; it is not proof that every future response fits or that a live extraction now succeeds.
- Finish/block enum, candidate/text-part counts, configured ceiling and available input/candidate/thought token counts are now recorded server-side on failure and in safe technical logs. Missing values remain null. Provider text, quotes, URLs and credentials are excluded. Public receipts still expose only sanitized failure/ref/recovery data.
- Truncation, content restriction, missing candidate and missing content now have distinct messages/evidence. Non-STOP and invalid/source-unsupported output remain rejected. No automatic retry, partial-JSON repair, provider change or paid fallback.

Official model/thinking references: [model limits and structured output](https://aistudio.google.com/docs/models/gemini-3.5-flash-lite), [thinking controls](https://aistudio.google.com/docs/thinking). Minimal is already this model's documented default; pinning it is not claimed as the cause of the historical failure. Free quota/account eligibility and actual billing tier remain provider/project dependent.

## Natural discussion and availability

Existing identity/source binding, own-correction reconciliation and museum relevance safeguards remain. Added regression covers separate casual date/time messages, the original numeric USD 25 statement plus a later budget reminder, and the deliberate Refine December 20 choice. The original numeric source remains attached; another person's date is never superseded by name matching. Genuine differences show named identities, friendly dates, windows and People/Chat resolution controls. The confirmed snapshot is not edited by new extraction.

Fresh metadata has three distinct recorded identities: two active accounts and one already removed browser guest. That is an observation, not a decision that the guest was obsolete. No roster changes were performed; retained shared facts are not erased automatically. Older notes calling that guest active describe their earlier observation.

## Personal travel recovery

Previously, routing reused `currentVenues`, which requires current chat/session/context versions and a future compatible outing window. The displayed older December 19 receipts no longer passed those checks. `canRoute=false` discarded the specific reason; permission could not produce a usable route from that state. The historical Safari callback is still **unknown**, and inspected receipts contain no submitted personal route attempt/result.

Routing is now distinct from voting/approval: an authenticated member may estimate to the current confirmed snapshot or latest nonempty retained comparison's resolved venue coordinates. A chat edit or past proposed time alone does not invalidate the geographic calculation. Replaced/removed options and unresolved venue coordinates give specific explanations and read-only status refresh. Removal invalidates older working route targets. Voting and confirmation retain their strict time, firm-constraint and revision guards.

The UI keeps permission/position wait, routing, success, failure, status recovery and manual fallback visible beside the location button. Cards show progress and only the viewer's private estimates. Setup follows the cards so they appear sooner; each card's My start control brings the setup into view. Device timestamp/accuracy validation, bounded requests, route nonce deduplication, 15-minute expiry, temporary origins and separate sharing consent are unchanged. Estimates are approximate one-way routes without live traffic, not proof of availability or group fit. Private origins never reach Gemini or group responses.

## Removing the active plan

Organizer: Current plan → View plan → **Remove current plan**. A themed dialog defaults focus to **Keep current plan** and explains retained chat/facts/history. It does not alter bookings or separately published RSVP pages.

Additive migration `202612200001_chat_plan_removal` creates an RLS-protected, backend-only removal ledger. Under the thread lock, ownership and expected content/shared revisions are checked; a stable action ID makes retries idempotent. The removal bumps revisions and creates a durable barrier used by current-plan lookup, routing and UI fallback. Old applied receipts remain history and cannot restore the selection. New proposals based on the old revisions cannot apply. A new organizer-approved plan can be chosen later through normal review. No hosted plan was removed to test this action.

## Result motion and compact layout

The old card animation ran at 2.3 seconds underneath a blocking 3.3-second intro, finishing before its overlay disappeared. Automatic success is now a short, nonblocking warm entrance, only for a fresh nonempty comparison from the current request. Its key is consumed only with Plan active. Polling, tab switches, votes and reload do not create a fresh reveal. Failures, availability conflicts and empty results never trigger it. Binoculars remain an explicit Replay intro with skip/Escape. Reduced motion has immediate readable content; pending Plan shows the Fuzl mark and skeletons tied to actual request state.

Smaller ticket/header, shorter phone photo area, friendly dates, suppressed generic reasons and travel setup after the cards bring options forward. Cost/total uncertainty, availability checks, evidence and review controls remain.

## Verification and limits

Final exact command/browser/deployment results are recorded in PROGRESS and the release handoff. Test categories are kept separate:

- Offline adapter/DOM tests: synthetic MAX_TOKENS and other incomplete envelopes, safe failure metadata, separate messages/budget/date corrections, visible route feedback/recovery, once-only reveal/reduced motion.
- Disposable PostgreSQL: real migrations applied twice; ownership/RLS, member-private routes/deduplication/votes, terminal failures/status recovery, stale removal, duplicate removal, shared history/facts retained and old receipts unable to restore a cleared selection.
- Chromium via fuzl_playwright and Playwright WebKit: actual rendered app with isolated synthetic API responses at 1366px and 390px. Success/new-result entrance, pending, conflict, failure, GPS-denied/manual and GPS-to-mocked-route/card states; cancel/confirm removal; no unexpected console errors/failed requests or horizontal overflow. Synthetic snapshots include valid timestamps. These are not real Safari, physical GPS or hosted-account route checks.
- Read-only production: exact logged reference/receipt, prior routing state and confirmed revision. Actual deployment metadata, built asset and public health are checked separately after release. Production-rendered UI checks still intercept synthetic APIs and never mutate hosted plans.

Artifacts: ignored `artifacts/beta/planning-reliability/` (screenshots, fixture recordings, command logs and sanitized read-only evidence). Existing bundle-size advisory remains a separate performance concern. General photo yield and real route success remain incomplete coverage; curated Boston evidence is not a nationwide solution.

## One controlled acceptance after deployment — prepared, not run

Use the existing chat/accounts; do not repeat invitations or add duplicate messages. Check People and deliberately select a future window compatible with each intended attendee. The earlier December 20 Refine selection is not an extraction bug; do not silently replace it. If the current facts conflict, resolve your own availability explicitly before generating.

1. Organizer reloads and clicks Make a plan **once**. Confirm supported numeric budgets still cite original statements, explicit timing is correct, history museums are primary and any different museum type is labeled an alternative. Stop on an error/conflict and record its reference; do not Retry automatically.
2. Only if concrete new options appear, one account clicks My start → Use my current location **once**. Observe Finding location → Calculating travel → own estimates, or a visible actionable failure. Manual entry is a separate deliberate recovery, not an automatic extra request. Do not share coordinates/screenshots of origins.
3. Both accounts change votes and reload to compare totals. Keep new options unconfirmed. Old State House must remain confirmed at revision 1. The Remove current plan control is ready for the organizer's own later explicit choice; do not include removal in this preservation check.

At most one live planning attempt and one deliberate location-to-route attempt in this acceptance. Stop and inspect a failure before any further request. Physical Safari permission/UI/keyboard and actual hosted route privacy remain pending until observed.
