# GGN · Mobile task board (Netlify)

This is a **separate mobile-first frontend**, not a replacement for the tactical/admin Apps Script app. Existing Sheets, deployment, links, task IDs, versions and audit logic are retained. The branch must be reviewed and deployed separately before any production use.

## Scope

- Personal/all/today/overdue tasks, completed archive, search and department filters.
- Department organisation hierarchy and per-officer active tasks.
- Existing notifications (and mark-read), task detail, progress (0–99%), acknowledgement, completion, checklist add/toggle, comments, history and existing task links.
- Read-only details for viewers; editing affordances are calculated by the server. Progress and completion require the assignee or PPS Admin, and versions prevent stale writes.
- Task creation, reassignment, cancellation, reopening, role management, file upload/delete and tactical/project administration remain in the original application.

## Architecture

Browser (static HTML/CSS/JS) -> same-origin Netlify Function -> signed server-to-server Apps Script POST -> existing restricted Google Sheet.

The browser uses Google Identity Services, not an email claimed by the user. The Function validates each Google ID token with the Google Auth Library (audience, expiration, issuer and signature), requiring the verified UniSZA Workspace hosted domain. It sends only a signed, short-lived action envelope to Apps Script. Apps Script validates the HMAC, time and a best-effort replay nonce cache, then checks the account's current active People record and role. The bridge accepts an explicit allowlist (not arbitrary function names). The existing backend still applies write validation, task versions, locks and audit records. Role is taken from People, never from the browser.

No task records, Google tokens or shared secret are committed or saved to localStorage. The theme preference is the only localStorage value. Responses use no-store. Do not enable public Sheet sharing, client-side secrets, JSONP or anonymous reads. The bridge defaults to rejecting all requests until its secret is configured.

## Staging setup (before production)

1. Review this branch; use a staging copy of the spreadsheet and a separate staging Apps Script project where possible. Set SPREADSHEET_ID to the staging sheet and configure an active UniSZA test user in People. Existing production links and data should remain unchanged during tests.
2. In a Google Cloud project under UniSZA, set up Google Identity Services. Create an OAuth client of type Web application; add the exact HTTPS Netlify site origin as an Authorized JavaScript origin. Prefer an internal OAuth consent configuration if allowed by institutional policy. No OAuth client secret is needed for this ID-token flow.
3. Generate a high-entropy shared secret (for example, openssl rand -hex 32) in an approved credential manager. Set Apps Script Script Property NETLIFY_BRIDGE_SECRET to that value. Do not paste it into source code or a GitHub issue.
4. For the **staging project**, deploy the script as a web app executing as the deploying account. Netlify's server must be able to POST without a Google browser session; if UniSZA policy permits, choose access "Anyone" including anonymous for a **new, separate** web-app deployment. The API remains HMAC-protected and the regular doGet continues to check Google sign-in. If institutional policy does not permit this deployment setting, stop and arrange an approved alternative. Do not widen the existing live deployment.
5. In Netlify, import this Git repository and explicitly select the feature/netlify-mobile-task-board branch. The root netlify.toml sets the static publish directory and Functions directory. Do not publish main as part of this setup. The Google auth library is the sole runtime npm dependency.
6. Set the following environment variables in the Netlify site's settings (Functions runtime scope; keep the secret private):
   - GOOGLE_WEB_CLIENT_ID: OAuth web client ID.
   - GAS_API_URL: the new Apps Script web app's exact /exec URL, not the Script ID or the /dev URL.
   - GGN_BRIDGE_SECRET: the shared value from step 3.
   - GGN_ADMIN_URL: original full administrative web app URL (optional; defaults to the existing board short link).
7. Deploy the staging site. Verify the exact staging origin is authorized in Google Cloud. Sign in from the actual site using a test account; the static login shell alone is not proof of integration.
8. Pass the acceptance checks below. Only after approved staging results should the production Script Property / separate API deployment be configured, Netlify be pointed to it, and the branch be merged per the existing GitOps workflow. Existing Apps Script versioned deployment stays untouched unless explicitly updated.

If the API returns 502, check the Apps Script deployment URL/access, NETLIFY_BRIDGE_SECRET, and Netlify Function environment variables. If the API returns 403, check the user's active People record and UniSZA Google Workspace account. Do not work around it by making the Sheet public.

## Acceptance checklist

- At 320px, 390px, 768px and desktop, no horizontal page overflow; buttons and deep organisation nodes remain reachable; detail sheet scrolls; theme works.
- Google sign-in rejects personal Gmail, wrong hosted domain, inactive and missing People records. An unauthenticated API call returns 401; a forged or unsigned Apps Script POST is rejected.
- Test an assignee, staff member, VIEWER and PPS_ADMIN. The assignee can save 0–99% progress and complete; unrelated staff cannot update the progress; VIEWER cannot mutate tasks; checklist add/toggle and permitted comments work.
- Test notification read state and filtering, archive, due-date sorting and the Malaysia date boundary.
- Verify changes appear in the same staging Sheet and original Apps Script board, with actual actor's email/role in AuditLog and task version increments. Verify stale writes fail and do not overwrite another update.
- Test a dropped network request, refresh and retry without duplicate comments/checklists. Do not blindly retry an uncertain write; refresh first.
- Inspect the browser developer tools: no bridge secret or private data in static assets and no logged Google token. Verify API data is not cached publicly. Test token expiry and logout.
- Compare cold and warm load timing on real iPhone/Android mobile connections. Netlify makes one primary data round trip and avoids in-browser JSX/Tailwind compilation, but Apps Script latency and quota still apply.

## Developer checks

From the repository root: npm install; npm test. Deploy a branch preview/staging site only after configuring the environment. The mock tests exercise the signed Apps Script dispatch and role gates, not actual Google login, spreadsheet IO, Netlify deployment or a browser rendering. Do not mistake passing mocks for production readiness.
