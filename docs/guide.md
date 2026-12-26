# Omni user guide

## Window and clipboard

Click **X** to hide Omni in the system tray. Left-click the tray icon to reopen it, or right-click for **Open** and **Quit**. Launching Omni again also restores the existing window.

Omni starts with an empty history and ignores anything copied before launch. It checks for clipboard changes about every 100 ms, even while hidden in the tray. **Quit** clears the history.

Omni recognizes links, file paths, commands and code locally to choose a row icon. It treats unfamiliar content as plain text and never executes clipboard entries.

- **Edit text** directly in a row. Press Enter or click away to finish.
- **Copy part of a clip** by selecting text and pressing Ctrl+C.
- **Copy the whole clip** by double-clicking its row. Omni copies the current text or full-resolution image. After a successful copy, the row moves to the top without creating a duplicate.

## Settings and shortcuts

The gear opens Settings maximized. Click **Back** at the top left or **X** at the top right to return to the previous window size. Esc and your mouse’s Back button work too.

**General → Start with Windows** launches the current executable when you sign in. It defaults to off. If you move Omni, turn this setting off and back on from the new location.

General → Start minimized defaults to off. When enabled, a fresh launch starts hidden in the tray, including manual launches and Windows sign-in. This preference is independent of Start with Windows. Tauri creates the window hidden and the frontend shows it after restoring its size unless the setting is enabled. Tray Open, hotkeys and launching a second instance still work as usual.

General has two independent, locally saved switches for minimizing after a successful shortcut launch or double-click copy (text or image). Both default to on. Failed actions and ordinary clipboard capture do not minimize Omni.

Settings → Hotkeys → Show / hide Omni: press F13–F24 alone or a key with 1–3 modifiers (Ctrl, Alt, Shift, Win). All four hotkey controls accept these combinations. Esc cancels recording. × clears. Unassigned by default. The native app registers the saved shortcut (`omni.toggleHotkey`) globally with Windows, including the ISO `<` key. A conflict leaves the existing binding intact. Hidden or minimized windows are restored. Visible windows hide to tray. Browser preview only records the preference.

General → Show at cursor on hotkey is off by default (last position). When enabled, the global hotkey centers the normal window on the pointer and clamps it to that monitor's work area, excluding the taskbar. Maximized windows, Settings and tray clicks retain their normal behavior.

### Snippets

Use the bookmark in the header or assign Settings → Hotkeys → Snippets. The list starts empty. Use + to add a title, multiline text and numeric order. The pencil edits or deletes. Snippets persist locally (`omni.snippets`), separately from clipboard history and button exports. Lower order comes first. Click any title or press 1–9 (top row or numpad) for the first nine positions. Selection copies the full text without pasting. Esc cancels editing or closes the picker. Selection and dismissal return Omni to the tray, minimized state or visible dashboard as appropriate.

### Speech

Settings → Speech is opt-in. Select a model, choose System default or a named Windows input and enable dictation. Changes save automatically. Reopening Speech refreshes the list. A missing named input is marked unavailable. Keep microphone active defaults to off for new users. Turn it on to keep the shared WASAPI stream open. The Windows microphone indicator then stays visible while Omni discards idle audio. Keep model loaded defaults on. Preferences are local (`omni.speech`), not part of button exports.

Settings → Hotkeys → Push to talk defaults to Ctrl+Space while enabled. Hold to speak, release to transcribe. Esc cancels during recording. The bottom-center indicator uses the selected theme's background, text and accent colors without taking focus. Local CPU recognition uses memory only. Windows Unicode input targets the original foreground window and focused native control without modifying the clipboard. Elevated apps or apps that reject synthetic input may not accept it.

See [Speech setup](speech.md) for the model, runtime files and folder layout.

### Tasks

Settings → Tasks → Send tasks to selects Vikunja (default), Jira or YouTrack and opens its collapsible setup section. The desktop saves the selection immediately in `omni.taskDestination`. Jira and YouTrack are selectable placeholders. Both disable Send and keep the draft intact until a supported destination is selected. Browser selection lasts for the page session only. The preview never saves credentials or sends tasks.

