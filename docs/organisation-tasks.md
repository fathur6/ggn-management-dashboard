# Organisasi & Tugasan — operational organisation and task coordination

Additive module for the GGN Pelan Taktikal PPS web app. It adds an interactive
organisational hierarchy, task delegation and department registers without
changing the tactical project model.

## What ships in this iteration

| Area | Status |
| --- | --- |
| Organisation tables (departments, positions, chart nodes, appointments) | Implemented |
| Idempotent seeding of the PPS structure (3 departments, 8 positions, 10 nodes) | Implemented |
| Interactive top-down chart with SVG connectors, one-to-many branches | Implemented |
| Position cards with active / overdue / completed counts and quick actions | Implemented |
| Position drawer (incoming, outgoing, completed) | Implemented |
| Task creation with issuer/recipient positions, priority, due date & time | Implemented |
| Task lifecycle: PLANNING → ONGOING → COMPLETED, deadline health | Implemented |
| Progress updates, acknowledgement, completion, cancellation, reopening | Implemented |
| Task discussion thread and progress history | Implemented |
| My Tasks (received / issued / completed / all), department register, archive | Implemented |
| In-app notification bell with unread count and mark-as-read | Implemented |
| Ringkasan operational summary block | Implemented |
| Calendar integration of task deadlines | **Not yet** (phase 5 remainder) |
| Attachments (Drive) | Implemented — one sub-folder per task under the shared root folder |
| Appointment administration (UI) | Implemented — Tetapan → Struktur organisasi dan lantikan |
| Chart node administration (UI) | Implemented — Tetapan → Struktur carta |
| Position CRUD (create, rename, deactivate, delete) | Implemented — Tetapan → Jawatan |
| Email notifications | Implemented, opt-in via `NOTIFY_EMAIL=on` script property |
| CSV export of task registers | Implemented |
| CSV import of tasks | Implemented — Tetapan → Import tugasan (CSV) |

## New sheets (all additive)

| Sheet | Purpose |
| --- | --- |
| `Departments` | departmentId, code, nameMY, nameEN, order, active |
| `Positions` | positionId, code, titleMY, titleEN |
| `OrgNodes` | department-scoped node: nodeId, departmentId, positionId, parentNodeId, order |
| `Appointments` | appointmentId, userId (e-mail), positionId, departmentId, type, effective dates |
| `OpTasks` | task record incl. issuer snapshots, owner department, status, progress, recordState |
| `OpTaskAssignments` | accountable recipient per task with its own status/progress |
| `OpTaskDelegates` | additive delegate colleagues (lazy sheet): user/appointment snapshots, note, checklistItemId/Text, status/progress, completedAt/By, isActive |
| `OpTaskComments` | discussion thread |
| `OpTaskProgress` | append-only progress history |
| `OpNotifications` | in-app notifications with `eventKey` idempotency |

`People` remains the user directory; `userId` is the e-mail address. The
existing tactical sheets (`Objectives`, `Initiatives`, `Milestones`, `Tasks`,
`AuditLog`) are untouched.

## Migration

Admin only, from **Tetapan → Tindakan pentadbir → Sediakan / kemas kini modul**
or by calling `migrateOrganisationModel()`.

* Creates any missing sheet and verifies headers; aborts instead of overwriting
  a sheet with unexpected headers.
* Seeds departments, positions and chart nodes by code — running it twice adds
  nothing.
* Seeds appointments by matching officer names against `People`; unmatched
  names are returned in `report.unmatched` for the administrator to complete.
  No e-mail addresses are invented and no fictional tasks are created.

After seeding, positions are appointed through `appointOfficer({ positionCode,
departmentCode, email })`. It is idempotent per position+department; replacing
an officer deactivates the previous appointment (never deletes it) and audits
both sides.

Rollback: delete the nine `Departments … OpNotifications` sheets. Nothing else
is modified, so the tactical application keeps working.

## Task lifecycle

```
PLANNING (0%) ──progress > 0──► ONGOING (1–99%) ──complete──► COMPLETED (100%)
        └──────────── cancel ───────────► CANCELLED
COMPLETED ──reopen (admin, reason)──► ONGOING (99%)
```

Deadline health is computed independently of status:
`ON_TRACK`, `DUE_SOON` (3 days), `DUE_TODAY`, `OVERDUE`, `COMPLETED_ON_TIME`,
`COMPLETED_LATE`. Completed tasks are never reported as currently overdue.

## Permissions

| Action | Who |
| --- | --- |
| Create task | Any active People user (issuer is taken from the session) |
| View task | Issuer, recipient, PPS Admin, department lead of the owner/issuer department |
| Update progress / complete / acknowledge | Accountable recipient, or PPS Admin |
| Cancel | Issuer or PPS Admin |
| Reopen | PPS Admin only, reason required |
| Comment | Issuer, recipient, PPS Admin, department lead |
| Run migration | PPS Admin |

Every mutation writes to `AuditLog` and returns a fresh task view. The issuer
identity is derived server-side (`getSessionIdentity_`) — the frontend cannot
spoof it.

## Concurrency and integrity

* `LockService` wraps migrations and task mutations.
* Optimistic concurrency: `version` must match; stale writes are rejected.
* Task creation accepts a `requestKey` so a double submit returns the original
  task instead of creating a duplicate.
* Task and assignment rows are written together; assignment status/progress is
  the authoritative execution record and is mirrored to the task row by one
  service path.

## Role matrix in production (2026-12-12)

| Role | Count | Who |
| --- | ---: | --- |
| PPS_ADMIN | 3 | fathurrahman (system owner), mutiasobihah (Dean), pps@ (shared account) |
| DEPARTMENT_LEAD | 3 | whishamudin (HES), ariffahimi (Pentadbiran), fatinhannani (Akademik) |
| STAFF | 18 | 2 coordinators in Akademik, 16 PPS support staff (Pentadbiran) |
| VIEWER | 1 | pps_tdakademik (mail/service account) |

