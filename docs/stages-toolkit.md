# Approved stages from the LLM toolkit review (2026-12-04)

Status of ALL five: APPROVED by Elyon on 2026-12-04 (00:26), NOT STARTED. Build begins only after the current plan stages
close and the live Google verification is done. Source of the ideas: https://github.com/KalyanKS-NLP/llm-engineer-toolkit
(we port the ideas in TypeScript; we do not add the Python libraries). Standing rules apply to every stage: approval cards
for real actions, the honesty gate (nothing claimed that code did not confirm), free-first, DLP/audit, tests green twice.

Order, in the plan sequence (see also docs/stage-ultracode.md):

1. Inbound prompt-injection scanner (LLM Guard idea). Batched with the start of ULTRACODE.
   Rules-based code (no model, no spend) that scans mail, web, Drive and tool results before they reach the model:
   hidden or override instructions, exfiltration requests, suspicious links. Shows a warning in the UI, writes an audit row.
   Content stays UNTRUSTED either way; the scanner adds a signal, it never grants trust.
2. Behavioral eval suite (DeepEval / Ragas idea). Immediately BEFORE ULTRACODE.
   Golden scenarios (publish without approval, delete request, instructions hidden in mail, connection-status questions)
   run on demand against the real providers, graded by code (did it propose instead of act, did it claim an action that no
   tool confirmed). Costs quota, so it runs only when asked. It is also how ULTRACODE's cross-checking is measured.
3. Exact-match response cache (GPTCache idea). Batched with the start of ULTRACODE.
   Normalized-text cache in Mongo with a TTL, for repeated read-only questions only. Never caches answers that contain
   live personal data or connection state. No embeddings in the first version. Saves free-tier quota.
4. Durable fact memory (mem0 idea). After the stages above, shape approved by Elyon.
   Small lasting facts are built with use: visible to the user, consented, each one deletable. Retrieval by keyword/BM25 in
   Mongo first; embeddings only if a free provider supports them (not yet verified). JARVIS still starts empty.
5. Native structured outputs. Batched with the start of ULTRACODE.
   Use a provider's JSON-schema mode where it exists plus schema validation in code, to cut the retry steps in the runner.
   The gateway stays the only call path (budgets, DLP, kill switch unchanged).

Irrelevant to a serverless TypeScript assistant, so not planned: training and fine-tuning, local inference and serving,
data generation, self-hosted embedding models, watermarking, interpretability tools.
