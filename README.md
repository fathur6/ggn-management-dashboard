# GGN Mobile Task Board — Netlify deployment package

This archive contains the Netlify frontend and its server-side Google sign-in/API function only. No Google Sheet records, Apps Script source or credentials are included.

1. Sign in to the intended Netlify team first, then open https://app.netlify.com/drop .
2. Extract the GitHub ZIP. Drag the **whole extracted project folder** (containing netlify.toml, package.json and netlify/) into the logged-in Netlify Drop zone. Do NOT drag only netlify/public: that folder omits the authentication Function. Never upload anonymously as unbuilt raw source.
3. Verify the build is successful and the site's Functions screen lists task-board. Netlify Drop behavior can vary; if it does not build/deploy the Function, connect this same branch with Netlify's Import from Git workflow, or install dependencies and deploy with Netlify CLI from the extracted project folder:
   - npm install
   - npx netlify-cli deploy --build
4. Configure the site's runtime environment values and Google OAuth authorized origin. See netlify/README.md for the staging plan. The advanced task drawer requires current Apps Script main (v53) plus the existing NetlifyApi.gs adapter from feature/netlify-task-actions-v2. Copy ONLY NetlifyApi.gs into the current v53 checkout and apply the existing identity hook documented in docs/netlify-task-actions-v2.md on that feature branch. Do not deploy the older v52 Code.gs from that branch. Update your existing GAS API deployment first; retain its script properties and current deployment URL. No live Apps Script or Google Sheet changes are included here.
5. Test authentication and task read/write in staging before any production deployment.

The app deliberately fails closed if the backend and authentication configuration are missing. A successful static upload does not prove it can access the task database.

## Advanced actions

The v2 adapter enforces recipient/admin delegation according to Apps Script v53: Dean, Deputy Dean, Coordinator, Assistant Registrar and Assistant Administrative Officer may select eligible active PPS officers across portfolios and ranks; other positions remain subordinate-only, issuer/admin edits and cancellation, admin reopening, participant-only file access and additions, and a 2 MiB upload limit via Netlify. Existing Drive links retain their own sharing permissions; files uploaded before delegation may require access updates. No automatic test writes are performed against production data.

## Release v53.1 verification

After publishing to the existing ggn-task project, reload the root URL and confirm the footer reads v53.1. The task drawer now loads versioned JavaScript and CSS. If the new drawer displays a backend-update notice, update the existing Apps Script API deployment using the v53 integration instructions above; do not enable delegation without server permission. A browser refresh alone cannot upgrade an old production deployment.

## Release v55.1 — weighted checklist

This UI displays checklist percentages and their total. Existing checklist items can still be checked with the v2 bridge. Percentage creation, editing and deletion require the weighted-checklist-capable v3 bridge and current Apps Script v54 or later; these controls fail closed on older bridges. The authoritative progress calculation remains in Apps Script; check/uncheck refreshes both task detail and the dashboard. Verify the footer reads v55.1.
