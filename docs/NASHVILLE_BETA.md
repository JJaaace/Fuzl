# Nashville friends beta

Public app: **https://fuzl-nashville.vercel.app**. Vercel Hobby serves the built React app and Express API together; Supabase provides Auth and PostgreSQL. No Mac/LAN process is needed. This is a beta, not a completed hosted acceptance claim.

## Verified so far

- Public homepage/API respond over HTTPS without a Vercel login. Hosted API connects to Supabase through its transaction pooler with certificate and hostname verification.
- All 11 reviewed migrations applied using Prisma `migrate deploy` over the verified direct connection. Existing organizer/group/session counts remained unchanged; app tables retain RLS and direct-role revocations.
- Google authorization's unique scopes are exactly `openid`, `email`, `profile`. The user completed real sign-in using an account absent from Google's test-user list and reported Saved groups stayed signed in after reload. This is user-observed hosted authentication, not a simulated browser login.
- Offline checks: 419 passed, 16 database-only skips; disposable PostgreSQL: 102 passed, including one-connection chat application, cross-instance quotas, idempotency, stale revisions and access boundaries. Type checking, lint and build passed.
- One hosted Gemini request succeeded: `gemini-3.5-flash-lite`, **3,681 ms**, **1,039 input / 1,343 output tokens**; cost unavailable. The receipt passed schema/source/attribution and fit validation. Database metadata confirms two account memberships and persisted messages from both identities. Application is still awaiting a committed receipt, independently of the user-visible preview.
- Official Playwright MCP / Chrome and WebKit exercised the hosted three samples, Conversation/Plan/Conversations navigation and sign-in rendering. No page exceptions or failed requests; 390px sample/sign-in viewports had no horizontal overflow. Sample replacement confirmation was separately observed. No email was sent. Viewports are not real phones.

## Two-person check

1. Sign in with Google. **Conversations → Manage groups → Create group → Nashville beta check → Save group**.
2. **Conversations → New chat**: select that group; use **Nashville trip**, your display name, **Nashville, TN**, **America/Chicago**. Create it.
3. **People → Invite people → Create 7-day chat invitation**. Copy privately into your existing chat. The friend opens it, signs in with Google, reviews history disclosure and explicitly joins with their account.
4. Send a synthetic message each. Reload both browsers and reopen the conversation through **Conversations**. The friend's shared conversation appears there; **Manage groups** remains their own organizer-only library.
5. The single authorized synthetic Gemini check is coordinated separately. Do not automatically repeat it. **Make a plan → View plan → Review suggestion → approve → Use this plan**. Applying shared facts is separate from publishing a confirmed/booked outing.
6. Both reopen the same conversation and its Plan panel on phones. Choosing a final plan and making a public RSVP page still uses the existing explicit shortlist/ballot/plan publication workflow.

## Operational boundaries

- Google redirects to `https://ioeqjkckyolrnqkleqli.supabase.co/auth/v1/callback`. Supabase returns to `https://fuzl-nashville.vercel.app/auth/callback`; the exact local callback remains allowed separately. No wildcard redirect is needed.
- Sign-in opens a separate tab. Destination metadata and an existing invitation credential are preserved; raw drafts/imports are never put in browser storage or automatically saved. First sign-in preserves the original tab; sign-out/account switches clear its private state.
- Native messages persist. Reads/writes/polling verify current membership; retries reuse submission IDs. Hosted polling replaces a persistent stream. Public/guest pages keep existing credential scopes.
- Hosted Gemini planning requires a verified account plus AI-enabled thread membership. Database-backed limits are **3/minute/account**, **20/24 hours/account**, **2 concurrent generations globally**, with 60-second leases. Usage survives thread deletion and expires from the ledger after 24 hours on a later request. No automatic AI retry or paid fallback. Local pasted-import AI endpoints stay restricted; the hosted composer points to Conversations.
- The explicit approval controls now precede the long review details and receive focus when opened; the persisted shared revision is visible to both roles. A local 390px fixture check moved the approval from y≈2,981 to y≈397; this test made no provider request.
- Gemini extracts facts from eligible shared messages. An eligible idea list can trigger a second call to choose an activity by ID from public options and a time window. One planning action may consume two provider requests. Private saved-session answers, raw imports and organizer notes do not. Unpaid Google content may be used for improvement/human review. Source checks, unreviewed labels, explicit application and stale protection remain enforced. Operational logs contain only request references and usage metrics, not messages or credentials.
- Destination and time zone are organizer-selected, never inferred from device position. Activity ideas and map **search** links are labelled as such; no venue, price, opening time, drive time or booking is invented. Venue/event search remains a separate deliberate action.
- Runtime keys, database URL and CA contents are privately configured in Vercel. `apps/api/.env`, local certificates, `.env.local`, artifacts and generated output are excluded from deployment uploads and Git. No billing upgrade, domain purchase or automatic Git deployment was enabled.

## December 14 Conversations checkpoint

