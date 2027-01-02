# Beban Penyeliaan — read-only supervision workload module

## Overview

`Beban Penyeliaan` is a read-only dashboard module added to the existing
React/Tailwind interface (`index.html` + `SupervisionView.html`) with a Google Apps
Script backend (`Supervision.gs`) and a dedicated Google Sheet as the source.
It reuses the dashboard navigation, visual primitives, loading helpers and
server-side access rules (`orgIdentity_()`), including the existing Google
sign-in / `@unisza.edu.my` / active `People` checks.

The dashboard shows:

1. **Beban Penyeliaan Mengikut Fakulti** — one sortable heatmap row per
   faculty with the selected assignment metric, a relative low-to-high shade
   scale, printed counts, and optional roster metrics (average assignments per
   active academic staff member and number of active staff with zero recorded
   assignments).
2. **Beban Penyeliaan Mengikut Bidang NEC** — a faculty × full NEC label
   heatmap with row totals, column totals, grand total, hover and keyboard
   focus details (faculty, full NEC label, count), and horizontal scrolling on
   small screens.

All UI labels are in Bahasa Melayu Malaysia. Names, `NOKP/PASSPORT` values and
raw source rows never leave the server; only aggregate counts and quality
metadata are returned to the browser.

## Configuration (Script Property)

Add a **separate** server-side Script Property in the Apps Script project:

| Property | Value |
| --- | --- |
| `SUPERVISION_SPREADSHEET_ID` | ID of the dedicated supervision source spreadsheet (the string between `/d/` and `/edit` in its URL). |

The existing `SPREADSHEET_ID` property is unchanged and continues to serve the
dashboard's other modules. No spreadsheet ID is hardcoded in `Supervision.gs`
or the frontend.

Dedicated source sheet supplied for this module:

`https://docs.google.com/spreadsheets/d/1C56XB_8jqZ28PiMJaY1ybQFRcudrX5AR7hUMmYU1pXQ/edit?gid=0#gid=0`

The Apps Script deploying account must be able to view that spreadsheet. The
module only uses read methods; there are no write endpoints, triggers, logging
of source rows or property mutations.

## Authorised import and deployment (completed 2026-01-02)

`DATA PENYELIA PG 30122026.xlsx` was imported into the dedicated Google Sheet
(`GGN: Supervisory Data`) on 2026-01-02 using the Sheets API in `RAW` mode,
preserving the exact tab names and cell/header-row positions:

- `Bil Penyeliaan Aktif` — 513 rows × 8 cols
- `Bil Penyeliaan Aktif New` — 736 rows × 9 cols
- `BIl Staf Akademik Aktif` — 767 rows × 4 cols
- `Penyelia Bersama Unisza` — 321 rows × 4 cols
- `Penyelia Bersama Luar Unisza` — 218 rows × 4 cols

Read-back comparison against the workbook returned **0 mismatches** on all five
tabs, and the imported primary tab aggregates to **2,690** total, **2,008**
main and **682** co-supervision assignments. No workbook file, raw rows or
identity values were committed to the repository.

Operational configuration completed:

1. The dedicated source Sheet is shared **reader** with the Apps Script
   deploying account `pps_tdakademik@unisza.edu.my` (owner remains
   `fathurrahman@unisza.edu.my`). The source Sheet is treated as read-only by
   the module.
2. Script Property `SUPERVISION_SPREADSHEET_ID` was set on the Apps Script
   project to the dedicated source Sheet ID. Existing `SPREADSHEET_ID` was
   left untouched.
3. `clasp push --force` pushed the 8 project files to the Apps Script project.
4. A temporary one-time setup endpoint/function used only to write the Script
   Property was removed and the remote content was verified clean (no
   `setupToken` endpoint, `Supervision.gs` and `SupervisionView.html` present,
   manifest restored to `access: ANYONE`). The temporary deployment was
   deleted.
