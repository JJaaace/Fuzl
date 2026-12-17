# Venue comparisons in Conversations

Open an outing thread and choose **Make a plan**. Enter a US city and state or a five-digit ZIP, a date and a local start time. An existing outing destination can fill the area. Specify an activity or radius when helpful. Fuzl asks you to choose an area if the name is ambiguous. New threads start without a Nashville destination.

Fuzl resolves the area and retrieves listings from Geoapify. With usable listings, it extracts source-linked facts from recent eligible messages using Gemini and checks the listings against the current session. The search date does not resolve a tentative date in the chat. The Plan tab shows up to three options and marks the highest-ranked available choice. If every option still needs checking, the pick does too. Known firm conflicts are excluded or block choosing. Plain listings can leave price, dated hours, accessibility, travel, and booking unresolved.

Chat members can vote and change their own vote. Ties remain visible in the counts. The organizer can review any eligible option, verify the summary and choose **Confirm shared plan**. This stores the selected listing and proposed timing in the chat. Booking and external plan publication are separate actions. The existing guest shortlist, public plan revision and RSVP flows remain available in the Plan tab. A fresh search retains the confirmed chat plan.

## Provider configuration and privacy

Set `VENUE_SEARCH_ENABLED=true` and `GEOAPIFY_API_KEY` in the private backend environment alongside the existing Gemini settings. Keep the existing account permissions and quotas. A normal search takes one Geoapify geocoding call, one Places call and at most one Gemini extraction. Ambiguous areas stop after geocoding. Follow up with an explicit area choice. Free credits and the credit cost per request vary by project and API, so check your [Geoapify project and pricing](https://www.geoapify.com/pricing/). No billing setup or paid fallback is needed for the fixture.

Geoapify gets the listed search filters. An account member can separately choose **Estimate my drive**, submit a ZIP and opt in to sharing the estimates. Geoapify receives the ZIP for lookup and coordinates for the drive matrix. Fuzl retains the one-way minutes, with unknown routes left blank. It keeps the submitted ZIP out of the chat and receipt. Another member sees minutes only when the person opted in to share them. Estimates use ZIP centers and do not model a specific departure address or guarantee traffic conditions. Private limits are checked server-side. They are excluded from provider inputs, travel explanations, and guest pages. [Geoapify Places](https://apidocs.geoapify.com/docs/places/places), [Geoapify Route Matrix](https://apidocs.geoapify.com/docs/route-matrix/).

## Exact-venue photos and reviewed prices

The existing Places source supplies venue listings. Fuzl displays **Photo unavailable** unless the backend has a reviewed image for that exact listing. A maintainer can set optional `FUZL_VENUE_EVIDENCE_JSON` to a JSON array of records with `id`, `name`, `address`, `lat` and `lon` from the provider listing. Before adding a record, compare the venue name, address and location with reliable evidence. Verify that the photograph depicts that branch and is licensed for reuse.

- Optional `photo` fields are `image`, `source`, `credit` and `license`. Supply the original HTTPS `upload.wikimedia.org` image URL and its matching `commons.wikimedia.org/wiki/File:…` page, with the photographer credit and `CC BY 4.0`, `CC BY-SA 4.0` or `CC0 1.0`. Cards link to the file and license. Unmatched files and failed images use the placeholder. Photos load from Wikimedia directly when a card comes into view. [Commons reuse and attribution](https://commons.wikimedia.org/wiki/Commons%3AReusing_content_outside_Wikimedia/en).
- Optional `price` fields are `amount`, `currency`, `checkedOn` and `url`. Use a public HTTPS source that supports the total per-person price for that exact location, including mandatory fees. `checkedOn` uses `YYYY-MM-DD`. Price evidence expires after seven days. If the source only gives a price tier, starting price or conflicting estimate, leave the total unknown.

The demo has no verified branch photos and makes no provider requests. No database migration is required for this change. Comparisons, votes and estimated minutes use the existing membership-checked planning receipts.

## Local demo

1. Start `npm run dev` and open `http://127.0.0.1:5173/?design=chat&venues=1`.
2. Choose **Make a plan**, fill the area with `02108`, choose a future date and enter `19:00`. Select **Find venues**. Three synthetic Boston-area options should appear with a pick, a price to check, and a known zero price across different cards.
3. Vote for one card, then vote for another. Expand **Estimate my drive**, enter `02108`, and calculate. Expand **Group travel** to see your estimated time and other members’ unknowns. These times are fixtures.
4. Choose **Review choice**, approve the shared summary, then select **Confirm shared plan**. Check the organizer confirmation and the booking uncertainty. The **People** tab remains available. Search `Springfield` to exercise disambiguation or `Marfa, TX` to exercise sparse results.
