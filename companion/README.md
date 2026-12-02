# JARVIS device companion

Personal use only (see NOTICE.md). Lets JARVIS act on your own PC, one approved action at a time.

## How it is controlled
- The PC connects OUT to the HUD every 5 s. No port is opened.
- Pairing: one-time 8-character code, valid 10 minutes, stored hashed. The device token is shown once to the companion only.
- Every action (typed by you, or PROPOSED by the model) is queued as pending. Nothing runs until you press "APPROVE EXACTLY THIS" in the COMPANION tab. The card shows the full payload: full command, full path, full file content.
- The approval is bound to a SHA-256 hash of (id, device, type, args). The server re-checks it at delivery and the companion re-checks it before running. Any change means nothing runs.
- Approval expires after 2 minutes. There is no auto-approve and no "approve all". The model can only queue; it has no way to approve.
- Whitelisted types only: ping, system_info, notify, open_url, run_command, file_read, file_list, file_write, file_write_binary (images JARVIS created, sent as base64 and decoded here), file_delete (single files), open_app, input_type, input_key, mouse_click, screenshot, browser_read, browser_shot (clean headless Chrome/Edge, public https pages only), clipboard_get, clipboard_set.
- Commands, file content and typed text are DLP-scanned before queueing. Device output is DLP-scanned, cut to 2 KB, shown only in the HUD, labelled untrusted, and never fed back to the model or into another command. Screenshots are shown only to you.
- Kill switch blocks polling. REVOKE kills the token and cancels pending commands. Everything is in the audit log.
- Optional `--local-confirm`: the PC window also asks y/N before every high-risk action.

## The main risk
Approving a run_command or file_write without reading all of it is the same as giving someone full access to the PC. Read the whole card.
