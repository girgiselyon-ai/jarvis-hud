# Release and deploys

## What actually deploys

Vercel's production branch for this project is **`main`**. A push to `main` builds and
publishes production (https://jarvis-hud-sigma-hazel.vercel.app/) within about a minute.

Every other branch push, including `release`, only builds a **preview** deployment
(`jarvis-hud-git-<branch>-...vercel.app`). A preview does not go live, but it still counts
against the Vercel Hobby deployment quota.

`release` is therefore not a deploy switch. It is kept only as a pointer to the last commit
that was promoted by hand.

## Quota

Vercel Hobby allows 100 deployments per day, counted across every branch. Past that, Vercel
refuses new deployments for the rest of the day:

    Resource is limited - try again in 1 day (more than 100, code: "api-deployments-free-per-day")

The counter resets at 00:00 UTC (02:00 local time, UTC+2).

## How we work

- Day-to-day work lands on the **`work`** branch. `vercel.json` sets
  `git.deploymentEnabled.work = false`, so pushes to `work` do not create deployments and
  do not spend quota.
- Push to GitHub only when a piece is finished or a live check needs it. Do not push every
  commit.
- Push `main` only when the change should actually go live, then verify the live site
  (bundle hash, the screen you changed, the API routes).
- One deploy a day is the target, not the ceiling. If a deploy is refused with the quota
  message above, stop and wait for the reset rather than retrying.