Departments: Akademik 5, Pentadbiran 19, Hal Ehwal Siswazah 1. The 16 support
staff were cross-checked against the UniSZA staff directory (PPS, kodjab 28):
they are the Graduate School's office secretary, administrative assistants and
clerks, so Pentadbiran is correct. Four of them (Nor Shahirah Mansor, Rosliza
Arifin, Rodhiah Yazid, Aida Afiqah Alias) appear outside the PPS listing in the
directory; their display names were filled but their department may need review.
Two accounts were found in the PPIR listing (Pusat Pengurusan Infostruktur &
Rangkaian) and set to VIEWER: Robiah binti Arifin and Mohamad Aisar Nazmi bin
Maridzuan (both Pegawai Teknologi Maklumat).

## Production state (2026-12-12)

Migration run on the production spreadsheet: 3 departments, 8 positions,
10 chart nodes created. Seven officers were appointed across ten
position/department slots, and their `People.displayName` values were filled in
(they were previously blank). No task records were seeded.

## Verification performed

Local harness with a `google.script.run` stub
(`.superpowers/brainstorm/dev-harness/`):

* Chart: 10 nodes / 3 department panels, 11 SVG connector paths, Dean shared
  across all three charts, one-to-many branches under Deputy Dean (Academic).
* Tabs: Struktur, Tugasan Saya (2), Tugasan Jabatan (2), Arkib (1).
* Task drawer: progress slider, complete, cancel, comment, history.
* Position drawer: incoming/outgoing/completed tabs, assign action.
* Create form: recipient list, priority, due date/time, validation.
* Ringkasan operational summary renders alongside the tactical KPIs.

Not yet exercised against production data.

## Linking a task to a tactical project

The task form no longer asks for a free-text project id. **Projek taktikal
berkaitan** is a dropdown of every legacy project below 100% (`getProjectOptions`),
showing title · department · progress.

Choosing **+ Cipta projek taktikal baharu…** opens an inline panel (title,
department, start date, baseline date, priority). `createLegacyProject` appends a
row to `Status Projek PPS` — the same sheet the dashboard reads — with 0%
progress, so the new project immediately appears in Ringkasan and Projek & Skop.
The action is audited.

`deleteLegacyProject` removes a project created by mistake, but only while it is
still at 0%, has no actual finish date and no linked operational tasks.

Verified on 2026-12-13: created a test project (17 → 18 open projects, id
`STATUS-PROJEK-PPS-31`), confirmed it appeared in the options list, then deleted
it (back to 17).

### Multiple instructions per project

Any number of operational tasks may point at the same tactical project; there is
no uniqueness constraint on `relatedProjectId`. The project drawer lists them
(`getProjectTasks`) with status, recipient, due date and progress, links each to
its task detail, and offers **+ Arahan untuk projek ini**, which opens the task
form pre-filled with that project.

Caveat: legacy project ids are derived from the sheet row number
(`STATUS-PROJEK-PPS-<row>`), so deleting a legacy row shifts the ids of every
row below it. `deleteLegacyProject` therefore refuses to delete a project that
still has linked tasks. A future improvement is an immutable project id column.

## Bulk task import (CSV)

`importOperationalTasks({ csv, dryRun, issuerAppointmentId })`, admin or
department lead. Columns are order-independent:
`title, description, recipientEmail, departmentCode, positionCode, priority,
dueDate, dueTime, relatedProjectId`. The recipient appointment is resolved by
e-mail, optionally narrowed by department/position code (required when the
person holds more than one appointment). Duplicates are skipped using a
`requestKey` built from title + recipient + due date, so re-importing the same
file is safe. A dry run validates without writing; the batch is audited once.

Note: Google Sheets can lag on read-after-write, so the UI refreshes after an
import before acting on the new rows.

## Appointment history

`getPositionHistory({ positionId, departmentId })` lists every appointment for
that slot — current and past — with officer name, type, effective dates and
active state. Exposed as **Sejarah** on each organisation slot.

## Appointment effective dates

`updateAppointment` records effective-from / effective-to and the appointment
type (permanent, acting, temporary). Expired appointments stay in the sheet so
history is preserved; the chart simply shows the active one. Settings exposes a
**Tarikh** action on every occupied slot (validated: start must not be after
end).

## Incident (2026-12-19): main page showed "Ruang kerja tidak dapat dibuka"

`getExecutionBootstrap` returned `undefined` over `google.script.run` once the
AuditLog sheet reached 240 rows (~133 KB), pushing the response past the
serialisation limit. The UI never reads AuditLog, so it is now omitted from the
bootstrap response (still written server-side). Payload dropped from ~171 KB to
~38 KB. Verified both `/exec` and `/exec?board=1` load again (v38/v39).

## Rich daily digest (v32) & module e-mail (v42+)

`sendDailyTaskDigest(force)`:

- Runs **Sunday–Thursday** only (Friday/Saturday skipped unless forced).
- One **rich HTML e-mail per recipient** with two sections: **Tertunggak** (red
  fill rows) and **Aktif** (amber for due soon / due today). Bold titles, dark
  header row, task code, due date, status, progress and health.
- A **separate rich e-mail per issuer** listing the overdue instructions they
  issued, with the recipient column (only when the issuer differs from the
  recipient).
- Requires `NOTIFY_EMAIL=on`; de-duplicates per day via the
  `LAST_DIGEST_DATE` script property; failures are written to AuditLog as
  `DIGEST_FAILED`.
- `previewDailyTaskDigest()` (admin) returns the HTML without sending.
- `installTaskDigestTrigger()` installs a single daily trigger at **08:30
  Asia/Kuala_Lumpur** calling `sendDailyTaskDigest`.
- Settings → Digest panel offers Hantar sekarang, Pratonton emel and Pasang
  trigger 8:30 pagi.

### Enabling the digest (updated 2026-12-22)

1. `setDigestSetting(true)` → `NOTIFY_EMAIL=on` (done).
2. **Account ownership (important):** the Apps Script project owner / deploying
   account is **pps_tdakademik@unisza.edu.my** ("Timbalan Dekan Akademik PPS");
   fathurrahman@unisza.edu.my is only an Editor. The web app executes as
   USER_DEPLOYING (owner), while installable triggers run as the account that
   created them. New scopes must therefore be authorised by the account that
   will execute the e-mail code (ideally the owner account, with triggers
   recreated there), otherwise web-app calls fail with `You do not have
   permission to call GmailApp... / ScriptApp...`.
