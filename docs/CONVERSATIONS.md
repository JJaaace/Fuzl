# Group planning conversations

The [campfire People tab](CREW_PEOPLE.md) adds identity-bound self-edits and a consolidated settings drawer. That guide distinguishes fixture/browser verification from pending hosted acceptance.

Conversations connects an outing chat to a saved session. See [Nashville beta](NASHVILLE_BETA.md) for hosted setup, limits and the distinction between live and simulated verification.

**Make a plan** in a real thread compares venue listings before asking the organizer to choose. Open the [venue comparison demo and setup guide](CHAT_VENUES.md) for the current flow. The original activity-idea fixture below remains available for checking existing shortlist and publication behavior.

## Try the offline demo

Open **http://127.0.0.1:5173/?design=chat** after `npm run dev`. No sign-in, email, database or provider call is needed. The banner and responses identify a hand-authored fixture; arbitrary demo text is stored in memory, not analyzed. Reload resets it.

1. Read Alex, Sam and Jordan's **Friday night** messages. They include a public budget, tentative availability, and a firm drive limit. Send a normal message: it does not start AI.
2. Click **Make a plan → View plan → Activity ideas & map searches**. Click **Add to shortlist** on an idea. Costs, venue hours, travel and booking stay unknown.
3. Click **Review suggestion**. Inspect the facts and sources, check the approval box and click **Use this plan**. The shared revision is separate from booking, publishing or attendance.
4. Open **Chat**, send `@Fuzl when is Sam available?`, and open **Source →**. This recorded-fact answer uses the approved shared summary, with uncertainty; it does not call a model. Duplicate names require an explicit person selection.
5. Open **Local demo · simulated chat → Sam shares later availability**. An unapplied proposal becomes stale. The existing applied plan stays visible. Click **Make a plan** again, review and explicitly apply the later proposal. Existing published details and RSVPs stay unchanged.
6. In **Plan → Shortlist, voting & RSVPs**, click **Save shortlist → Preview ballot**, approve the exact public preview, then **Publish ballot**. In the fixture controls open **Guest ballot demo**, choose an option and submit/change a vote. Return to **Alex · organizer**, open Plan and **Refresh tallies**.
7. Click **Confirm final plan demo**, explicitly select a published option, fill a clear date/time/meeting point, save, preview/approve and publish through the existing controls. Create its plan link, then open **Guest RSVP demo** and respond. These are the existing in-memory ballot and plan engines sharing the same fixture; their generated demo URLs are not real invitations.
8. Try **Quick success**, **Provider error**, **Cancel request**, and **Interrupt fixture connection / Restore fixture connection**. Switch between the three fixture identities. **People** can simulate removal. These identity controls simulate clients; they are not a real two-browser/account test.

The normal workspace at `/`, screenshot imports at their usual entry, and `/guest`, `/vote`, `/plan` routes remain separate and usable. Opening **full workspace** from a real thread reopens its owned session. A demo does not create a matching real account/session; remain inside the demo controls.

## Phone invitation check

1. The organizer opens the test conversation on desktop and selects **People → Invite people → Create 7-day chat invitation → Copy link**. Share that link privately. The browser address bar loses the invitation fragment on purpose after it opens, so use **Copy link** when sending an invitation.
2. Open the original link in phone Safari. Check the exact outing name. Select **Continue with Google**, or **Switch account** if Safari has the organizer’s account. Pick the second account. The same tab should return to the invitation. Confirm the displayed name and that consent starts unchecked.
3. Acknowledge the shared history and tap **Join chat** once. If that account already belongs, **Open chat** should reopen the existing conversation. Send one synthetic message. The organizer can open **People** to see the member after the chat refreshes, then both accounts should reload and reopen the same conversation.
4. Run the single Boston venue acceptance search only after both accounts have joined. Keep screenshots free of invitation links, account identifiers and unrelated chats. If anything fails, note the screen and sanitized error reference. Use the original link again only after identifying the failure.

Invitation-specific Google sign-in uses the same tab and the usual exact callback. If Safari blocks the temporary storage that preserves the invitation on return, Fuzl explains that before redirecting. Normal workspace sign-in still opens a separate tab to preserve unsaved work.

## Local setup for real persisted conversations

