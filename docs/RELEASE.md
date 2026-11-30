# Release batching
Vercel Hobby caps deployments per day. Commits land on `main` freely; production deploys from the `release` branch only.
Once a day (or on request) `release` is fast-forwarded to `main`:

    git push origin origin/main:refs/heads/release

A workflow for this needs a token with the `workflow` scope, so it is done by the assistant for now.