3. **pps@ send-as alias:** confirmed 2026-12-23 that the owner account
   `pps_tdakademik@unisza.edu.my` already has **UniSZA Graduate School
   <pps@unisza.edu.my>** in Gmail "Send mail as". All module e-mail is sent
   from that executing account as `pps@unisza.edu.my` ("GGN·Pulse", reply-to
   `pps@unisza.edu.my`) via
   `GmailApp.sendEmail(..., { from: 'pps@unisza.edu.my', replyTo: 'pps@unisza.edu.my' })`.
   If the alias is missing on the executing account, sending fails loudly
   (AuditLog `DIGEST_FAILED` / `EMAIL_FAILED`) rather than falling back to the
   deployer. The pending alias started on fathurrahman's Gmail is not needed
   and should be removed once owner execution is active.
4. Run `getMailSenderStatus()` in the Apps Script editor once (as that account)
   and approve the new **Gmail** permission (`https://mail.google.com/`); the
   log prints the alias list and `aliasReady: true`.
5. Run `installTaskDigestTrigger()` in the editor (approve `script.scriptapp`
   if prompted). It ensures both triggers exist and logs `aliasReady` plus
   the active Dean recipients:
   - daily digest `sendDailyTaskDigest` — every day 08:30 Asia/Kuala_Lumpur;
     the handler itself skips Friday/Saturday.
   - weekly Dean report `sendWeeklyDeanReport` — **Khamis 16:30
     Asia/Kuala_Lumpur**.
6. `sendDigestTestMail('fathurrahman@unisza.edu.my')` or
   `sendDeanReportTestMail('fathurrahman@unisza.edu.my')` sends a test copy
   without touching `LAST_DIGEST_DATE` / `LAST_DEAN_REPORT_DATE`.

### E-mail design & weekly Dean report (v42–v45)

- **Sender**: every module e-mail (daily digest, issuer digest, task
  notifications, test mails and Dean report) is sent from
  **pps@unisza.edu.my** ("GGN·Pulse") via GmailApp. Requires the `mail.google.com`
  scope and the verified Gmail send-as alias.
- **Buttons**: every HTML e-mail has three button-only calls to action — the
  raw URL is hidden in the `href`, only the button label is shown — plus an
  inline GGN·Pulse logo (`cid:pulseLogo`, resized JPEG stored in
  `assets/ggn-pulse-logo.jpg`):
  - **Quick Dashboard** → `https://go.ggnpps.workers.dev/task-dashboard`
  - **Full Dashboard** → `https://script.google.com/a/macros/unisza.edu.my/s/AKfycby9B2IOUFJeUyYcweNcyJCVLBpgeoGlvamA_VuDGvc3L8PWqMCHrFisseY6CynB3t8-/exec`
  - **GGN·Pulse Apps** → `https://ggn-task.netlify.app/`
  The plain-text fallback keeps the URLs on separate lines for text-only
  clients; the preview functions swap the cid for a data URI so the logo
  shows in the preview tab.
  **Full Dashboard link update (v68, 2026-12-28):** `MODULE_EMAIL_LINKS_.full`
  now points directly to the production Apps Script deployment
  `/a/macros/unisza.edu.my/s/.../exec` (instead of the previous
  `go.ggnpps.workers.dev/ggn-tactical` short link); applies to both HTML
  button and plain-text fallback in all module emails.
- **Weekly Dean report (v47)**: `sendWeeklyDeanReport(force)` runs every
  **Thursday 4:30 pm Asia/Kuala_Lumpur**
  (`onWeekDay(THURSDAY).atHour(16).nearMinute(30)`), sent **every week
  regardless of task status**. It is an executive report addressed to the
  Dean ("Salam sejahtera"), **not** a staff task reminder:
  - **Telah Disiapkan** — completed tasks, with `Siap: yyyy-MM-dd` under the
    due date.
  - **Lewat** — overdue active tasks.
  - **Dirancang** — planned/ongoing tasks not yet due, sorted by due date.
  - **Dibatalkan** — shown only if any cancelled tasks exist.
  Each section always renders with an empty-state line; the counts strip
  shows Jumlah / Disiapkan / Lewat / Dirancang / Dibatalkan. Subject:
  `[GGN] Laporan Mingguan Dekan · <date>`. Recipient is resolved dynamically
  from the active **DEAN** appointment — verified as **Prof. Madya Dr. Is.
  Mutia Sobihah binti Abd Halim <mutiasobihah@unisza.edu.my>**. De-duplicates
  per Thursday via `LAST_DEAN_REPORT_DATE`; `force=true` bypasses day/duplicate
  checks. `previewDeanWeeklyReport()` (admin) returns HTML/counts/recipient
  without sending.
- **Duty-day bug fixed**: trigger handlers receive an event object, so
  `sendDailyTaskDigest(force)` previously treated it as truthy `force=true` and
  skipped the workday/duplicate guards. Both handlers now require
  `force === true` explicitly; `triggerAdminContext_()` also falls back to
  `Session.getEffectiveUser()` in trigger context.
- **Settings → Digest panel** now shows sender alias readiness, trigger
  presence, active Dean recipient, last run dates and offers preview/send for
  both the daily digest and the weekly Dean report plus a combined
  "Pasang / semak trigger" action.

**Live status 2026-12-23 (v50) — e-mel disahkan berfungsi:** owner account
`pps_tdakademik@unisza.edu.my` signed in via the browse admin profile
(`chrome-amans-macbook-air-2026-3`, set as preferred browser) and granted
the Gmail + script.scriptapp scopes in the Apps Script editor. The owner
already has the `pps@unisza.edu.my` send-as alias on that account. Fathurrahman's
duplicate triggers were deleted; the two remaining triggers are owned by
`pps_tdakademik` (`sendDailyTaskDigest` 08:30 daily and `sendWeeklyDeanReport`
Thursday 16:30 MYT). Code now permits the script owner identity in digest/
Dean/trigger management functions (`canManageDigest_`) without changing
People roles; web-app calls by fathurrahman still require PPS_ADMIN.
Verified live:
- `sendDigestTestMail()` as owner delivered to pps_tdakademik inbox from
  **PPS GGN <pps@unisza.edu.my>** at 08:17 MYT; header logo and inline icons
  rendered; three buttons resolve to the correct URLs with no visible raw
  URL text (links: task-dashboard, ggn-tactical, ggn-task.netlify.app).