Keep the existing backend-only Supabase, database/TLS and Gemini settings in ignored `apps/api/.env`. For venue comparison, enable the existing [Geoapify setup](CHAT_VENUES.md#provider-configuration-and-privacy). Never put tokens or credentials in frontend variables or chat.

Migration **`202611210001_group_conversations`** adds five `fuzl` tables: threads, members, invitations, messages and request receipts. It enables RLS and revokes direct PUBLIC/anon/authenticated access. It changes no existing table data. Deleting an owned group/session cascades its native thread; the UI must treat that as deletion of its history too.

The migration was applied by `npm run test:db` to a disposable PostgreSQL cluster owned and removed by the test runner, including repeat `migrate deploy` and preservation of unrelated data. **It has not been applied to Supabase.** Do not run a reset. When separately authorized to use a persistent local or hosted database, review the target privately, retain the existing certificate/connection setup, then use `npm run db:migrate` (deploy existing migrations) and `npm run db:generate`. `npm run dev` starts Vite 5173 and API 3001; health is `/api/health`. Until its migration is applied, real conversation routes return a safe storage/setup error; the fixture remains available.

For a controlled real local test, sign in using the existing flow (no email was sent during this task). Open **Conversations → New chat**, choose an owned group, name the outing and your conversation identity. Choose **Start from a saved group**, then select **Start a new outing** or an existing saved session. Open the group library via **Manage groups** in the sidebar or the organizer’s **Group actions → Manage saved group**. Each session has at most one thread. In **People**, members can inspect shared planning facts. Organizers can separately inspect the attached session’s private facts. A new group outing reuses the group and its approved memory. Saved budgets and availability belong to their own session. Attach or reopen that session to keep those constraints in use. The shared plan starts empty: connecting a private session never publishes its imported sources, notes or private answers.

In **People → Invite people**, create a seven-day invitation and copy it privately. The fragment is scrubbed before rendering; only its digest is persisted. Open the link in a second controlled browser profile on the same supported local origin, review exactly which history is shared and explicitly join. The local API accepts the configured exact `APP_ORIGIN`, or the documented loopback origins when unset; it does not broaden this boundary for a LAN preview. The fixture can be viewed over the LAN. Do not share real links with friends before hosted/account/browser verification and appropriate hosting configuration.

## Identity and audience boundaries

- The organizer must own the group/session. Signed-in membership uses server-verified Supabase identity, including expiration and verified email. An editable alias or equal display name grants no access.
- Guests choose **Join without an account** while signed out. They use a **dedicated chat credential**, distinct from survey, vote and RSVP credentials. Only its digest is stored server-side. The browser keeps the credential in per-thread `sessionStorage`; no message text is cached there. Closing that browser session can lose edit/access permission. Conversations waits for account restore. When signed in, it sends only that account's authorization and never falls back to a guest credential if access is denied. Account switch/sign-out clears chat credential slots and remounts the view, aborting old work.
- Every history, message, source, sync stream, question and plan request checks current membership. Organizer-only actions include invitations/revocation, identity mapping, rename, moderation, shared-summary approval, shortlist saves and publishing. AI is organizer-only by default; the invitation can explicitly grant members generation permission. All members may ask recorded shared-fact questions.
- Leaving or removal disables that membership immediately. Expiry or invitation revocation disables all identities joined through that invitation. Membership does not imply attendance, opt-in, vote or RSVP. A still-valid forwarded invitation can create a **new** identity; revoke the invitation to close that route. Removed memberships cannot be reclaimed by matching names or retrying the same join.
- **People → Planning identities** lets the organizer explicitly map a native identity to an existing planning participant, uniquely. This does not rename or authenticate that person. Imported participants are not matched by name. Until reviewed, distinct IDs remain distinct and incomplete attendee scopes remain unresolved.
- All thread members can read its entire native history and approved shared facts. Imported chats/screenshots, private saved-session sources, notes, individual feedback, travel history and private spending answers are never copied into that view. Private constraints are checked server-side; a failure is reduced to a generic exclusion without its owner, value or private explanation. Public/shared facts can include budgets people deliberately post to the thread.

## Request and state flow

`packages/planning/src/chat.ts` defines strict requests, shared DTOs and version checks. `apps/api/src/chat/store.ts` serializes changes under a thread-row lock. Messages get a server timestamp, ordered sequence and change version; `(thread, member, submission ID)` is unique. A retry with identical text returns the original; changed text with the same ID fails. Native chat text is persisted. Imported text/screenshots retain their previous temporary/supporting-excerpt behavior.

The browser polls version metadata every 3.5 seconds while visible and fetches authorized changes. Reconnection backs off for up to four failures. Older pages contain up to 50 messages. An incremental reset requires an explicit reload.

`ChatRoom` keeps an optimistic outbox and draft per open thread in local React state. Failed sends retain exact IDs/text for retry. Near-bottom readers follow new messages; older-history readers get **New messages**. Loading older pages compensates the scroll height. In-app navigation and browser exit guard unapplied Plan edits; changing accounts clears the old view. No offline background delivery or push notification is implemented.

**Make a plan / @Fuzl make a plan** opens the area and date search. When the search returns listings, the existing Gemini extractor runs once with a bounded snapshot of recent native messages (at most 40 rows, 6,000 characters). Stable neutral sender labels and JSON-quoted message text prevent embedded newlines from impersonating senders. Existing extraction treats all conversation instructions as untrusted data. The same schema and source checks apply. Native binding also verifies each quote belongs to its sender and message, and that personal claims have that identity's evidence. Fuzl's existing deterministic checks rank the returned venues. Older activity-idea receipts can still be reopened.

Native per-person maximums in one currency can coexist. A $25 cap and a $20 cap permit at most $20 per person, subject to the other checks. Neither determines a group total or an actual ticket cost. Native amounts with omitted currency use USD by default and show provenance in review. Explicit foreign or unresolved currencies, minimums, exact amounts and flexible preferences remain distinct. Member names come from stable IDs, with Participant as a fallback.

Applied shared facts are merged into the proposal and used by the existing deterministic catalogue/fit pipeline. Private saved-session constraints, reviewed attendee scope, approved memories and travel history are loaded/checksummed server-side, never sent to Gemini. General ideas have no invented provider evidence or known price/hours/travel/booking. Thread/fact/session/private-context versions bind the receipt. A later message, edit, scope/history/private-answer change cannot silently apply an older proposal. A shared correction uses **Edit shared plan**, then the existing editors and explicit approval, without an AI request.

Focused `@Fuzl` availability/public-budget/preference questions use the deterministic recorded-fact answer service over the **shared** applied summary only. They do not reveal imported or private facts. All other messages are ordinary chat. No request runs on typing, receiving, reopening or reconnecting. There is one generation lease per thread, a 50-second generation bound, development limits of three generations/minute/member and ten per API process and bounded route/read/stream limits. There are no automatic model retries or paid fallback. A timed-out client can **Check previous request** using the same ID without another generation. Cancellation is creator-scoped; an already-started provider call may consume quota.

**Review suggestion → Use this plan** explicitly merges reviewed shared facts into the owned session, keeping imported/manual/private constraints. Earlier native facts superseded by the update become historical. Shared corrections and source quotes have server allowlists. Unapplied working edits remain visible when context changes and cannot apply until reviewed against a current proposal. Saving/publishing a shortlist, choosing a final plan and material RSVP-reconfirmation remain their existing separate actions; chat never silently revises a published snapshot.

Authors can delete their native messages; organizers can moderate. This tombstones message text, removes derived sources/facts from the working shared/private summaries, withdraws prior Fuzl response payloads and invalidates pending proposals. Existing immutable published plan snapshots are not rewritten. Deletion cannot undo a provider request or erase copies already read by other people. Native history is retained until moderated or its owned session/group is deleted; there is no automated retention cleanup.

## Mascot and layout

The existing bomb/crescent/three dots appear in chat and compatible explicit Plan AI actions. `AIActivity` ties thinking to actual request state, success to a usable response and errors/cancel to a settled mark. A bounded completion event adds 24 sparks (12 on phones, maximum 48) to the existing canvas, cleans them after 1.25 seconds and ignores hidden/reduced-motion bursts. Reduced motion uses dot brightness and a simple completion state. It is decorative and never delays showing a response. Existing header/favicon remain unchanged.

Chat, Plan and People share a single viewport. The message timeline scrolls separately from the composer. Enter sends on desktop, Shift+Enter adds a line and the phone has a dedicated Send button. Use the back control for the mobile conversation list. Open Privacy & AI for provider details and the optional reference date.

## Verification and remaining checks

See [progress](PROGRESS.md) and [beta evidence](NASHVILLE_BETA.md). Disposable PostgreSQL tests use synthetic identities and simulated providers. Browser fixtures exercise the UI separately from live account verification.

Remaining real-account and device checks for the redesigned build:

- Two real browser profiles: create/invite/join, simultaneous sends, reload, disconnect/reconnect, duplicate retry, >50-message paging while reading older history, own deletion, organizer moderation, leave/removal/expiry/revocation and cross-group denial. Confirm sign-out/account-switch cleanup.
- Desktop and narrow phone: Chat/Plan/People, keyboard focus, accessible status, composer with software keyboard/safe areas, reader position/new messages, source links, approval guards and shortlist→ballot→vote change→final plan→RSVP.
- Reduced motion, hidden/offscreen pause and cleanup; record normal/quick success, failure, cancellation and repeated mascot requests. Check real Safari and phone performance.
- Separately authorize a bounded live synthetic Gemini test; verify structured native labels/quotes and provider data handling in the configured unpaid project. No latency/token/cost was measured here. Quota/configuration errors must stay recoverable and never return fixture output.
- This redesign adds no migration. Follow the beta guide for prior hosted evidence and pending account, isolation and phone checks.

## Mentions, images and profiles

In Chat, type **@** or use **Mention someone**. Use arrow keys and Enter or select a person directly. Duplicate names are distinguished by their roster positions. The server saves stable member references alongside the original text. Mentions do not notify people or change access. The Fuzl option and quick actions prepare an editable request for explicit sending. **Split costs** drafts an even USD split of the amount and headcount you enter. Label it as an estimate or an actual bill before drafting.

Use **Attach images**, paste a raster image, or drop images on the composer. Choose up to two PNG, JPEG or WebP images, each at most 1 MiB before upload and at most 4096 pixels on either edge. The API validates decoded content and stores re-encoded WebP without EXIF metadata. A single transaction saves the message and images, so there is no unattached upload to clean up. Retry reuses the submission ID. Message deletion removes the image bytes. Deleting the thread also removes its messages and images.

Open **Account → Edit profile** to set the display name or choose a picture up to 512 KiB. The API saves a square preview and keeps the original chat author record. Current conversation members can see the profile. Picture routes verify membership on each fetch and use no-store responses. Revocation blocks new reads. Recipients can still retain copies they already received.

To read a flyer, menu or schedule, choose **Ask Fuzl about this → Read image with Gemini**. Uploading alone sends nothing to Gemini. The read sends one selected re-encoded image with fixed instructions. The reply links to its original message and shows unreviewed observations. Use **Draft a correction** to edit and deliberately share what you can verify. Image readings never become applied facts by themselves. Profile photos stay outside AI requests.

The additive `202612150001_chat_media` migration adds private attachment and profile tables, plus mention metadata on messages. Both new tables use RLS and deny direct browser-role access. The backend uses the same PostgreSQL connection as messages and invitations. There is no separate public bucket or upload credential. See [Vercel’s payload limit](https://vercel.com/docs/functions/limitations#request-body-size) for the deployment constraint.

## Release check

For a controlled hosted check, sign in with Google in two browsers and enter the same thread using an invitation. Exchange synthetic text and an image, reload both browsers, and reopen the image from the second account. Try profile replace and remove, then check initials again. Read only one synthetic image deliberately if live Gemini use is authorized. Review a current suggestion, approve it with **Use this plan**, then reload both browsers and compare the applied revision. Test an uninvolved account and a removed member. Keep invitation URLs and diagnostic references private when sharing screenshots.

## Desktop panels and group navigation

The Conversations and Plan rails keep their content mounted as they resize. On desktop the Conversations sidebar moves between 232 and 64 px. The Plan panel moves between 290 and 64 px when the Chat tab has room for it. Reduced motion keeps the same controls and uses a 100 ms content fade. The conversation list remains a separate screen at phone widths.

The main controls are **New plan**, **Conversations**, and **Account**. Old `/?view=groups` links redirect to `/chat`. An organizer can open **Manage groups** from the Conversations sidebar or use **Group actions → Manage saved group** in a thread. Use **People** for shared planning details and the organizer’s separate saved-session details. **New chat → Start from a saved group** can start a new outing or reopen an existing session’s conversation.

## Compact conversation header (2026-12-21)

Chat, Plan and People share a shorter title and tab bar. In Chat, **Options** beside **Make a plan** contains the outing area, timing, activity filters, optional preference note, conversation date and Privacy & AI details. The short Gemini disclosure stays visible beside the planning action. A pending preference is indicated on Options. Disabled planning reasons and request recovery remain visible when relevant. Open proposals and the current shared plan from the Plan tab or the corresponding chat reply.

Local synthetic UI checks in Chrome and WebKit covered all three tabs at 1366, 1024, 390 and 360 px without horizontal overflow. The local demo's chat timeline gained about 157 px on the desktop and 190 px on the phone viewport compared with the previous layout. Keyboard opening/dismissal, preference/date retention, Refine and fixture generation were exercised. No hosted planning or routing request was made. The earlier Weekend timing fix still needs a deliberate live acceptance attempt.
