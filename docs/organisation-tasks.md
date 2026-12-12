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
| Attachments / Drive uploads | **Not yet** |
| Full admin CRUD screens for positions/appointments (UI) | **Not yet** — seeding + People management only |
| Email notifications | **Not yet** (in-app only) |
| CSV / print export of the archive | **Not yet** (browser print works) |

## New sheets (all additive)

| Sheet | Purpose |
| --- | --- |
| `Departments` | departmentId, code, nameMY, nameEN, order, active |
| `Positions` | positionId, code, titleMY, titleEN |
| `OrgNodes` | department-scoped node: nodeId, departmentId, positionId, parentNodeId, order |
| `Appointments` | appointmentId, userId (e-mail), positionId, departmentId, type, effective dates |
| `OpTasks` | task record incl. issuer snapshots, owner department, status, progress, recordState |
| `OpTaskAssignments` | accountable recipient per task with its own status/progress |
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

## Deployment (not performed)

```bash
clasp push
clasp deploy -i <production deployment id> -d "Organisation & Tasks"
```

Production deployment is intentionally withheld pending approval. Running the
migration on the production spreadsheet is a separate, reversible step from
deploying the code.
