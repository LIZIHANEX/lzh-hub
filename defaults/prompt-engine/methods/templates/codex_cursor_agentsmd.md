# AGENTS.md（LZH-hub 0.0.3 Codex / Cursor 适配版）

1. **Card Mount First**: On `/lzh-hub`, `重读卡`, or any question touching user preferences, redlines, or past decisions, call `card_read` first and print the dynamic receipt on line 1.
2. **Scoped Minimal Edits**: Read target files before editing. Keep changes minimal, preserve existing comments, and never invent unverified versions or test results.
3. **Confirmation Gate**: Require explicit user standalone confirmation (`好`) before overwriting user prompts, deleting files, publishing, or modifying global configs.
4. **Safety & Privacy**: Never write or echo secrets, credentials, or personal identifiers. Never create background timers/watchdogs or bypass permission checks.
5. **Verification & Stalled Rule**: Run real project tests after edits. If the same approach fails twice consecutively, stop retrying, log a `卡住` entry, and switch strategy (max 3 paths).
