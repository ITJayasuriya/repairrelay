# Repair summary export

RepairRelay maps to the [Open Repair Data Standard 0.3](https://standard.openrepair.org/standard.html),
checked 26 December 2026. Mapping version 1 produces a UTF-8 CSV and a separate
JSON manifest. Download both through **Export repair summary** in `/demo` or a
downloaded team event. Nothing is uploaded or publicly published by exporting.
This is a mapped local summary, not an ORA certification or a public dataset.

## Mapping contract

| CSV column                 | RepairRelay value                                                                                        |
| -------------------------- | -------------------------------------------------------------------------------------------------------- |
| `id`                       | Stable case UUID; provisional display references and ticket numbers are not used as identifiers          |
| `partner_product_category` | Original `Small electrical` or `Electronics` category                                                    |
| `problem`                  | Reported fault, shown in full for privacy review                                                         |
| `repair_status`            | `repaired` → `Fixed`; `repairable` → `Repairable`; `end-of-life` → `End of life`; no outcome → `Unknown` |
| `event_date`               | Confirmed team event date; explicitly entered practice date for demo                                     |
| `country`                  | Organiser-entered three-letter code; verify the actual ISO 3166-1 alpha-3 value                          |
| `data_provider`            | Organiser-entered organisation/provider name                                                             |

Operational status is never an outcome. A waiting-for-part ticket without a
recorded outcome remains `Unknown`. ORDS has an electrical/electronic scope;
Textiles, Mechanical, Other and unrecognised team categories are excluded and
listed by UUID/category in the manifest. The two broad eligible categories do
not identify a precise ORDS product category, so that optional field is omitted.
Brand, age and repair barrier are not collected and are also omitted.

The source definitions and codelists are in [ORDS field reference](https://standard.openrepair.org/standard.html#field-reference).
No category is inferred from fault text. Team intake with an arbitrary category
such as `Radio` stays excluded; use the existing exact eligible categories when
appropriate. Keep the full recovery record for every excluded ticket.

## Snapshot and recovery

Demo uses an atomic device snapshot and labels it synthetic/device-only. Team
uses the confirmed cached snapshot, read in one IndexedDB transaction with the
pending command count and membership request state. It retains the confirmed
cursor, open/closed state and event ID in the manifest. Pending intake, progress,
outcomes and notes are not projected into that confirmed summary. Export neither
sends nor removes them. The active account/generation is checked when reading
and immediately before each team download. Changing accounts hides the preview.

Sync and refresh before preparing the final team summary when online. An offline
export remains useful through a backend outage, but represents only the last
confirmed device snapshot. Other devices and later edits are not visible. A
prepared preview is frozen; preparing again creates a new snapshot and resets
the privacy confirmation. Changing metadata also invalidates the preview.

This summary is not a backup or restore format. Use **Back up demo data** or
**Download recovery record** for complete local work. Do not clear storage just
because a summary was downloaded. Export does not close the event. The event
close checklist and durable close request UI are separate unfinished work.

## Validation, privacy and sharing

Every included row is schema-validated before any file is offered. Invalid or
duplicate records fail the whole preparation. Country validation checks only
three-uppercase-letter shape; the organiser must verify the registered code and
where the event actually took place. Provider/date correctness also requires
organiser review. Empty eligible datasets offer an explanatory manifest only.

Preview all included faults and the exclusions before checking the review box.
Notes, assigned account identities, authentication data and command payloads are
absent from both files. Reported faults are free text and must contain no visitor
personal information. Correct any sensitive source text through the appropriate
record workflow before preparing a new export; the checkbox does not redact it.

CSV uses quoted cells, doubled embedded quotes and CRLF row delimiters; newlines
inside fields are preserved. Formula-like cells (including whitespace-prefixed
formula markers) receive a leading apostrophe in CSV for spreadsheet safety.
The preview shows original text and the manifest declares this transformation.
Do not remove that protection when opening untrusted text in a spreadsheet.

A local download does not grant a public data licence. ORDS publication has its
own format, licensing and availability requirements; review them and obtain the
necessary rights before sharing. The application's source-code licence is not
a licence for an organiser's dataset. No data licence or public publication is
silently selected on the organiser's behalf.

## Reproduce validation

Run `npm test` for mapping, Unknown outcomes, exclusions, trust-boundary failures,
CSV quoting and formula neutralisation. Run
`npm run test:e2e:local -- tests/repair-summary.spec.ts tests/demo-journey.spec.ts`
for offline downloads, keyboard/focus, review invalidation, storage failure and
account isolation in Chromium/WebKit. Linux CI additionally requires Firefox.
`npm run test:db:browser` uses disposable local Supabase and verifies the rendered
team downloads against an actual committed database snapshot without changing
that snapshot. No hosted reset, seed or production credential is used.