The two optional Cloudflare fields work as a pair. Omni sends both Access headers when configured, omits both when unconfigured and rejects incomplete pairs.

Settings → Tasks configures Vikunja: server URL, numeric project ID, API token and optional Cloudflare Access Client ID + Secret. Use HTTPS (HTTP only for loopback without Access). Omni uses its own current-user Windows Credential Manager entry. Rust loads the connection at startup. Stored tokens never return to the editor or settings export. Leave masked fields blank to retain them. Changing servers requires fresh credentials. The token needs task create/update, attachment create, and label search/create/assign permissions as applicable.

The header checkmark toggles the in-window editor. Settings → Hotkeys → New task (`omni.taskHotkey`) opens it. The first line is the title, trailing `#tags` become labels, remaining lines become the description, including fenced code blocks. Ctrl+V pastes text or a screenshot reference. PNGs stay in memory. Delete a reference to omit that image (32 MiB total per send). Tab focuses Send, Enter submits. Clicking the checkmark again, Back or Esc keeps the draft in memory. Reset discards it. Successful sends clear and dismiss the editor without focusing the header checkmark. Opening from tray returns to tray. Failed sends keep the draft. For partial or unconfirmed creation, check Vikunja before editing or resetting: Omni blocks resubmission of the same draft even if you change surrounding whitespace on the title or description.

The only task processor is Vikunja. Task creation uses v1, attachments use v2 with a v1 fallback for 404/405, then Omni updates the description with inline images.

### Buttons, import/export and clipboard capacity

General → Buttons exports `omni-settings.json` (`version: 1`, `buttons` array). Includes saved labels, icons, embedded PNGs, plaintext commands, paths and admin flags, not the referenced programs/scripts, clipboard history or other preferences. Import validates the file before offering Replace, Append (in file order, including duplicates), or Cancel. Expand the count to review targets before importing. Import never launches actions.

Settings → Clipboard → Rows offers 10 (default), 15 or 20. The preference persists locally, never the clips. Reducing the limit discards the oldest entries immediately. With three button rows the automatic window height is 427, 533 or 639 logical pixels, capped to the available screen height. After a manual resize, Omni remembers the normal window width and height in logical pixels across restarts. Additional rows scroll within that size. Settings and maximized or minimized windows leave the saved size intact.

Settings → Buttons starts empty. Use + to add a button or select one to edit or delete it. Choose a caption, a built-in icon, an imported image or a caption with either graphic. Saved buttons and resized PNG icons live in local storage (`omni.buttons`). Commands are plain text. The browser preview edits buttons but never launches actions.

Omni converts images chosen in the editor to PNG icons up to 96 × 96 pixels. It rejects settings imports with invalid or oversized icons. If a previously saved icon cannot be displayed, the button shows `?`. Choose a replacement in Settings → Buttons.

Icon search works offline across the original 12 inline SVGs and 2,199 Lucide icons. Enter selects the first match. [lucide.js](../ui/lucide.js) bundles `lucide-static` 1.94.0 icon nodes, tags and license. Original names retain their casing. Lucide uses lowercase names.

Only the native main grid launches actions. HTTP(S) links open in the default browser. Executables and .ps1 scripts require a full path. Commands open Windows PowerShell or cmd.exe and keep the terminal open. Run as administrator defaults to off and is saved per button only. It uses Windows `runas` for that action, never for links. Windows handles elevation and script policy.

### Appearance

Settings → Appearance shows all 20 themes in a responsive swatch grid. Selecting a swatch applies the theme immediately and remembers its ID in local storage (`omni.theme`), alongside `omni.clipRows`. Dark is the default. The 20 palettes (Dark, Light and 18 approved additions) are defined in [preview.js](../ui/preview.js). [themes.html](../themes.html) previews the final four with fixed samples. In both the desktop app and browser preview, [appearance.js](../ui/appearance.js) adds a color picker and hex field for each of the eight theme colors. Dividers and hover highlights also support opacity. Edits save immediately in local storage under `omni.colors.<theme-id>`. Reset to defaults asks for confirmation and clears overrides for the selected theme only. The live sample uses fixed placeholders from the HTML templates. The dictation indicator follows the edited background, text and accent. The browser baseline uses the original palettes.