- `sendDeanReportTestMail()` delivered at 08:20 MYT from
  **PPS GGN <pps@unisza.edu.my>** with the executive report: Jumlah 5 /
  Disiapkan 2 / Lewat 1 / Dirancang 2 / Dibatalkan 0, "Telah Disiapkan"
  rows with `Siap: 2026-12-21` etc, "Lewat" and "Dirancang" sections.
- Settings → Digest panel now reports Penghantar `pps@unisza.edu.my`, alias
  sedia, both triggers ada, Dean recipient
  `mutiasobihah@unisza.edu.my`; no permission errors.

Sender display name changed to **GGN·Pulse** (v51, @115); verified live 08:24 MYT — mailbox shows From **GGN·Pulse <pps@unisza.edu.my>**.

Minor cleanup left: an unverified `PPS GGN <pps@unisza.edu.my>` send-as entry
still shows on fathurrahman's Gmail; it is unused and can be deleted any time.

## Daily digest

`sendTaskDigest()` builds one e-mail per officer with their open workload
(active, overdue, due soon, first 12 tasks) and `installTaskDigestTrigger()`
creates a single 08:00 Asia/Kuala_Lumpur trigger. Both require the
`NOTIFY_EMAIL=on` script property; without it the digest is skipped with an
explicit reason instead of failing.

## Purging test records

`purgeCancelledTask(taskId)` permanently deletes a **cancelled** task plus its
assignments, comments, progress history, notifications and Drive folder.
Restricted to PPS Admin and refused for any task that is not cancelled, so live
work cannot be lost. Used once to remove the attachment test task on
2026-12-13.

## Morning board (board.html)

`board.html` is a separate, read-only screen for the office wall: organisation
chart only (no sidebar, no tabs), a live clock, three headline counters
(aktif / hari ini / tertunggak), a "hari ini" chip on cards with tasks due
today, auto refresh every 3 minutes, and a position drawer that lists that
officer's tasks. Clicking a task shows its details read-only.

It calls the same backend as the main app (`getOrganisationBootstrap`,
`getOperationalTasks`, `getOperationalTaskDetail`), so data is identical;
`index.html` is untouched. `doGet` serves it when `?board=1` is present and the
domain gate still applies:

`.../exec?board=1`

The board header carries two quick buttons beside the title: **Pelan Taktikal**
(opens the main app, `target=_top`) and **Portal PPS** (the PPS Google Site in a
new tab).

## Direct links (deep links)

`doGet` accepts `?view=` and the client starts on that view, so a bookmark lands
straight on the page after the Google sign-in redirect.

| View | URL suffix |
| --- | --- |
| Ringkasan | `?view=ringkasan` (default) |
| Projek & Skop | `?view=projek` |
| Organisasi & Tugasan | `?view=org` |
| Timeline | `?view=timeline` |
| Pencapaian | `?view=pencapaian` |
| Kalendar | `?view=kalendar` |
| Tetapan | `?view=tetapan` |

Unknown values fall back to Ringkasan. The Organisasi module mounts automatically
when the view is `org`.

## Parity between the board and the main module

Both entry points now share the same customisations:

| Feature | Main app | Board (`?board=1`) |
| --- | --- | --- |
| Portfolio-first chart (primary dept open, others Buka/Kecilkan) | yes | yes |
| Gelap / Cerah toggle (shared `ggn-theme` localStorage key) | yes | yes |
| Notification bell | yes | yes |
| Full task drawer (edit, progress, checklist, attachments, comments, history) | yes | yes |
| Progress bar per task in the position drawer | yes | yes |

The board keeps two extras: the live clock with 3-minute auto refresh and the
quick links to the main app and the PPS portal.

## Portfolio-first board and open collaboration

- The board opens the department that matches the user's `People.department`
  first, marked **Portfolio anda**; the other departments start collapsed with
  a **Buka** toggle in their header.
- Every active workspace member can now **read any task**, update progress and
  add or tick checklist items (so colleagues can record that they helped).
  Acknowledge and Complete stay with the accountable recipient (or PPS Admin),
  Cancel with the issuer, Reopen with PPS Admin, and checklist deletion with the
  item creator, issuer, recipient or admin.
- The checklist now has three columns: checkbox · item · **who completed it**
  (`doneByName`, resolved from People on the server).

## Task delegation (v56)

- Task drawer (main app and board) shows a **Delegasi** button beside
  **Sunting arahan** when the viewer is the current (primary) recipient or
  PPS Admin (task not completed/cancelled).
- **Additive, not reassignment:** delegation creates rows in the lazy sheet
  `OpTaskDelegates`; the primary `ACCOUNTABLE` assignment (recipient, owner
  department, acknowledgement) is never changed. The original recipient
  therefore keeps seeing the task, remains accountable and can add more
  delegates at any time. Delegates are flagged `isDelegate` in the task view
  and see the task in their **Tugasan Saya** received/completed/all filters.
- **Multiple delegates:** the form lists available colleagues as checkboxes
  (select one or many). Already-active delegates are filtered out; duplicate
  submissions are skipped. Each delegate row carries an optional **Nota
  arahan** and/or a **petikan checklist** (selected from the task's checklist
  items; item text is snapshotted). Delegates can also be removed with
  **Buang** (`removeTaskDelegate`, soft-deactivate) by the recipient or PPS
  Admin while the task is active.
- **Scope:** recipients holding **Dekan, Timbalan Dekan, Penyelaras, Penolong
  Pendaftar or Penolong Pegawai Tadbir** positions (codes
  `DEAN|DD_|COORD_|AR_|PPT_` or matching titles; includes HES Hamizan) can
  delegate to **any active staff member regardless of portfolio or level**
  (`scope: 'ALL'`). Other roles (e.g. Pembantu Tadbir P/O) keep
  subordinate-only delegation from the org chart (`scope: 'SUBORDINATES'`).
- **Shared completion KPI:** `completeOperationalTask` may be called by the
  primary recipient, an active delegate, or PPS Admin. On completion every
  active delegate row gets `status=COMPLETED`, `progress=100`,
  `completedAt`, `completedBy`; task history/notification record "KPI
  dikongsi bersama: <names>" and task view exposes `completedWith`. Reopen
  resets delegate completion fields; cancel marks delegates CANCELLED; purge
  deletes OpTaskDelegates rows too.
