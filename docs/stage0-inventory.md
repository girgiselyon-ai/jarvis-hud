# Stage 0 inventory — hardcoded provider lists and MOCK paths

Snapshot of everything the unified-provider refactor (stages 1-8) must absorb or remove. Code pointers as of the stage-0 commit.

## Hardcoded provider lists

| Where | What | Notes |
| --- | --- | --- |
| `api/network.ts` `PROVIDERS` | 6 brain companies (gemini, anthropic, openai, openrouter, groq, manus) with docs/keyLink/keyHow | KEYS & LIMITS + ladder source |
| `api/network.ts` `KEY_ROWS` | cloudflare, huggingface (images), tavily (search) | share the credential store, never in the brain ladder |
| `api/network.ts` `SENS` | 4 sensitivity levels | gateway ceiling |
| `api/network.ts` `GLOBAL_DEFAULT` / `PROVIDER_DEFAULT` | kill switch, ASK ABOVE, per-provider policy defaults | monthly = hard stop, daily = alert-only |
| `api/_lib/brain.ts` `BRAINS` | same 6 brains | planning + ladder validation |
| `api/_lib/brain.ts` `geminiModels()` / `geminiSearchModels()` | ordered Gemini model lists | env-overridable (GEMINI_MODELS, GEMINI_SEARCH_MODELS) |
| `api/_lib/brain.ts` `providerModels()` | per-provider default model lists | one switch |
| `api/_lib/media-service.ts` `MEDIA_PROVIDERS` / `DEFAULT_CHAIN` / `CHAIN_PAID` / `NAME` | 5 image providers, default order, paid prices | chain + approval cards |
| `api/_lib/web.ts` `SEARCH_PROVIDERS` | gemini, tavily + daily count caps (30/60) | search ladder validation |
| `src/components/ImageChainPanel.tsx` `DEFAULT_ORDER` | client-side fallback order | display only until first save |

Already dynamic: custom providers (`net_registry` collection, CUSTOM PROVIDERS tab), the brain ladder, search ladder and image chain (all stored in `net_policy`).

## MOCK paths (to be removed in stage 8)

| Where | Behavior today |
| --- | --- |
| `api/_lib/gateway.ts` | per-provider `mode: 'mock'`: simulated reply, labeled MOCK, $0, no key |
| `api/_lib/media-service.ts` / `media-jobs.ts` | `mock-image` capability: local test pattern, labeled MOCK |
| `api/_lib/web.ts` | search/fetch MOCK results when no key is set (labeled, nothing searched) |
| `api/_lib/drive.ts`, `gworkspace.ts`, `mcp.ts`, `gitpr.ts` | not-connected MOCK states for Drive/Google/MCP/GitHub |
| `src/components/UsagePanel.tsx` | `SAMPLE` rows, labeled MOCK (stage 7 replaces with real usage API) |
| assorted panels | MOCK placeholders for empty installs |

Honesty note: these paths are what an empty install shows instead of breaking. Stage 8 removes them only after stages 1-7 prove the live paths; the replacement is an explicit "not connected" state, per the product decision (production product, no mock).

## Stage 0 findings

- `manus` has no default chat models by design: `planFor` always falls back ("agent service, not a chat model"). In the unified model, Manus is a brain row whose brain capability is effectively not wired today.
- The brain ladder in the overview is EMPTY until the user saves an order for the first time; fallback then uses the saved order. Stage 3 must preserve this (no silent default ladder).

## Test coverage pinned at stage 0

Existing suites already pin: gateway mock/real/budget/approval flows (`gateway.test.ts`), ladder normalization + registry planning (`ladder.test.ts`), the full image chain incl. limits and approval cards (`media-service.test.ts`), key rows + search keys (`keys-limits.test.ts`), smoke cooldown (`smoke` via network tests where present).

