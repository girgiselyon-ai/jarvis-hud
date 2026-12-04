# Vault keys: how a stored secret is sealed and rotated

Every provider key, Google refresh token and product token in the store is sealed with AES-256-GCM under a key
derived from an environment variable. The record carries a key version, the seal, and after a rotation the
previous seal beside it (`prev`).

## The environment variables

| Variable | What it holds | May it be deleted? |
| --- | --- | --- |
| `JARVIS_MASTER_KEY` | The original key. After the 2026-12-04 rotation it is the **legacy opener**: it opens every record sealed before that date. | **Never.** Deleting it makes every pre-rotation record unreadable. |
| `JARVIS_MASTER_KEY_NEXT` | The key records were moved to by the rotation. It opens every record sealed after it. | **Never**, once written. Deleting it makes every post-rotation record unreadable. |
| `JARVIS_MASTER_KEY_VERSION` | The version label of the current key. | Safe to raise, never lower below the highest version already used. |
| `JARVIS_MASTER_KEY_PREVIOUS` | Comma-separated older keys, tried last. | Only after every record is confirmed re-sealed. |

The store holds ciphertext only. There is no other copy of a key: if the variable is gone, the data it sealed is
gone. No cleanup, no "tidy unused variables" pass, and no environment reset may remove the two key variables.

## How a rotation runs

1. `JARVIS_MASTER_KEY_NEXT` is written (the rotation is triggered by its presence).
2. On the next request, `rotateOnce()` (api/_lib/rotate.ts) opens **every** sealed record first. If a single one
   fails, it writes nothing and records the failure.
3. Otherwise it re-seals each record onto the newest key and keeps the old seal beside it as `prev`.
4. It verifies, per record, that the record's own seal opens with the newest key **alone** (`opensWithOnly`).
5. It writes a durable flag to `settings/key_rotation` (store, not session) with the per-record result.

A second run recognises records already on the newest key and skips them, so a repeated rotation neither
re-seals nor fails.

## Reading the state

- `GET /api/status` returns `vault: {ok, onNew, total}` - counts only, no names, no secrets.
- The status strip shows `VAULT SEALS n/m on vX` and names any record that is not on the newest key.
- `POST /api/network {action: 'rotate_keys'}` (session) re-verifies and returns the per-record report.

## Rollback

Removing `JARVIS_MASTER_KEY_NEXT` returns the app to the single old key: every record still opens through its
`prev` seal, and nothing was destroyed. Do it only while the status line says every record is on the newest key.

## State log

- 2026-12-04: `JARVIS_MASTER_KEY_NEXT` written (Production, secret), rotation ran, gate read 16/16 on the new key alone.
- 2026-12-04: `JARVIS_MASTER_KEY_VERSION=2` set; the switch is live. **Verified end to end by the owner himself** -
  he opened JARVIS and ran the smoke test, and it came back green. Do not ask him to repeat that check.
