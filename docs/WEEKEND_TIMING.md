# Weekend planning timing repair — December 20, 2026

## Production evidence

Read-only inspection of the fresh Weekend thread found two active signed-in members, no mapped/removed guest, no applied summary or confirmed outing (shared revision 0). The relevant request is `22559d47-c561-41e5-b239-34215d27385e`, created 2026-12-20 20:07:05 Eastern (December 21 01:07:05 UTC). It is a ready receipt with a choose-time result, content version 11, session revision 1 and nine source messages. The stored source versions and references resolve to the original messages.

The recorded request hash exactly matched the reconstructed request with area Columbus, Ohio, radius 8 km, open activity category, null date/start/end/timezone and no reference-date override. The thread had no persistent destination. The resolved provider area/timezone is not retained in a choose-time receipt. The code uses its resolved area timezone in that case, and the Eastern source and Columbus location support replay with America/New_York. No fresh geocode was made to recover the discarded provider response.

| Source-linked schedule | Date in stored fact | Start | End | Status/strength | Date hint |
| --- | --- | --- | --- | --- | --- |
| Organizer, messages 1 and 3 (Saturday Dec 26, 2 to 4 pm Eastern) | null | null | 16:00 | proposed/firm, current | 2026-12-26 |
| Other signed-in member, message 5 (Dec 26, 2 to 4 pm) | null | null | 16:00 | proposed/firm, current, reported confirmed | 2026-12-26 |

Both claims were usable. Neither was excluded for identity, conflict or historical scope. The missing year in each cited calendar date was correctly left unknown in the canonical facts. The picker could propose the reference year 2026 from the dated conversation.

With a date of December 26, no organizer start, no standalone proposed-window start, no punctual start, and empty starts, the picker selected a default start. Values were earliest undefined, latest 16:00, requestedStart undefined, generated true, buffer 0 (future date), startMinutes 1020, start 17:00. This triggers the original `generated && latest && start >= latest` check. The recipe reproduces the exact stored choose-time message. Discovery stopped before venue search after resolving the area.

The original source validator accepts each 12-hour endpoint only when followed directly by its own AM/PM marker (or an exact HH:MM string occurs). For “2 to 4 pm” a model start of 14:00 is cleared, while 16:00 survives. The unit replay reproduces that behavior. The raw successful provider output was not retained, so whether Gemini originally supplied 14:00 or omitted it cannot be proven. The fix handles both cases.

Read-only inspection also found numeric personal caps of 25 and 20 with currency null in the extracted facts. The existing native USD-default rule applied, but “can only spend” was missing from the maximum comparison vocabulary. Both factual values were retained, and only the first cap participated in the old combined ceiling. This exact wording is now recognized as a maximum, keeping minimum/exact/unknown and currency rules intact.

## Repair

- The source validator now recognizes both endpoints of one increasing same-period range with a shared AM/PM suffix. It requires the model's endpoints to match the cited range. Separate messages cannot supply half a range, and ambiguous or contradictory ranges remain unresolved.
- Native schedule reconciliation can restore one omitted boundary for an existing unreviewed, current, nonconflicting personal schedule with one date hint and one cited calendar expression. It rechecks the actual message bodies, source IDs, sender identity and participant mapping. The existing boundary must agree with the single parsed range. It never transfers an endpoint between people, dates or unrelated facts. Original quotes and other constraints are preserved, with the restored fields still unreviewed. Existing exact-date validation remains in force.
- The extraction instructions explicitly explain shared-suffix windows and same-person citation of separate date/time messages. The remaining end-only failure explains the missing start or preparation-time restriction and includes participant-specific availability review.
- The narrow cap-language correction recognizes the evidenced “can only spend” phrase. A plain “can spend” remains unknown and contradictory minimum/maximum language remains unresolved.

The final in-memory replay of the actual stored summary and source map restores both independent 14:00–16:00 windows, proposes 2026-12-26 at 14:00–16:00 America/New_York, and yields a USD 20 shared ceiling. Non-schedule facts and original source text are unchanged. The date remains a proposed year and canonical exact dates remain null. No stored receipt, message, roster, or plan was modified.

## Verification

The deidentified nine-message fixture preserves original source sequence and timing phrases, separately tests retained 14:00 and omitted start, ambiguous ranges, different senders/dates, reviewed/historical/conflicting claims, private budget preservation and the exact cap phrasing. Disposable PostgreSQL exercises the real ChatPlanner using mocked extraction/area/discovery and reaches a ready venue comparison with the selected shared window, verifies known over-budget options are excluded, and checks idempotent replay.

The exact production replay is read-only. Local fixtures use no live provider. The earlier stored comparison still shows its historical result until the organizer makes a new deliberate request. Remaining acceptance: reload Weekend and make a plan once using the existing conversation, then verify date, time, source-linked limits and actual venue options. If it fails, inspect the receipt before considering another attempt. Never infer booking or confirmed attendance from an unreviewed proposal.

Evidence: ignored `artifacts/beta/weekend-timing/` contains sanitized metadata/replay and check logs. The provider response before validation and the original resolved-location payload are unavailable.