5. Production deployment `AKfycby9B2IOUFJeUyYcweNcyJCVLBpgeoGlvamA_VuDGvc3L8PWqMCHrFisseY6CynB3t8-`
   was updated in place to **@138 — Beban Penyeliaan read-only module**
   (production URL unchanged).

Setup verification: open **Beban Penyeliaan** in the sidebar (or
`?view=penyeliaan`) with an active `@unisza.edu.my` account. Because the web
app runs as `USER_DEPLOYING`, other signed-in users do not need Editor access
to the source Sheet.

## Tab mappings

Headers are mapped by name after trimming whitespace (`NAMA PENYELIA` and
`NAMA STAF AKADEMIK` headers are checked for schema compatibility but their
values are never returned or logged).

| Source tab | Role | Header row | Required/mapped headers | Treatment |
| --- | --- | --- | --- | --- |
| `Bil Penyeliaan Aktif New` | Primary source | Row 2 | `NOKP/PASSPORT`, `NAMA PENYELIA`, `FAKULTI`, `NEC`, `BIL PENYELIAAN AKTIF`, `BIL PENYELIA UTAMA`, `BIL PENYELIA BERSAMA`, `STATUS STAF` | Only tab aggregated into dashboard counts. Missing tab, empty data or missing headers shows **Data penyeliaan belum disediakan**. |
| `BIl Staf Akademik Aktif` | Optional staff roster | Row 3 | `NOKP/PASSPORT`, `NAMA STAF AKADEMIK`, `FAKULTI` | Matched to primary rows by `NOKP/PASSPORT` as text on the server. Roster faculty is used for roster denominators. Missing/empty/invalid roster is labelled **Liputan roster tidak tersedia**; roster metrics return `null`/`—`, not `0`. |
| `Bil Penyeliaan Aktif` | Reconciliation only | Located in first 6 rows (workbook row 3) | `NOKP/PASSPORT`, `BIL PENYELIAAN AKTIF`, `BIL PENYELIA UTAMA`, `BIL PENYELIA BERSAMA` | Totals are compared with primary totals and flagged if different. Never aggregated into the dashboard. |
| `Penyelia Bersama Unisza` | Reference report | Not read | — | Excluded from aggregation. |
| `Penyelia Bersama Luar Unisza` | Reference report | Not read | — | Excluded from aggregation. |

When the source spreadsheet is missing the primary tab or has no primary data
rows, the dashboard shows exactly **Data penyeliaan belum disediakan**.
Missing required headers return the same heading plus the missing header names
for configuration troubleshooting.

## Counting rules

- **Unit:** `tugasan penyeliaan`. Each primary row is a pre-aggregated count for
  one supervisor, faculty and NEC combination. The workbook has no student IDs,
  so no unique-student counting is performed or implied.
- **Metric options:**
  - `Semua` → sum `BIL PENYELIAAN AKTIF`
  - `Penyelia Utama` → sum `BIL PENYELIA UTAMA`
  - `Penyelia Bersama` → sum `BIL PENYELIA BERSAMA`
- **Status Staf filter:** independent from supervision role and assignment
  status. Default is all staff statuses; options come from trimmed
  `STATUS STAF` values in the source (for the sample: `AKTIF`,
  `TIDAK AKTIF`). Blank status is displayed as `TIDAK DINYATAKAN`.
- **Header/value trimming:** headers are matched after trimming surrounding and
  repeated whitespace; values are trimmed. `NEC` labels are preserved as full
  strings, including labels containing commas (a comma is not a delimiter).
  Blank `NEC` is mapped to **NEC tidak dinyatakan**.
- **Count parsing:** counts may be numeric text or numbers. Trimmed non-negative
  integers (for example `" 5 "`) become numbers. Blank/whitespace counts become
  `0`. Negative, decimal, non-numeric or non-finite values are **invalid
  counts**.
