# GGN·Pulse task actions v2 — backend deployment

This branch is based on current main (delegation v52). It stages the signed Netlify API adapter; the one-line identity hook must be applied locally (see below). No spreadsheet records or credentials are included in this commit.

1. Review NetlifyApi.gs against your active Apps Script project. In Code.gs, immediately inside function getSessionIdentity_(), add the identity hook below if not already present. Keep the existing project Script Properties, including NETLIFY_BRIDGE_SECRET, SPREADSHEET_ID and existing deployment account/access settings. Do not deploy an older feature branch over the current project.
Identity hook (insert exactly once, before signedInEmail_()):

```js
if (typeof NETLIFY_REQUEST_IDENTITY_ !== 'undefined' && NETLIFY_REQUEST_IDENTITY_) return Object.assign({}, NETLIFY_REQUEST_IDENTITY_);
```

2. In a writable local checkout of this branch, use the existing .clasp.json project ID, run clasp push, then create a new version and update the EXISTING API deployment (not a new URL) using clasp deploy -i <existing API deployment ID> -d "GGN Pulse task actions v2". If the tactical dashboard uses a separate deployment, do not change that deployment unnecessarily.
3. Deploy the current Netlify staging ZIP to the existing ggn-task site; keep its environment variables intact. Verify read access and test on a dedicated test task. No live task writes were used for verification.

The Netlify upload limit is 2 MiB. Use the full dashboard for larger files. Existing Drive file access is not altered automatically on delegation; confirm sharing for the new recipient if needed.