- **Backend:** `taskDelegateInfo_` returns `{ scope, options }`;
  `getOperationalTaskDetail` returns `delegation` and each task view includes
  `delegates`/`isDelegate`/`completedWith`; `delegateOperationalTask` accepts
  `delegates: [{ appointmentId, note, checklistItemId }]` (legacy single
  `toAppointmentId` still tolerated); `removeTaskDelegate` deactivates one.
  Participant checks (`assertTaskParticipant_`, comments) include delegates;
  notifications/audit `DELEGATED` / `DELEGATE_REMOVED` recorded.
- **Live check 2026-12-23 (v56):** drawer on T-261223-006 shows 16 selectable
  colleagues as checkboxes, note field and "Petik daripada checklist" picker;
  unit checks confirm primary recipient stays `isRecipient`, delegate
  `isDelegate`, multiple rows created with note/checklist snapshot, original
  assignment untouched, notifications/history emitted.

## GGN Leave Tracking calendar embed (v62)

- Kalendar view now includes a second card **Kalendar Cuti PPS** embedding the
  read-only GGN Leave Tracking calendar (`embed=calendar&lang=my`) via iframe.
- Server: `getLeaveCalendarEmbedUrl()` reads private Script Property
  `LEAVE_CALENDAR_EMBED_URL` (never hardcoded in source/docs), ensures active
  workspace identity, requires https, and appends `embed=calendar&lang=my`
  when missing. Property configured in production privately.
- Client (`CalendarView`): fetches URL via `callServer("getLeaveCalendarEmbedUrl")`,
  renders responsive iframe `id="ggn-leave-calendar-frame"` `title="Kalendar Cuti PPS"`
  `loading="lazy"` `referrerPolicy="strict-origin-when-cross-origin"` `allow="fullscreen"`
  inside `.ggn-leave-calendar-embed` (min-height 680px), plus fallback link
  **Buka Kalendar Cuti dalam tab baharu** with the same configured URL.
- Auto-height & fill-card scaling (v64): `message` listener validates
  `event.source === iframe.contentWindow` and
  `event.data.type === 'ggn-leave-calendar-height'`, clamps height 320–1400
  (lowered from 620 so the 5-week calendar's natural ~515px height does not
  leave a grey strip at the bottom). Because the embed's own `.calendar-card`
  is capped at `max-width:1280px` while our card inner width is ~1432px, the
  iframe viewport is fixed at 1280px and CSS-transform scaled by
  `containerWidth / 1280` (with wrapper height = contentHeight × scale), so
  the calendar enlarges to fill the full grey area horizontally and vertically.
  On narrower containers (<1280px) width follows container and scale is 1.
  **Height auto-fit (v65):** because the embed reports
  `documentElement.scrollHeight` (which cannot be less than its own viewport
  height), a height message equal to the current iframe height triggers a
  brief viewport shrink to 120px; the embed's own resize listener re-reports
  the true content height, which is then applied (wrapper height =
  contentHeight × scale). This removes the grey strip under the calendar for
  5-week months and still shrinks when a month has fewer rows; an 800ms
  fallback restores the last height if no resize message arrives.
- Board `?board=1` (v66): same **Kalendar Cuti PPS** card rendered at the bottom
  of the organisation chart page below all department charts, using the same
  config fetch, iframe contract, fallback link, width-fill scaling and auto-fit
  height remeasure. Live check: wrapper width 1733px → iframe 1280px scaled
  1.3539×.
- Static checks: `node scripts/check-leave-calendar-embed.js` (now 17 checks
  covering both `index.html` and `board.html`: config source, iframe
  attributes, fallback, height listener/scaling, no hardcoded URL).
  `scripts/**` added to `.claspignore` so the check is not pushed.
- Access remains layered: parent module requires active workspace session and
  the Leave Tracking embed enforces its own `Users_Roles` VIEW_CALENDAR.
