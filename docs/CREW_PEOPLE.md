# People · the campfire crew

December 20, 2026 · Campfire People checkpoint. Verification was performed locally above `64e52be`.

The conversation’s People tab now presents an original inline SVG night oasis, a central brand-color fire, six member seats plus an expandable bench, and an always-visible Invite seat. The selected person’s shared planning facts appear beside the scene on desktop and below it on phones. Group settings consolidates the existing shared/private details, saved-group management, explicit planning-identity mappings, rename and leave controls.

## Try it without a provider

With the existing development server running, open **http://127.0.0.1:5173/?design=chat**, then **People**. Select a seat with a pointer, or focus it and use the arrows/Home/End followed by Enter/Space. Select **You → Add a planning detail → Budget per person**, enter a synthetic value and Apply changes. Select another person: those chips are read-only. Open **Group settings**, then close with Escape; focus returns to its opener.

The existing demo identity controls let you switch to Sam. The demo remains explicitly simulated, resets on reload, and does not generate real invitations. Copy/Share/QR were exercised through isolated synthetic API fixtures instead. A real organizer must deliberately create the existing seven-day invitation before those actions are available. QR generation stays on the device using the MIT-licensed `qrcode-generator` 2.0.4; there is no external QR service.

## Identity and editing

- Colors derive from the existing stable conversation-member ID, using the same shared palette as ChatAvatar and planning avatars. Matching names never establish identity. No new public/global account identifier is exposed. Anonymous aggregate vote pebbles stay anonymous; they are not attributed to guessed voters.
- Membership is not an RSVP. Seats distinguish organizer/account/guest/access ended and supported availability; they never manufacture “In,” “Not coming” or “Hasn’t replied.” An unknown date/budget stays unknown, zero remains zero, and tentative/unreviewed facts keep their labels.
- Only the current member can use these inline editors. The server verifies the active authenticated or guest-credential membership, binds attribution to that identity or its existing explicit mapping, and rejects another member’s fact even if a client forges the request. Organizer correction tools retain their existing separate permissions.
- `PUT /api/chat/threads/:id/me/facts` reuses the shared strict fact model and existing field/reference validation. A member deliberately shares their own corrected fact; the server records a native member-authored statement and source link, preserves earlier evidence, and updates the same saved summary used by subsequent checks. It does not run AI or approve an outing.
- Submission identity makes retries idempotent. Content revisions reject stale edits and invalidate working fits/proposals. Private saved records remain private. Current confirmed venue snapshots and the shared plan revision are not rewritten. No migration is added.
- Access-ended seats retain their identity. Organizer **Re-invite** opens invitation controls with an explicit warning: a new link does not silently restore an inactive identity. The existing server does not restore an already removed account through join. No nudge capability exists, so none is implied.

## Motion and accessibility

Scene, seat, detail panel, invite card and native modal drawer are separate components. SVG scenery, CSS and on-demand Web Animations API particles replace no application state. A click restarts one nine-spark burst, avatar hop/ring and fire lean; cleanup removes particles. A thread refresh can trigger a visible, politely announced arrival without extra polling. A successful own edit highlights/focuses its actual saved row. Copy has a two-second check state with five sparks and a manual recovery message on failure.

Fire/embers are one calm ambient layer; seat bobbing is the second. **Stars are static** to honor the request’s stricter two-layer limit. IntersectionObserver, document visibility and the active People/drawer state pause ambient work. Reduced motion disables particles, fire/bob and movement; selection remains immediate and panels can fade. Native dialog focus containment/Escape and opener restoration are retained. Seats and controls have real button semantics, textual statuses, selected state and visible focus rings.

Rendered verification found and fixed an actual press bug: the global button `translateY(1px)` replaced absolute seats’ centering transform when their entrance animation was disabled by reduced motion. Dedicated seat/invite press transforms now keep the pointer target stationary. WebKit also required explicitly focusing the drawer opener and closing the modal before restoring focus.

## Verification and remaining limits

Fresh combined tree: **521 offline passes, 20 database-only skips; 106 disposable PostgreSQL passes**. Typecheck, lint, build and whitespace checks pass. The DB suite covers duplicate-name identities, own/other/foreign/revoked edits, concurrent retries, stale revisions, zero/unknown currency, private-budget retention and an unchanged seeded confirmed venue. Existing planning, travel, voting and recovery regressions remain in the full suite.

Actual local browser fixture checks cover organizer and regular member, one/eight people, desktop 1366px and phone viewport 390px, own editing, read-only others, access ended, bench/seat navigation, invite copy/share recovery paths, local QR, drawer/focus, reduced motion and overflow. Chrome uses real pointer interactions through Playwright; WebKit uses keyboard activation where this runtime’s pointer actionability was unreliable. Clipboard/native-share success uses deliberate synthetic stubs, not the OS share sheet. A polled synthetic arrival was also observed. Screenshots were opened and inspected; small-screen seat collisions were corrected. No unexpected app console errors were observed. WebKit is not Safari, and a 390px viewport is not a real phone or software-keyboard test.

Evidence is ignored under `artifacts/design/crew/`: command logs, `browser-results.json`, scene/edit/burst/drawer screenshots and `arrival.png`. Invitation fields and QR are masked in captures. Existing bundle-size advisory remains (main chunk about 1.04 MB minified / 308 KB gzip). No live AI, routing, email or hosted record change occurred during implementation or verification. The prior `64e52be` release still has pending bounded live planning/travel acceptance and broader photo coverage. Deployment of this checkpoint requires separate verification.

## Changed files

- `apps/web/src/chat/`: new `CrewPeople.tsx`, `CrewScene.tsx`, `CrewSeat.tsx`, `CrewMemberDetails.tsx`, `CrewInviteCard.tsx`, `CrewSettingsDrawer.tsx`, `crew-motion.ts`, `crew-presentation.ts`, `crew.css`, `crew.test.tsx`; updated `ChatRoom.tsx`, `ChatPeopleManagement.tsx`, `demo.ts`.
- `apps/web/src/planning/FactEditor.tsx`, `peoplePresentation.ts`, and `apps/web/src/styles.css`: reuse the editor with locked inline attribution, shared identity palette and stylesheet entry.
- `apps/api/src/chat/router.ts`, `store.ts`, `database.integration.test.ts`; `packages/planning/src/chat.ts`: validated member-bound self-edit contract, persistence and permission/regression checks.
- `apps/web/package.json`, root `package-lock.json`: pinned local QR dependency.
- `docs/CREW_PEOPLE.md`, `CONVERSATIONS.md`, `PROGRESS.md`: current behavior, evidence and limits.