Added in `tests/stage0-inventory.test.ts`:
- search ladder filters unknown ids and keeps the user's order (`searchLadder`)
- Gemini model lists: defaults non-empty and env override works
- per-provider default models exist for every brain in `BRAINS`
- overview carries registry (custom) providers with `registry: true` and the local flag
- **Stage 1 finding:** `overview().providers` serves 9 companies; keyless pollinations exists only in the media layer. The unified Provider Record covers all 10, so it is a superset of the old overview list.
- **Stage 2 update:** `MEDIA_PROVIDER_IDS` in media-service.ts is no longer a hardcoded list; it is derived from the capability matrix via `providersWith('images')`. `DEFAULT_CHAIN` (default order), `MEDIA_PROVIDERS` (metadata), and the UI `DEFAULT_ORDER` fallback in ImageChainPanel.tsx remain, pinned by tests to the derived set; final removal lands in stage 8.
- **Stage 3 update:** the 'ladder empty until first saved order' finding is now deliberate behavior only for builtin brains: custom providers auto-join ORDER at the end (display and effective chat ladder) until the user moves and saves them. Search ladder and the selectable brain set derive from the capability matrix; the main brain must be an enabled provider (disabled selection falls to the first enabled in ORDER, audited).
- **Stage 3.5 update:** AUTO mode now routes by classified task type (quick/analysis/code/writing) via the declared TASK_STRENGTHS table in provider-records.ts: the first enabled real-mode provider in ORDER that is strong at the type becomes the request's brain, audited as task_route and shown on the ROUTE line. Explicit brain selection and STANDARD/DEEP are respected unchanged; mock providers are never strength-picked.
- **Stage 4 update:** the voice/browser/maps/video declaration is now honest and surfaced: Gemini and Groq voice are live (wired in tts.ts/stt.ts), video stays planned for Gemini/OpenAI, browser/maps stay not-wired where the company offers them. Every provider card in KEYS & LIMITS shows its declared capabilities (CAN DO / PLANNED / NOT WIRED HERE YET) from the records layer.
- **Stage 5 update:** monthly usage alerts live in usage-alerts.ts: crossing 25/50/75/90/99% of a provider's monthly limit flashes the HUD red for 6 seconds, writes a NOTIFY notice and a WAITING FOR YOU item, and waits for an explicit acknowledge (usage_alerts collection, audited as usage_threshold + usage_alert_acked). Alerts never block; the monthly limit is the hard stop.
- **Stage 6 update:** HEALTH now covers every provider. The smoke test adds one free auth probe per saved key in net_credentials (verifyKey exported from network.ts; account endpoints only, never a paid generation). Local custom providers are skipped as browser-only, providers without a free probe are skipped (not red), mock/disabled rows are tagged on the label. HealthPanel gained a PROVIDERS (24H) section from the network overview: state, 24-hour successes/failures and last error per provider.
- **Stage 7 update:** real usage metering lives in api/_lib/usage.ts: usage_events rows are written only from numbers the provider's own response carried (parseReportedUsage: OpenAI-compat prompt/completion tokens, Anthropic input/output tokens, cost only when reported, e.g. OpenRouter usage.cost). The gateway records a CHAT row per real dispatch (account = the key label with last4); mock dispatches and silent providers leave no row. The USAGE screen reads them via the usage_get action (companion route) with today/7d/30d/custom periods; the mock sample stays toggleable until stage 8.
- **Stage 8 update (slice A):** per-provider mock mode is removed end to end: the gateway dispatches real calls only (a keyless provider is denied 'no credential', never simulated), the chat mock-reply branch is gone, set_brain no longer auto-mocks a keyless brain, set_provider/set_credential ignore and drop the mode field, legacy stored mode: 'mock' rows are treated as real. Web search with no key returns an honest error instead of a fake result. USAGE lost its mock sample and toggle. NetworkPanel lost the MOCK badge and checkbox; CosmosChart and ActivityPanel no longer render mock provider states; dispatch_ok/mock success audits classify as quiet. Still mock-labelled by design and pending their own slice: media mock-image capability, MCP/Drive/GitHub not-connected labels, the story mock scenarios on the Cosmo, and the Access Center design mock.
