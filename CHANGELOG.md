# Changelog

## 0.1.2 — 2026-12-26

- Fixed Parakeet V2 and V3 downloads after the upstream archives changed. Omni now downloads the current archives over HTTPS without requiring a preset file size or SHA-256 checksum.
- Added support for separate encoder weights. Existing models with embedded weights remain compatible.
- Download progress uses the size reported by the server, or shows the amount received when the total is unknown.
- Added an X in the top-right corner of Settings. It returns to the previous view, just like Back.

## 0.1.1 — 2026-12-22

- Omni validates saved and imported shortcut icons as PNGs up to 96 × 96 pixels and displays only decoded pixels.
- If a saved icon cannot be displayed, its button shows `?` and remains editable in Settings → Buttons.

## 0.1.0 — 2026-12-22

First portable release for Windows x64.

- Tray dashboard with in-memory text and image history, editable clips and 10, 15 or 20 rows.
- Configurable shortcut buttons, button import/export, reusable snippets and global hotkeys.
- Twenty customizable themes with a live sample, manual window sizing and optional tray startup.
- Vikunja task creation with labels and PNG attachments. Jira and YouTrack are placeholders.
- Optional offline Parakeet dictation with an on-demand microphone, automatic speech settings, local model discovery and verified V2 and V3 downloads with progress and cancellation.
