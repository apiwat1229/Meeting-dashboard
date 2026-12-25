# CSR & GA monthly overview

## Intent

The CSR & GA daily page shows one day at a time, so results and trends across the month stay hidden in Excel files. A separate monthly page shows them, and the team enters and edits the data in the app. The daily page keeps working as it does today.

## Approaches considered

1. **Separate monthly page, data entered in the app (chosen).** Dates and areas are entered in fixed forms, so counts stay reliable.
2. Monthly page that imports the Excel files. The team keeps its habits, but the files use mixed date formats and layouts, so imports break easily.
3. One page that replaces the daily view. One place to look, but a long page and a change to how the team works each morning.

## What the page does

- Address: `/dashboard/CSR-GA/monthly?month=YYYY-MM`. Without a valid month it opens the current Bangkok month. Links connect it to the daily page.
- Who: signed-in CSR & GA users and administrators, the same people who can open and edit the daily page. Every save checks this again on the server.
- Sections, in order: monthly results, open follow-ups, CSR activities, photos, resident patrols, animal sightings, grounds work.
- Every section has an add button. Selecting a record opens it for editing or deletion.

## Data rules

- A result belongs to one month and has a value and an optional target.
- An activity appears in each month its dates touch. It can hold photos.
- A follow-up appears from the month it was raised until the month it is closed.
- A patrol with no findings counts as normal in all areas.
- Patrol, sighting and grounds sections show the six (patrol, grounds) or ten (sightings) months ending with the selected month.
- Headings that state a trend are calculated from the records.

## Not included

Excel import by users, approval steps, notifications, and changes to the daily page's data.

## Builder's calls

- UI text is English, like the rest of the app and the reports.
- Seven typed tables instead of one generic table, so the database rejects bad dates and numbers.
- Photos use the existing upload route and `media_attachments`.
- Figures from the 2026 reports load through a one-time script, not a migration, so other installations are unaffected.
