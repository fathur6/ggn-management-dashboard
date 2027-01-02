This project utilizes Google Apps Script for backend data handling and Google Sheets as the database, served via a React-based frontend styled with Tailwind CSS.

## 🚀 Technology Stack
* **Frontend:** React (CDN), Tailwind CSS, Lucide Icons
* **Backend/API:** Google Apps Script (GAS)
* **Database:** Google Sheets (CSV Export & Apps Script POST)
* **Reporting:** html2canvas, jsPDF
* **Deployment:** Clasp CLI (CI/CD Pipeline)

## 🛠️ Local Development & GitOps Workflow

This project adopts a strictly **GitOps** methodology. The code in this repository acts as the Single Source of Truth. Direct editing in the Google Apps Script cloud editor is highly discouraged.

### Prerequisites
1.  [Node.js](https://nodejs.org/) installed.
2.  [Clasp](https://github.com/google/clasp) (Command Line Apps Script Projects) installed globally:
    ```bash
    npm install -g @google/clasp
    ```
3.  Authenticate Clasp with your Google account:
    ```bash
    clasp login
    ```

### Deployment Commands
To push local changes to Google Apps Script and deploy them instantly, use the following combined command:

```bash
clasp push && clasp deploy
```

## 🔐 Configuration (Script Properties)

The dashboard database id is **not** stored in this repository. Configure it once in the Apps Script project:

1. Open the Apps Script project bound to `.clasp.json`.
2. Go to **Project Settings → Script properties**.
3. Add property `SPREADSHEET_ID` with the id of the GGN database spreadsheet (the string between `/d/` and `/edit` in the sheet URL).
4. Also add `ADMIN_EMAILS` (comma-separated) for the first workspace initialization.
5. For the read-only **Beban Penyeliaan** module, add a separate property `SUPERVISION_SPREADSHEET_ID` with the id of the dedicated supervision source spreadsheet. Leave `SPREADSHEET_ID` unchanged for the other modules.

`Code.gs` resolves the id via `getExecutionSpreadsheetId_()`. A legacy fallback constant remains temporarily and should be deleted once `SPREADSHEET_ID` is verified in production.

### Sign-in and sheet access

`appsscript.json` deploys the web app with `executeAs: USER_DEPLOYING` and `access: ANYONE`, matching the `ggn-programme-monitoring` project:

- The signed-in Google account is the identity (`Session.getActiveUser().getEmail()`). There is no password, directory dropdown or OAuth client secret.
- `resolveAccess_()` blocks sessions without a Google identity and any account outside **@unisza.edu.my**, rendering `AccessDenied.html` with a "Pilih akaun Google UniSZA" button.
- Because the script runs as the deploying account, **users no longer need Editor access to the spreadsheet** — only the deploying account does.
- Access by role is still enforced against the `People` sheet (active flag, role, department), and every write stays in `AuditLog` with the real user's e-mail.

## 🏛️ Organisasi & Tugasan

The dashboard now includes an operational coordination module: an interactive
organisation chart, task delegation between positions, department task
registers, a personal task workspace, an archive and in-app notifications.

* Sidebar: **Ringkasan → Projek & Skop → Organisasi & Tugasan → Timeline →
  Pencapaian → Kalendar → Tetapan**
* Schema is additive (nine new sheets). Existing tactical sheets are untouched.
* Migration is idempotent and admin-only: **Tetapan → Sediakan / kemas kini modul**.
* Task statuses: `PLANNING`, `ONGOING`, `COMPLETED` — separate from the tactical
  project status taxonomy.

Full design, permission matrix, lifecycle, migration and rollback notes:
[docs/organisation-tasks.md](docs/organisation-tasks.md).

## 📊 Beban Penyeliaan (Read-only)

Sidebar: **Beban Penyeliaan**. A read-only module backed by the dedicated
Google Sheet configured with Script Property `SUPERVISION_SPREADSHEET_ID`
(separate from `SPREADSHEET_ID`). It reads pre-aggregated supervision counts
from `Bil Penyeliaan Aktif New`, optional roster coverage from
`BIl Staf Akademik Aktif`, uses `Bil Penyeliaan Aktif` for reconciliation only,
and excludes the two co-supervisor reference tabs from aggregation.

* **Beban Penyeliaan Mengikut Fakulti** — sortable heatmap rows with printed
  counts, relative low-to-high scale, and roster average/zero-assignment
  metrics when roster coverage is available.
* **Beban Penyeliaan Mengikut Bidang NEC** — faculty × full NEC label heatmap
  with row/column totals and hover/keyboard-focus details.
* Filters: `Semua` / `Penyelia Utama` / `Penyelia Bersama`, separate
  `Status Staf`, `Fakulti` and `Bidang NEC`. Unit: `tugasan penyeliaan`.
* Server enforces existing dashboard access rules per request, reads source
  rows in batches and returns aggregate counts only (no names, identity numbers
  or raw rows).
* Missing/empty source shows **Data penyeliaan belum disediakan**. Missing
  roster is labelled **Liputan roster tidak tersedia** (not zero).

Import/configuration steps, counting rules, flag policies and verification
results: [docs/beban-penyeliaan.md](docs/beban-penyeliaan.md).

## 🌐 Dashboard Features
* **Role-Based Access Control (RBAC):** Separate views for General Staff (Read-only) and PPS Admins (Full Access).
* **Tactical Timeline (Quarterly):** Visual tracking of targets vs. completed projects across Q1 to Q4.
* **Eisenhower Matrix:** Drag-and-drop capability to prioritize projects based on urgency and importance.
* **Sector Breakdown:** Department-specific project tracking (Administration, Academic, Graduate Affairs).
* **Automated PDF Reporting:** One-click PDF generation of the current dashboard state.

## 📝 Language Policy
* **UI/UX (Frontend):** Bahasa Melayu Malaysia.
* **Documentation & Version Control:** English.
