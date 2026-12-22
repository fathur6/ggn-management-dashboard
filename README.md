# GGN Mobile Task Board — Netlify deployment package

This archive contains the Netlify frontend and its server-side Google sign-in/API function only. No Google Sheet records, Apps Script source or credentials are included.

1. Sign in to the intended Netlify team first, then open https://app.netlify.com/drop .
2. Extract the GitHub ZIP. Drag the **whole extracted project folder** (containing netlify.toml, package.json and netlify/) into the logged-in Netlify Drop zone. Do NOT drag only netlify/public: that folder omits the authentication Function. Never upload anonymously as unbuilt raw source.
3. Verify the build is successful and the site's Functions screen lists task-board. Netlify Drop behavior can vary; if it does not build/deploy the Function, connect this same branch with Netlify's Import from Git workflow, or install dependencies and deploy with Netlify CLI from the extracted project folder:
   - npm install
   - npx netlify-cli deploy --build
4. Configure the site's runtime environment values and Google OAuth authorized origin. See netlify/README.md for the staging plan. The existing Apps Script backend requires the separately staged NetlifyApi.gs adapter from feature/netlify-mobile-task-board. No live Apps Script or Google Sheet changes are included here.
5. Test authentication and task read/write in staging before any production deployment.

The app deliberately fails closed if the backend and authentication configuration are missing. A successful static upload does not prove it can access the task database.