Separate Chat, Plan and People panes retain the draft and review state. A new suggestion needs organizer approval. Older fact-only receipts can be reviewed without pretending they selected an outing. The last applied revision stays separate from votes, published plans and RSVPs. No database migration is required.

Chrome fixture checks include a long conversation, older-message position, member permissions, menu focus, failed generation, invite controls, review and explicit application. The earlier two-account test and hosted extraction predate the selector. The organizer reported both accounts could see the applied plan after reloading. A persisted applied revision was not independently confirmed.

## Still pending

Explicit hosted shared-plan application/reopening, hosted non-member account isolation, sign-out on both controlled accounts, and the full flow on real phones/Safari. Do not infer these from disposable SQL or offline fixtures. This initial beta check recorded one successful hosted Gemini request. See the later checkpoints below for subsequent attempts.

Official references: [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google), [Google identity-scope testing exception](https://developers.google.com/identity/protocols/oauth2/production-readiness/overview), [Vercel Express](https://vercel.com/docs/frameworks/backend/express), [Supabase serverless pooling](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Checkpoint before Conversations redesign

The next authorized pass will investigate the reported false conflict between per-person USD maximum budgets of $25 and $20, raw `Member_…` identifiers in generated text, extraction versus actual outing proposals, and the cramped conversation/review layout. These are open issues at this checkpoint, not verified fixes. No redesign changes have been made yet. The shared-plan application status above records the last verified database observation; it is not a fresh assertion about later organizer actions.

## December 15 reliability and Conversations follow-up

The live hero hover reproduced a brown fill because the global enabled-button hover selector had higher specificity. The preview now retains a transparent outer surface and its keyboard focus ring. Account startup has a 12-second deadline across configuration, the SDK and session restoration. Google remains primary, with account selection and bounded startup. Production email delivery is opt-in through `ENABLE_EMAIL_SIGN_IN=true` when the sender is configured.

Production account configuration returned successfully and Supabase public settings reported Google enabled. The stalled request and successful explicit retry were reproduced with a browser interceptor. The source of the old screenshots and the full original callback sequence remain unconfirmed. Recent Vercel logs contained an upstream Gemini 503 `UNAVAILABLE`. The original error reference was unavailable to match it. New diagnostics include the planning stage, and checking a receipt uses GET.

The conversation adds collapsible desktop panels, member mentions, private attachments and profile pictures. Use [Conversations](CONVERSATIONS.md) for limits, access and the browser test. A December 15 controlled synthetic flyer sent once to Gemini from the backend adapter produced four source observations. Gemini 3.5 Flash-Lite took 9,174 ms and reported 1,172 input / 171 output tokens. A listed day and cost stay unreviewed. This exercised the live adapter. The disposable database test exercised the full attachment → selected image → receipt route logic with a simulated provider. The current hosted two-account image and explicitly applied-plan workflow remains pending.

## December 15 conversation response and recovery checkpoint

- **In chat:** recorded answers and image readings use the typing mark. Actual planning requests ignite the original three-dot logo and build toward a burst only when a usable receipt arrives. Fast responses preserve the minimum animation time. A pending request shows a longer-wait notice after 12 seconds. Reduced motion uses a static mark and a short reply fade. In the local `/?design=chat` fixture, choose **Quick success**, **Slow success (13 seconds)**, or **Provider error** in **Local demo**.
- **Recovery:** a failed or interrupted response offers **Check request status**, an owned-receipt GET. A ready receipt restores the actual reply. A verified transient failure can be retried deliberately against the same revisions. If selection failed after verified extraction, an eligible retry reuses that private extraction through the existing receipt storage and revalidates its source associations. Publishing or applying a plan still requires the organizer's approval. No migration was added.
- **Evidence:** production logs contained two extraction failures with Gemini HTTP 503 `UNAVAILABLE`. The attached message had no reference, so its exact failure is still uncorrelated. Both attempts to read hosted receipt metadata from this session stopped at the database connection. Membership counts use only active members. Older messages can still have authors whose access ended.
- **Bounded live check:** one synthetic native planning action against the configured Gemini provider and disposable PostgreSQL. It made one extraction request and zero selection calls. Gemini returned HTTP 503 `UNAVAILABLE` during extraction (Fuzl HTTP 502, `provider_http_error`, about 8.4 s end to end). No proposal was saved and no retry ran. No hosted writes or migration were used for this test.
- **Verification scope:** Chrome fixtures exercised short and 13-second responses, the inline failure and receipt-based recovery, mention insertion, Chat/Plan/People, and 360px and 390px viewports. Playwright WebKit 27.2 verified the 390px reveal and reduced-motion fade. Current hosted Gemini success, two real accounts applying the same revision, desktop Safari, and physical phones remain open.

## December 16 local review

Persistent Conversations and Plan rails now animate between explicit widths. Chromium and Playwright WebKit measured intermediate widths in both directions, and double-clicks returned both panels to their open width. The retired Saved groups URL redirects to Conversations. Synthetic browser accounts exercised organizer group management, saved-session reopening, and the invited member’s shared-only People view. This pass remains local. Real Safari, physical-phone checks, and hosted group management were not repeated.
