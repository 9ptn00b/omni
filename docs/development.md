# Development notes

## Source map

| Files | Responsibility |
| --- | --- |
| `src-tauri\tauri.conf.json`, `Cargo.toml`, `build.rs` | Window, CSP, capabilities, embedded UI, dependencies and MSVC speech bridge build. Keep identifier `dev.omni.desktop`. |
| `src-tauri\src\main.rs`, `hotkey.rs` | Tray, single instance, Tauri commands, startup, Win32 global hotkeys, monitor placement and origin state. |
| `src-tauri\src\clips.rs`, `shortcuts.rs` | The clipboard worker owns RAM history and serializes capture and copy. Shortcuts handle Windows shell actions. |
| `src-tauri\src\vikunja.rs` | Credential vault, task parsing, labels, uploads and HTTPS. |
| `src-tauri\src\speech.rs`, `sherpa.cpp` | Microphone worker, Parakeet inference, Unicode input, DLL loading and native indicator. |
| `ui\index.html`, `style.css`, `preview.js` | Both desktop and preview: markup, themes, layout, settings and window state. Despite its name, `preview.js` is production code. |
| `ui\clips.js`, `appearance.js`, `buttons.js`, `lucide.js`, `hotkey.js`, `tasks.js`, `snippets.js`, `speech.js`, `speech-models.js` | Clipboard rows, feature editors, offline icons, bindings and Tauri IPC. Preserve deferred script order and browser guards. |

## Storage and boundaries

- WebView2 local storage: `omni.theme`, `omni.colors.<theme-id>`, `omni.clipRows`, `omni.windowSize`, `omni.startMinimized`, `omni.showWeek`, `omni.showAtCursor`, `omni.minimizeAfterShortcut`, `omni.minimizeAfterClip`, `omni.buttons`, `omni.snippets`, `omni.toggleHotkey`, `omni.taskHotkey`, `omni.taskDestination`, `omni.snippetsHotkey` and `omni.speech` (including the dictation key). This isn't a portable config file or a secret store. Browser preview storage is separate.
- Current Windows user: Vikunja connection in Credential Manager, auto-start via Tauri's autostart plugin. Keep secrets outside the frontend after saving. No global database.
- RAM only: clipboard history, task drafts and their images, dictation audio. Stop/Quit loses these. Clipboard monitoring and hotkeys still work while hidden in the tray.

## Browser preview

Open [ui/index.html](../ui/index.html) directly in a browser to start in Settings → Speech. Press Esc or Back to return to the dashboard. Only the browser dashboard loads sample clips into its list. The desktop Appearance preview keeps its placeholders separate from real history. The square expands/restores the preview. Select and copy part of any text clip or edit it inline. Enter or clicking away saves changes for the browser session.

The desktop app and browser preview use 10 px window corners, 7 px shortcut button corners and a 31 px header with the logo and no Omni label. Clipboard timestamps use 7 px text at 80% opacity. Append `?baseline` to the file URL to compare the previous styling. The preview defaults to Laser and 15 rows unless browser preferences are saved. When the browser shortcut list is empty, the dashboard shows disabled VS Code and Vikunja samples. These stay out of settings and exports.

### Speech model manager

The [model manager](../ui/speech-models.js) shares its UI with a browser simulation that starts with Parakeet V3 installed. Simulated downloads take nine seconds and leave the active model unchanged. Selecting an installed model switches immediately. All preview changes save automatically under `omni.preview.speechSettings` and `omni.preview.modelFolders`. Folder actions, model sizes and microphones are examples. No audio, files or downloads are accessed.

On desktop, [model_library.rs](../src-tauri/src/model_library.rs) discovers the four required files and supports explicit local folder selection. Extra locations persist in `omni.speechFolders`. The current path and preferences stay in `omni.speech`. [The Rust downloader](../src-tauri/src/model_library/download.rs) supplies the desktop catalog and progress totals. It streams official GitHub releases with reqwest and Tokio. The catalog sizes are estimates. Progress uses the HTTP content length when available and otherwise shows received bytes. The downloader extracts known files into a temporary directory on the destination volume. Keep `encoder.int8.weights` next to the encoder when present. The speech worker serializes activation and deletion.

## Regression notes

- The restored native frame sits 1 CSS pixel inside the transparent window to prevent edge clipping at fractional display scales. Clipboard thumbnails fit within 39 × 14 px. The original image stays at full resolution.

- In the past, using Win32 `ShowWindow` directly from a hotkey left Tauri thinking the main window was still hidden. X stopped working until minimize/restore. Keep main-window visibility in Tauri. The speech badge is a separate native window.
- After sending a task or closing Settings, don't leave the header button highlighted. Avoid selection on image rows and timestamps without disabling text selection. Never replace original clipboard images with thumbnails.
- Snippet positions follow sorted order, not the raw order field. Number shortcuts must not interfere with typing. A hotkey registration failure must not discard a working binding. Ctrl+Space may conflict with IDE completion; the user can rebind it.
