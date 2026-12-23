# GGN Mobile Task Board — Netlify deployment package

This archive contains the Netlify frontend and its server-side Google sign-in/API function only. No Google Sheet records, Apps Script source or credentials are included.

1. Sign in to the intended Netlify team first, then open https://app.netlify.com/drop .
2. Extract the GitHub ZIP. Drag the **whole extracted project folder** (containing netlify.toml, package.json and netlify/) into the logged-in Netlify Drop zone. Do NOT drag only netlify/public: that folder omits the authentication Function. Never upload anonymously as unbuilt raw source.
3. Verify the build is successful and the site's Functions screen lists task-board. Netlify Drop behavior can vary; if it does not build/deploy the Function, connect this same branch with Netlify's Import from Git workflow, or install dependencies and deploy with Netlify CLI from the extracted project folder:
   - npm install
   - npx netlify-cli deploy --build
4. Configure the site's runtime environment values and Google OAuth authorized origin. See netlify/README.md for the staging plan. The advanced task drawer requires the updated Apps Script backend from feature/netlify-task-actions-v53 (NetlifyApi.gs plus the local identity hook described in docs/netlify-task-actions-v2.md). Deploy that backend first using your existing GAS API deployment; retain its NETLIFY_BRIDGE_SECRET and current deployment URL. No live Apps Script or Google Sheet changes are included here.
5. Test authentication and task read/write in staging before any production deployment.

The app deliberately fails closed if the backend and authentication configuration are missing. A successful static upload does not prove it can access the task database.

## Advanced actions

The v2 adapter enforces recipient/admin delegation according to Apps Script v53: Dean, Deputy Dean, Coordinator, Assistant Registrar and Assistant Administrative Officer may select any eligible active PPS officer across portfolios and ranks; other positions remain subordinate-only, issuer/admin edits and cancellation, admin reopening, participant-only file access and additions, and a 2 MiB upload limit via Netlify. Existing Drive links retain their own sharing permissions; files uploaded before delegation may require access updates. No automatic test writes are performed against production data.
