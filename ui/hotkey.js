function setupHotkey(name, onOpen) {
  const toggle = name === "toggle";
  const record = document.querySelector(`#${name}-key`);
  const clear = document.querySelector(toggle ? "#clear-key" : `#clear-${name}-key`);
  const error = document.querySelector(toggle ? "#hotkey-error" : `#${name}-key-error`);
  const storageKey = `omni.${name}Hotkey`;
  const cursorKey = "omni.showAtCursor";
  const cursor = document.querySelector("#show-at-cursor");
  if (toggle) cursor.checked = localStorage.getItem(cursorKey) === "true";
  let current = null;
  let recording = false;

  function display(active) {
    recording = active;
    record.setAttribute("aria-pressed", String(active));
    record.textContent = active ? "Press keys…" : current?.label ?? "Set hotkey";
    clear.hidden = !current;
  }

  async function register(binding) {
    if (!native) return;
    const { Channel, invoke } = window.__TAURI__.core;
    if (onOpen) {
      const stream = new Channel();
      stream.onmessage = onOpen;
      await invoke(`set_${name}_hotkey`, { binding, stream });
    } else {
      await invoke("set_toggle_hotkey", { binding, atCursor: cursor.checked });
    }
  }

  if (toggle) cursor.addEventListener("change", async () => {
    cursor.disabled = record.disabled = clear.disabled = true;
    try {
      localStorage.setItem(cursorKey, String(cursor.checked));
      await register(current);
    } catch (err) {
      cursor.checked = !cursor.checked;
      console.error("Hotkey position failed", err);
      alert("Could not save hotkey position.");
      localStorage.setItem(cursorKey, String(cursor.checked));
    } finally {
      cursor.disabled = record.disabled = clear.disabled = false;
    }
  });

  async function change(next, startup = false) {
    display(false);
    record.disabled = clear.disabled = true;
    if (toggle) cursor.disabled = true;
    error.textContent = "";
    try {
      await register(next);
      if (!startup) {
        try {
          if (next) localStorage.setItem(storageKey, JSON.stringify(next));
          else localStorage.removeItem(storageKey);
        } catch (err) {
          console.error("Hotkey storage failed", err);
          await register(current);
          throw new Error("Could not save hotkey.");
        }
      }
      current = next;
    } catch (err) {
      error.textContent = err instanceof Error ? err.message : String(err);
    } finally {
      record.disabled = clear.disabled = false;
      if (toggle) cursor.disabled = false;
      display(false);
    }
  }

  captureHotkey(record, error, display, change, () => recording);
  clear.addEventListener("click", () => change(null));
  try {
    current = JSON.parse(localStorage.getItem(storageKey));
    if (current) change(current, true);
  } catch (err) {
    console.error("Hotkey loading failed", err);
    error.textContent = "Could not load hotkey.";
  }
}

function captureHotkey(record, error, display, change, isRecording) {
  record.addEventListener("click", () => {
    error.textContent = "";
    display(!isRecording());
  });
  record.addEventListener("blur", () => display(false));
  preferences.addEventListener("close", () => display(false));
  record.addEventListener("keydown", event => {
    if (!isRecording()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || ["Control", "Alt", "Shift", "Meta", "AltGraph"].includes(event.key)) return;
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Win");
    if (!parts.length && event.key === "Escape") {
      error.textContent = "";
      display(false);
      return;
    }
    // WebView2 reports Windows virtual keys. The extra ISO key is VK_OEM_102.
    const key = event.code === "IntlBackslash" ? 0xe2 : event.keyCode;
    const extendedFunctionKey = key >= 0x7c && key <= 0x87;
    if ((!parts.length && !extendedFunctionKey) || parts.length > 3) {
      error.textContent = "Use F13–F24 alone or a key with 1–3 modifiers.";
      return;
    }
    const modifiers = Number(event.altKey) | (event.ctrlKey << 1) |
      (event.shiftKey << 2) | (event.metaKey << 3);
    let name = event.key;
    if (name === " ") name = "Space";
    else if (name === "Dead" || name === "Unidentified") name = event.code;
    else if (name.length === 1) name = name.toUpperCase();
    parts.push(name);
    change({ key, modifiers, label: parts.join(" + ") });
  });

}
setupHotkey("toggle");
setupHotkey("task", origin => openTaskEditor(origin !== "visible"));
setupHotkey("snippets", openSnippets);
