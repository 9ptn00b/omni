# Omni

A portable Windows x64 tray app for clipboard history, shortcuts, snippets, Vikunja tasks and offline dictation. Use the parts you need. The clipboard and launcher work without an account or a speech model.

![Illustration of the compact Omni dashboard in three themes, using sample data](docs/dashboard.svg)

## Run Omni

**Omni 0.1.2 is unsigned.** Windows may show a [SmartScreen warning](https://learn.microsoft.com/en-us/windows/apps/package-and-deploy/smartscreen-reputation) or list the publisher as unknown.

1. Download `Omni-0.1.2-windows-x64.zip` and its `.sha256` file from [GitHub Releases](https://github.com/9ptn00b/omni/releases). The portable ZIP includes the speech runtime. GitHub’s source archives omit the executable and DLLs.
2. In PowerShell, open the download folder and run the command below. Compare the **Hash** value with the first string in the `.sha256` file, ignoring capitalization. If they differ, discard the ZIP.

   ```powershell
   Get-FileHash -Algorithm SHA256 .\Omni-0.1.2-windows-x64.zip
   ```

3. Extract the entire ZIP into a folder you control. Keep `runtime` next to `omni.exe`. Windows needs the [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/).
4. Open `omni.exe`. Copy some text or an image to populate the empty list. Double-click a row to copy it again, or select part of a text clip.
5. Open the gear to configure shortcuts, themes and global hotkeys. In Settings, **X** and **Back** return to the dashboard. On the dashboard, **X** hides Omni in the tray. Click its tray icon to reopen it, or right-click and choose **Quit** to exit.

**Moving or upgrading?** Quit Omni first. Preserve your `models` directory and replace the executable and matching runtime together. If you move the executable, re-enable **Start with Windows** from its new location. Launching another copy while Omni is running reopens the existing instance.

## What you can do

| Feature | How it works |
| --- | --- |
| Clipboard | Keep 10, 15 or 20 recent entries in memory, edit text inline and copy images at full resolution. |
| Buttons | Launch links, programs, PowerShell scripts and commands from a four-column grid. Elevation is opt-in per button. Omni checks saved and imported PNG icons before displaying them. |
| Snippets | Save reusable text. Open the bookmark and choose a snippet or press 1–9 to copy it. |
| Hotkeys | Use F13–F24 alone or a supported key with one to three modifiers. Configure show/hide, snippets, tasks and push-to-talk. |
| Appearance | Choose from 20 themes. Edit eight colors per theme, see a live sample and reset individual themes. |
| Tasks | Connect Vikunja in Settings → Tasks. Send a title, description, tags and pasted PNGs. Jira and YouTrack are placeholders with sending disabled. |
| Dictation | In [Settings → Speech](docs/speech.md), select or download a model and enable dictation. Hold Ctrl+Space to speak and release to insert text into the focused app. |

**Start with Windows** and **Start minimized** are independent and off by default. Start minimized sends a fresh launch directly to the tray. Manual window sizes persist. [Detailed settings, defaults and troubleshooting](docs/guide.md).

## Privacy and portability

- Clipboard monitoring continues in the tray. Omni starts with empty history and discards clips, unsent drafts and recordings on exit. Other software, including Windows clipboard history, may retain its own copies.
- Dictation is off by default. Recognition runs locally. New installations open the microphone on demand. **Keep microphone active** is optional and discards idle audio. Model downloads contact GitHub only when you choose Download. Existing microphone preferences are preserved. Changing microphones reuses a loaded model.
- Sending a task transmits the content and selected attachments to your configured Vikunja server. Connection credentials use Windows Credential Manager. After a partial or unconfirmed send, check Vikunja before retrying. Changing only surrounding whitespace in the title or description cannot resend the same draft.
- Preferences, snippets and shortcut commands belong to the current Windows profile. Moving the folder to a new PC does not transfer them. **General → Buttons → Export** transfers buttons only. Review exported commands and paths before sharing or running them. Never put secrets in shortcut commands.

Model downloads use the current archives at the official sherpa-onnx GitHub links. Omni trusts those HTTPS downloads without a fixed checksum. Older models with embedded weights still work. For a manual download, see [speech setup](docs/speech.md#manual-installation).

## Build and deploy

Use Windows x64 with [stable Rust via rustup](https://rustup.rs/) (`x86_64-pc-windows-msvc`), [Visual Studio Build Tools](https://visualstudio.microsoft.com/downloads/) with **Desktop development with C++**, the x64 MSVC toolset and a Windows SDK. Install WebView2 to run the app. The first build needs registry access or a populated Cargo cache.

From the repository root in PowerShell, run

```powershell
cargo build --locked --release --manifest-path .\src-tauri\Cargo.toml
```

With standard Cargo settings the executable lands in `src-tauri\target\release\omni.exe`. The C header is included. No model, speech SDK, Node.js, npm or Tauri CLI is needed to compile. See [speech setup](docs/speech.md) for runtime files.

### Optional local deployment

1. Copy `deploy.example.toml` to `deploy.local.toml`. Edit the single-quoted absolute directory using the example’s two-line format. Use a dedicated folder outside the checkout.
2. Run `.\deploy.ps1` for development or `.\deploy.ps1 -Release` for an optimized build.

The script stops only matching Omni instances at the configured destination and build path. **Save drafts first.** It builds under the destination’s `target` directory, copies only a successful build to `omni.exe` and verifies SHA-256. It preserves models, DLLs and preferences and leaves the app closed. Your local configuration is ignored by Git.

## Contributing

See [Contributing](CONTRIBUTING.md), [security reporting](SECURITY.md) and the [changelog](CHANGELOG.md). Omni’s original code is [MIT licensed](LICENSE). See [third-party notices](THIRD_PARTY_NOTICES.md) for bundled components and separate model terms.