- **Live verification note (2026-12-24):** the card renders and the fallback
  new-tab link loads the Leave Calendar correctly. In the Chrome work profile
  the nested iframe itself returned Google 401 (the iframe request to
  `script.google.com` was treated as cross-site and redirected to
  ServiceLogin, so the Workspace session cookie was not sent inside another
  Apps Script web app's googleusercontent frame). The iframe integration
  remains per guide and works where third-party cookies are allowed; users
  whose browser blocks them can use the fallback link. No anonymous proxy or
  auth bypass was added.
- **Blocked-embed fallback & 401 guidance (v67; revised v72):** both `index.html`
  and `board.html` originally watched the iframe `onLoad` and replaced the embed
  with an amber help card if the `ggn-leave-calendar-height` message did not
  arrive within 12 seconds. In real Apps Script navigation the calendar renders
  inside nested sandbox frames, so the child's `postMessage` targets the
  intermediate frame rather than the Dashboard window; the timer therefore
  fired on every load and hid a working calendar. v72 removes that timeout and
  keeps the iframe mounted. The card keeps the fallback **Buka Kalendar Cuti
  dalam tab baharu** link, a manual **Muat semula kalendar** button (remounts
  the iframe via a nonce), and a collapsible **Bantuan paparan** panel
  explaining the typical causes (cookie pihak ketiga / akaun belum dibenarkan)
  with the **Buka / Salin URL Tetapan** helper for
  `chrome://settings/content/cookies`. This remains graceful degradation only:
  no cookies or browser settings are changed programmatically and no
  proxy/auth bypass is added. Static checks now cover keeping the iframe
  mounted and the manual reload/troubleshooting controls for both pages.

## Overdue badge colours on position cards (v60)

Static `.overdue-badge` CSS replaces dynamic Tailwind rose classes (the CDN
JIT did not generate `bg-rose-600`/`text-rose-700` for the dynamically
rendered cards, leaving non-zero overdue text white without a box and zero
badges transparent-inherited in light mode):

- **Light theme:** `0 tertunggak` = black text (`#111827`), no box; non-zero
  = red text (`#be123c`), no box. (v61 changed zero from white to black.)
- **Dark theme:** `0 tertunggak` = white text, no box; non-zero = red box
  (`#e11d48`) with white text.
- Applied to position cards in both the main app and `board.html`.

## Department header bar (v30)

Every department header in both the board and the main Organisasi tab carries a
compact stacked bar under its summary line: **red** = tertunggak, **blue** =
other active tasks, **green** = siap, proportional to the department total.

## UI niceties (v27–v28)

- Each task row in the position drawer (main app and board) shows a progress
  bar with the percentage beside it.
- The main dashboard top bar has a **Gelap / Cerah** theme toggle; the choice is
  stored in `localStorage` (`ggn-theme`) and applied before first paint. Dark
  styles override the main surfaces, text, borders, inputs and chips.

## Progress checklist

The free-text progress note is replaced by a per-task checklist stored in
`OpTaskChecklists` (sheet is created lazily, no migration required):

- `addChecklistItem`, `setChecklistItem`, `deleteChecklistItem`, `getTaskChecklist`
- Items are returned inside `getOperationalTaskDetail` (`checklist`) including
  `percent` (0–100).
- Both the issuer and the recipient (plus PPS Admin / department lead) can add,
  tick and delete items; every change is audited.
- The board page uses the same drawer, so the checklist works there too.
- **Percentage weights + auto progress (v54):** `OpTaskChecklists` has an
  additive `percent` column (legacy 10-column sheets get the header appended
  lazily; old rows read as 0%). Each item shows an editable `%` input in the
  drawer and the add row has a `%` input (default 10). When any item has a
  weight, ticking/unticking, editing a weight or deleting an item recalculates
  task + assignment progress to `min(100, sum of checked item %)`, moves
  status between PLANNING/ONGOING, appends a progress-history note
  ("Kemajuan dikemas kini automatik daripada senarai semak: X%."), and audits
  `CHECKLIST_PROGRESS`. Completed/cancelled tasks are left untouched. The
  drawer shows `Jumlah %: N%` (green at 100, amber otherwise) and the progress
  slider syncs from the refreshed task. Items with no weights (legacy) keep
  manual progress unchanged.

## Board capability

`board.html` now opens the same full task drawer as the main app: issuer edit,
progress, acknowledge, complete, cancel, reopen, checklist, attachments,
comments and activity history. Only the entry point differs (chart first); the
header keeps the two quick links.

## Issuer editing

The issuer (or PPS Admin) can edit an issued instruction from the task drawer:
**Sunting arahan** opens an inline form for title, description, priority, due
date/time and linked project. For a quick change, the **Tarikh akhir** detail
also has an **Ubah** button (issuer/PPS Admin, active tasks) opening an inline
date + optional time form that calls `updateOperationalTask` with only
`dueDate`/`dueTime`. Due dates are now displayed with the same format as
**Tarikh arahan** (`formatDueDate`: `31 Dis 2026`, time appended when set)
across the task drawer (main + board), tables, cards and lists (CSV export
keeps ISO). `updateOperationalTask` validates the input,
writes a progress-history entry listing what changed, notifies the recipient and
records an audit event. Completed or cancelled tasks must be reopened first.

Writing `10:00` into a Sheets cell stores a time-of-day value; `sheetTimeIso_`
normalises it back to `HH:mm` for display, editing and deadline calculations
(before this, a task with a due time rendered as a 1899 ISO timestamp).

## Position card counts

Cards show three badges: **aktif** (blue), **tertunggak** and **siap** (green).
The tertunggak badge is pale red at zero and switches to a solid red fill with
white text as soon as the count is one or more — verified live on 2026-12-14
with a temporary overdue task, then cleaned up. Counts are matched through the assignment's
`recipientAppointmentId`, which the task view previously omitted — every card
reported 0 until that was fixed on 2026-12-14.

## Side-branch layout hints (2026-12-18)

`OrgNodeLayout` (created lazily) stores `rowOffset`, `colShift` and `sideBranch`
per node; `setOrgNodeLayout(nodeId, ...)` is admin-only. Side-branch nodes are
excluded from the normal centring flow and drawn at `parent.x + colShift` and
`parent.depth + rowOffset` with an elbow connector from the parent bottom to
the node centre. Applied to:

- Siti Hazana Azura (Pentadbiran): side branch of the Dekan, `rowOffset 0.5`
  (mid-way between Dekan and AR), `colShift 420` — T-branch on the Dekan → AR line.
- ~~Roshazilah binti Ruslee: side branch of AR Akademik~~ — changed 2026-12-23:
  Roshazilah and Intan Nadhirah are now **children of Nur Afiqah binti
  Norozi** (Penolong Pegawai Tadbir, Akademik) at bottom-row depth 2,
  side-by-side; the side-branch layout row was cleared and the line from
  Fatin Hannani removed. Wan Nor Akmal remains under Norshuhada.

## Support staff added (2026-12-18)

| Department | Position | Officers |
| --- | --- | --- |
| Pentadbiran | Setiausaha Pejabat (under Dekan) | Siti Hazana Azura binti Kamaruddin |
| Pentadbiran | Pembantu Tadbir (P/O) (under AR Pentadbiran) | Zailawati binti Mohamad |
| Akademik | Pembantu Tadbir (P/O) (under AR Akademik) | Roshazilah binti Ruslee |
| HES | Pembantu Tadbir (P/O) (under Timbalan Dekan HES) | Normala binti Yusoff |
| HES | Penolong Pegawai Tadbir (under AR HES) | Muhammad Hamizan bin Mawaridi |
| HES | Pembantu Tadbir (P/O) (under AR HES) | Nazatul Faraharisa Muhamad Nazer |

Chart is now 20 nodes / 18 positions. Assumptions recorded: Siti Hazana
reports to the Dekan alongside the AR; the three HES support staff were placed
per the hand-drawn chart (Normala under the Deputy Dean, Hamizan and Nazatul
under the AR); Nazatul was created in People as faraharisa@unisza.edu.my and her display name aligned with the Workspace profile.

## Academic support hierarchy (2026-12-14)

Added four administrative positions under the Assistant Registrar (Academic):
`PPT_AKD_1` Norshuhada, `PPT_AKD_2` Nur Afiqah, each supervising one
`PTPO_AKD_*` (Wan Nor Akmal, Intan Nadhirah). Their `People.department` moved to
Akademik. The chart now has 14 nodes and 9 officers in Akademik.
**Updated 2026-12-23:** Intan Nadhirah and Roshazilah binti Ruslee are both
direct children of Nur Afiqah (normal tree children, displayOrder 1 and 2);
Roshazilah's old side-branch layout from Fatin Hannani was cleared.

## Atiq added to Pentadbiran & HES (2026-12-23)

- New position `PEMBANTU_KHIDMAT_AM` — **Pembantu Khidmat Am (Pembantu Operasi)**.
- Atiq Qusyeri bin A Rashid (`atiqqusyeri@unisza.edu.my`, already active in
  People under Pentadbiran) appointed to two new nodes:
  - Pentadbiran: child of Penolong Pendaftar (Pentadbiran) (`AR_ADMINISTRATION`).
  - Hal Ehwal Siswazah: child of Penolong Pendaftar (Hal Ehwal Siswazah)
    (`AR_STUDENT_AFFAIRS`).
- Both nodes use `OrgNodeLayout` `rowOffset: 2, colShift: 0, sideBranch: false`
  so Atiq sits on a **new bottom row** (one row below the existing bottom row)
  while remaining a direct child with a straight connector from the AR node.
- `layoutOrgChart` (main + board) now honours a per-child `rowOffset` for normal
  tree children (default 1) so a child can be placed on a lower row.
- Fixed `buildOrgSnapshot_` to normalise appointment `effectiveFrom`/
  `effectiveTo` with `sheetDateIso_` — newly appointed rows were stored as
  Sheets Dates and broke google.script.run serialisation of
  `getOrganisationBootstrap` (client saw null / `nodeLayout` error).

## Chart node administration

`saveOrgNode` and `deleteOrgNode` (admin only, audited) manage the department
chart itself: change a node's parent, order, active state, add a node, or
remove one. The backend rejects cross-department parents, self-parenting,
cycles, duplicate positions within a department, and moving a node that still
has children to another department.

Verified on 2026-12-13: added a Quality Assurance node under the HES Dean,
confirmed the cycle guard rejected making the AKD Dean a child of its own
Deputy Dean, then deleted the added node (node count returned to 10).

## Position administration

`createPosition`, `updatePosition` and `deletePosition` are admin-only and
audited. Deactivation is refused while active appointments reference the
position; deletion is refused while any chart node or appointment references
it, so history is never orphaned. The Settings panel lists every position with
its code, an active/inactive chip, and Sunting / Nyahaktif / Padam actions.

Verified on 2026-12-13: created `TEST_TEMP`, renamed it, deleted it; the
position count returned to 8.

## Attachments

Files are stored under the shared Drive root folder
`15y5LClTLFR13b9SH58tdO3mp7t7IvT0k`, in a sub-folder per task code
(`T-yyMMdd-nnn`). On upload the issuer, the accountable recipient and
`pps@unisza.edu.my` are added as viewers, so access follows the task rather
than the file owner. Maximum file size is 6 MB (Apps Script payload limit).

**Authorised 2026-12-12.** Verified end to end: a test task created a
sub-folder, an upload returned a Drive file URL, the file was listed by
`getTaskAttachments`, and cancelling the task moved it to the archive.

DriveApp needs the
`drive` scope. Until the deploying account authorises it, the attachment
section shows a friendly message and the rest of the application keeps
working. Authorise once from the Apps Script editor:

1. Open the project (scriptId `1u-MJvVzM9x…`) in the editor.
2. Select `checkAttachmentStorage` and press **Run**.
3. Approve the Drive permission prompt.

Two defects surfaced during this verification and were fixed:

* `getOperationalTasks` / `getOperationalTaskDetail` returned task views that
  Apps Script could not serialise, so the client call never resolved once any
  task existed. Responses now pass through `jsonSafe_()`.
* Sheets stored the written ISO date string as a real date, so `dueDate` came
  back as a timestamp and every task reported `NO_DEADLINE`. `sheetDateIso_()`
  normalises both Date and ISO values back to `YYYY-MM-DD`.

`checkAttachmentStorage()` is an admin-only health check that reports the
folder name, URL and whether sub-folders exist.

### Drive / OneDrive links (v41)

Besides uploading a file, the drawer's **Lampiran** panel accepts an external
link — Google Drive, OneDrive, or any `http(s)` URL. Links live in a lazy
sheet `OpTaskLinks` (`linkId`, `taskId`, `title`, `url`, `addedBy`, `addedAt`)
and are returned with the task detail (`links`). Backend functions:

- `addTaskLink(payload)` — issuer, recipient or PPS Admin only; task must not
  be cancelled; URL must start with `http://` or `https://` and be at most
  2000 characters; title is optional and falls back to the host name.
- `deleteTaskLink(payload)` — the person who added the link, the issuer or a
  PPS Admin.
- `getTaskLinks(taskId)` — participant-scoped list.

Every add/remove writes an audit entry (`LINK_ADDED` / `LINK_REMOVED`).
The panel shows uploaded files and links together under `Lampiran (n)`, with
`+ Pautan` and `+ Fail` buttons, in both the main app and the board.

Verified live on 2026-12-20 (v41): added a Google Drive link from the drawer
(`Lampiran (1)`), confirmed it rendered with a working Padam action and was
removed again (`Lampiran (0)`); a malformed URL is rejected by the backend
validation. The progress/checklist panel was restored after a misplaced UI
patch was caught and fixed in the same session.

## Leave calendar in scheduled mail

Daily task digests and Thursday's 16:30 MYT Dean report include a rolling
two-week view: the current Malaysian day plus the next 13 days (14 days,
crossing month ends). The email shows an Ahad–Sabtu calendar grid in two rows
starting from the current day's weekday, day cards, counts, coloured
categories, and a **Senarai cuti 2 minggu** list for the same window. The HTML
is static; the calendar link opens the interactive view. Only confirmed entries
are exported. Sensitive categories use the Leave Tracking display-mode mask,
and reasons, notes and source references are omitted.

Deployment setup (both projects):

1. Prepare a **private, dedicated** spreadsheet with a `TaskMailCalendar`
   tab. Grant the Leave Tracking scheduled-sync account editor access and the
   Dashboard mail-trigger account viewer access. Do not share it with mail
   recipients.
2. Set `TASK_MAIL_CALENDAR_SPREADSHEET_ID` to that workbook ID in both Apps
   Script projects. The existing Leave Tracking scheduled sync writes cell
   `A1`; Dashboard reads it once per mail run. Keep the existing
   `LEAVE_CALENDAR_EMBED_URL` for the interactive link.
3. Verify a scheduled source sync produces a current rolling-window snapshot
   (`version: 2`, `windowStart`, `windowEnd`), then review the Dean preview's
   `to` and `cc` against the current PPS directory. Verify staff have
   institutional email addresses in `Staff` and calendar access in
   `Users_Roles`. Run single-address test mail before allowing the first
   all-staff Thursday send. Test helpers never CC the directory.

The weekly report is sent once, with active Dean appointments in **To** and
active PPS staff with valid UniSZA addresses in **CC** (deduplicated, excluding
Dean recipients and the sending alias). One message is limited to 50 total
recipients. A snapshot older than two hours, or whose window does not start on
the send date, is ignored. If unavailable, the Dean still receives the task report without CC;
if any To/CC recipient lacks calendar access, all get a calendar link instead
of inline leave records. The audit records the CC count and snapshot availability.

## Optional e-mail mirror

Set the script property `NOTIFY_EMAIL=on` to mirror in-app notifications by
e-mail. Since v42 uses GmailApp with from/replyTo **pps@unisza.edu.my** and the
same button footer/GGN·Pulse logo; requires the Gmail scope. Failures are
written to AuditLog as `EMAIL_FAILED` and never block the task operation.
Leave it unset to stay in-app only.

## Navigation performance: Organisasi & Tugasan → Aktiviti (v69, 2026-12-29)

- **Actual flow traced:** position cards call `onOpen(node)` → `setPosition(node)`
  in `OrgModule` → `PositionDrawer` (tabs Diterima / Dikeluarkan / Selesai,
  `+ Arahan Baharu`). The click itself has no Apps Script call and no Sheets
  read; it renders from the `tasks` already loaded by `OrgModule`. The second
  visit was fast because `App` keeps `OrgModule` mounted behind a `hidden` div
  (`orgMounted`) rather than from a cache.
- **Confirmed bottleneck:** first visit made three sequential RPCs
  (`getOrganisationBootstrap` → `getOperationalTasks` →
  `getProjectOptions`) and re-read `People` 4×, `Departments` 2× per visit;
  every `orgIdentity_` also re-read `People` from Sheets.
- **Server (Code.gs):** new `getOrgModuleBootstrap()` returns org structure +
  task views in one RPC using `buildOrgSnapshotFromTables_()` and
  `assembleOperationalTasks_()`, reading each sheet once (People, Departments,
  Positions, OrgNodes, Appointments, OrgNodeLayout, OpTasks,
  OpTaskAssignments, OpTaskDelegates). `getOperationalTasks` computes each
  `taskView_` once, and `operationalTaskViews_`/`finalizeOperationalTaskViews_`
  share the department decoration + health sort.
- **Client cache (index.html + board.html):** `serverCache` stores successful
  read responses for 30 s (project options 5 min), dedupes in-flight duplicate
  requests, invalidates with a version bump so late responses cannot repopulate
  stale cache, and exposes `peek()` for instant remount hydration. Project
  options load lazily when a task form/drawer opens. `org:refresh` invalidates
  cached reads; `OrgModule.refresh()` invalidates then forced-reloads after a
  successful task/delegate/checklist/instruction change. Overview, Calendar,
  Board and admin bootstrap reads reuse the same cache wrapper. Counts per
  node are memoized to avoid recomputing `nodes × tasks` on every drawer state
  change.
- **PositionDrawer states:** opens immediately; when activity data is not yet
  loaded shows skeleton + `role="status"` `aria-live="polite"` `aria-busy="true"`
  with **“Memuatkan aktiviti…”**; failure shows `role="alert"` **“Gagal
  memuatkan aktiviti.”** + **Cuba lagi** (retries forced load); empty tab stays
  **“Tiada rekod.”**; Drawer `Tutup` always remains available. Pending task
  detail loads use a sequence token so switching tasks quickly or closing a
  panel ignores late responses.
- **Local verification (no clasp push/deploy):**
  - Harness (stub 120 ms per RPC): first org load **686 ms → 180 ms**,
    3 sequential RPCs → 1 RPC; revisit **31 ms → 34 ms** (both instant, new
    run made **0** extra org RPCs + cached Ringkasan summary).
  - Actual deployed baseline @133 click → PositionDrawer 33 ms; local harness
    after changes click → panel 38 ms, list usable same frame.
  - `node scripts/check-navigation-performance.js` → **47/47 pass** (includes
    unit tests of the actual `serverCache` dedupe/cache/error/invalidate code).
  - Harness UI checks: loading state, error + `Cuba lagi` (server called),
    close during loading, stale detail after close ignored, quick task switch
    showed second task only, empty position shows `Tiada rekod.`, full
    `getOrgModuleBootstrap` failure shows `Cuba lagi` and recovers, task form
    submit calls `createOperationalTask` then forced `getOrgModuleBootstrap`.
  - **Deployed & live checked 2026-12-29 (@134):** commit `720c963` pushed to
    `main`; `clasp push --force`; production deployment **@134**.
    - `?view=org` loaded successfully (no `Cuba lagi` error); page ready in
      ~14.6 s cold visit in the admin profile (Apps Script/Sheets cold start;
      baseline @133 had still not completed after 12 s). Click → PositionDrawer
      **31 ms** (another live run 14 ms), tabs Diterima/Dikeluarkan/Selesai
      rendered; list populated for a position with a task.
    - Revisit via Ringkasan → Organisasi & Tugasan: **48 ms**, no
      `Memuatkan struktur organisasi...` and no extra org loading phase.
    - Board `?board=1` loaded in the work profile: chart + **Kalendar Cuti
      PPS** card ready; single `getOrgModuleBootstrap` call path (no sequential
      bootstrap/tasks/projects calls).
    - Live timings remain variable due to Apps Script cold start / Sheets
      latency; repeated fresh reload measured 14.6–18.3 s wall time in the
      browser while the in-session revisit stays instant via `orgMounted` +
      `serverCache`. Mutation freshness was verified in the local harness
      (`createOperationalTask` → forced `getOrgModuleBootstrap`); no production
      task data was modified during live testing.

## Deployment

```bash
clasp push
clasp deploy -i <production deployment id> -d "Organisation & Tasks"
```

Production deployment is intentionally withheld pending approval. Running the
migration on the production spreadsheet is a separate, reversible step from
deploying the code.