- **Flagged rows and displayed totals:**
  1. **Invalid count rows** — excluded from all dashboard totals and flagged
     (`Kiraan tidak sah`).
  2. **Missing supervisor identity or faculty rows** — excluded and flagged.
  3. **Repeated supervisor–faculty–NEC keys** — the first valid occurrence is
     retained; later duplicate rows are excluded to prevent double-counting and
     flagged (`Kunci … berulang`).
  4. **Total-versus-role discrepancy** — rows where
     `BIL PENYELIAAN AKTIF ≠ BIL PENYELIA UTAMA + BIL PENYELIA BERSAMA` are
     flagged but included: `Semua` uses the total column, and each role view
     uses its own column. As a result role totals may not sum to the total when
     such a row exists; this is surfaced in the quality notice.
- **Staff counts:** `NOKP/PASSPORT` is handled as text on the server (batch
  `getDisplayValues()` reads preserve leading zeros). Distinct supervisors are
  counted once by identity: multiple NEC rows for the same person count as one
  supervisor for unique/matched/roster staff counts.
- **Roster metrics (when roster coverage is available):**
  - **Denominator:** distinct active academic staff on the roster per roster
    faculty (`Staf Aktif (Roster)`).
  - **Numerator:** all valid primary rows (all staff statuses, all role metrics
    and all NEC labels) using the faculty on the roster for matched staff and the
    source faculty for unmatched staff, restricted to the current faculty scope.
  - **Average:** numerator assignments ÷ active roster staff for that faculty.
  - **Zero recorded assignments:** roster staff in that faculty with no valid
    primary row having a total count greater than zero.
  - **Independence and scope:** roster metrics follow only the **Fakulti**
    selection so the same faculty scope applies to numerator and denominator.
    They are independent of the `Status Staf`, role metric and NEC filters; the
    dashboard labels this scope. Faculty conflicts between primary and roster
    are flagged and the roster faculty is used for roster metrics. Roster-only
    faculties (no primary rows) are not added as heatmap rows; their aggregate
    count is noted in the quality panel. Missing roster → coverage unavailable
    and `null` metrics (never `0`).
- **Reference reconciliation:** `Bil Penyeliaan Aktif` is read only to compare
  total/main/co-supervision totals. Differences are flagged; the reference tab
  never contributes to heatmaps or totals.
- **Zero versus missing data:** an explicit recorded `0` is printed as `0` with
  a known-zero style. Missing roster metrics are `—` with
  **Liputan roster tidak tersedia** and a dashed/missing legend marker.

## Dashboard behaviour and states

- Sidebar entry **Beban Penyeliaan** (also reachable with `?view=penyeliaan`).
- Filters: metric tabs (`Semua`, `Penyelia Utama`, `Penyelia Bersama`),
  `Status Staf`, `Fakulti`, `Bidang NEC`, reset and refresh. A faculty
  selection narrows both heatmaps and the roster-metric scope; a NEC selection
  narrows the NEC columns.
- The faculty heatmap is sortable by clicking column headings (with
  `aria-sort`), prints counts in each row, and labels the colour scale
  **Skala relatif kepada pilihan semasa**. Equal counts receive the same shade.
- The NEC heatmap prints full NEC headings, keeps row/column totals and grand
  total, exposes full faculty/NEC/count details on hover and keyboard focus
  (also via `title` and `aria-label`), and uses horizontal scrolling with
  sticky first column/header cells on mobile.
- States covered: loading skeleton, no-results
  (**Tiada hasil untuk penapis semasa.**), configuration
  (**Konfigurasi belum lengkap** when `SUPERVISION_SPREADSHEET_ID` is absent),
  data-access error (source cannot be opened/read or access denied), and empty
  source (**Data penyeliaan belum disediakan**).

## Server and privacy

- Every `getSupervisionBeban` request calls `orgIdentity_()` first, enforcing
  the dashboard's existing session, domain, active `People` and role rules.
- Primary/roster/reference tabs are read in batches of 500 rows using
  `getDisplayValues()`.
