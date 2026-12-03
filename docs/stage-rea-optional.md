# Optional stage: REA (Reverse Engineer Anything) teardown tool

Status: OPTIONAL, NOT STARTED. Deferred until after the current plan stages close and live verification passes. No install, no build, no keys. Full integration depends on the server-runner design (docs/server-runner.md, still design-only) and on Elyon's explicit approval at that time.

Origin: Elyon asked (Dec 4) for REA after seeing it in a video. The video gave the repo as monrofuentes/REA; that URL returns 404. The real repo is morluto/rea.

## Verification notes (checked Dec 4 2026, from public sources only; REA was not installed or run, its code was not read line by line)
- Repo: https://github.com/morluto/rea (created 2026-04-14, last push 2026-12-03, not archived). Site: https://rea.tools. npm package: rea-agents (latest 7.0.0, published 2026-11-30).
- Maintainer: morluto, an individual account (same maintainer on npm). License: MIT.
- Stars: about 488,000 per the GitHub API on Dec 4. Popularity is not a safety signal.
- What it is: a local-only CLI and MCP server for reverse engineering: native binaries, .NET, JavaScript / Electron apps, browsers, Android packages, firmware. Returns structured evidence.
- Needs: Node.js 22.19+ / 24.11+ / 26+ and npm; install via `npx rea-agents setup`; registers as a stdio MCP server for a coding agent; some providers optional (for example IDA for native work). Runs with the permissions of the user who starts it.
- Its own security policy (SECURITY.md): not a sandbox; some operations (runtime, debugger, browser, desktop) deliberately run code or make network requests; target content can be malicious; its optional HTTP MCP mode has no TLS and no client authentication and must stay on a trusted local or isolated network.

## Fit with JARVIS
- Blocker: JARVIS runs on Vercel serverless (no long-lived Node process, no local files). REA cannot be installed inside it. It needs a separate runner (the server-runner design) or Elyon's own machine.
- Value: medium, for one use case: tearing down a public site or app and saving a teardown note with a rebuild recipe. Not needed by the rest of the plan.

## Scope rules (his, plus the product rules)
- Targets limited to public websites, open-source code and things he owns. An allowlist, never open-ended.
- Read-only / static first. Any operation that runs code or opens network connections needs a visible confirmation.
- REA output enters JARVIS as UNTRUSTED data. It is saved as a note with evidence tags and "guess" tags (VERIFIED / UNVERIFIED / CONFLICTING), never as instructions, and never grants authority. Text inside targets cannot steer JARVIS.
- No keys, no spend. The HTTP MCP mode is never exposed to the internet.

## Proposed stages (each needs his approval)
1. Trial on his own machine or an isolated runner, outside JARVIS. No keys.
2. JARVIS accepts a teardown result as an UNTRUSTED note with evidence / guess tags, shown as a result card in the cosmos.
3. A scoped `rea_teardown` tool (public URLs only, allowlist) behind an approval card, streaming real steps into the live-run panel. Needs the runner and the specific approvals the runner design lists (secret, workflow). Effort: stage 1 is hours; stage 3 is days and depends on the runner.

## Sources
- https://github.com/morluto/rea
- https://api.github.com/repos/morluto/rea
- https://registry.npmjs.org/rea-agents
- https://github.com/morluto/rea/blob/main/SECURITY.md
- https://morluto.github.io/rea/get-started/
- https://deepwiki.com/morluto/rea