- The response contains aggregate counts, labels/options, quality flags and
  roster coverage metadata only — no `NOKP/PASSPORT`, names or raw rows.
- No logging calls or spreadsheet writes exist in `Supervision.gs`.
- Automated fixtures are synthetic and contain no real names, identity numbers
  or source rows.

## Verification results

Run locally:

```bash
node scripts/check-supervision-beban.js
node scripts/check-leave-calendar-embed.js
node scripts/check-navigation-performance.js
```

Results on this change:

- `scripts/check-supervision-beban.js`: **61 checks passed**. Covers trimmed
  header mapping, numeric text, duplicate keys, missing NEC, comma NEC labels,
  total-vs-role discrepancy, ties/zero/missing heat styles, roster coverage and
  conflict handling, missing roster (`null`, unavailable), empty source,
  configuration/access states, entry-point access check, batched reads,
  aggregate-only response, read-only static checks, navigation integration and
  required BM labels/states.
- `scripts/check-leave-calendar-embed.js`: **21 checks passed** (existing).
- `scripts/check-navigation-performance.js`: **47 checks passed** (existing).
- Combined `index.html` + included `SupervisionView.html` Babel script parsed as
  JSX without syntax errors.
- Complete sample verification (attached
  `DATA PENYELIA PG 30122026.xlsx`, read locally read-only with identity values
  hashed and names discarded in memory; no data persisted in the repository):
  - Default `Semua`, all staff statuses: **2,690** `tugasan penyeliaan` across
    **14** faculties and **32** NEC labels; faculty heatmap sum **2,690**;
    NEC matrix grand total **2,690** (14 × 32); unique supervisors **510**.
  - Role totals: `Penyelia Utama` **2,008**, `Penyelia Bersama` **682**.
  - `Status Staf = AKTIF`: **2,644** assignments; unique supervisors **486**.
  - Quality flags on complete sample: 0 invalid counts, 0 missing keys,
    0 duplicates, 0 total-vs-role discrepancies, 0 blank NEC.
  - Reference reconciliation: primary **2,690** = reference **2,690**
    (matched).
  - Roster coverage: available; **764** active academic staff, **486**
    matched supervisors, 0 faculty conflicts, 15 roster faculties (1
    roster-only faculty with 13 staff reported but not added as a heatmap row);
    **265** zero-assignment staff across the 14 displayed faculties.
  - Missing roster simulation: coverage unavailable, all roster metrics `null`.
  - Roster metrics remained identical across role/NEC/status filter changes.

## Local changes and setup summary

Added:

- `Supervision.gs` — batched read-only server, aggregation, validation, quality
  flags, roster metrics, reconciliation, access enforcement.
- `SupervisionView.html` — React/Tailwind module component and heatmap helpers,
  included into the existing dashboard script.
- `scripts/check-supervision-beban.js` — synthetic automated checks.
- `docs/beban-penyeliaan.md` — this documentation.

Modified minimally:

- `Code.gs` — add `penyeliaan` to `APP_VIEWS_`.
- `index.html` — include `SupervisionView`, sidebar navigation item, view render,
  initial-view allow-list and topbar title. Existing uncommitted local changes
  in `index.html`, `board.html`, `docs/organisation-tasks.md` and
  `scripts/check-leave-calendar-embed.js` were preserved.
- `README.md` — document the new Script Property and module link.

Completed operational actions: source workbook import into the dedicated Google
Sheet (all five tabs, exact read-back), `SUPERVISION_SPREADSHEET_ID` Script
Property configuration, reader sharing with the deploying account,
`clasp push --force`, cleanup of temporary setup function/deployment, and
production deployment update to **@138**. Linear write-back was not performed.

Rollback/next steps: the module is read-only, so rolling back code requires
reverting the relevant commit/files and redeploying; no spreadsheet data schema
or production database migration is involved. Smoke-test the **Beban
Penyeliaan** view with an active `@unisza.edu.my` account after deployment.
