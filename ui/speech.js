(() => {
  const form = document.querySelector("#speech-form");
  const { enabled, folder, microphone, keep_mic, keep_model } = form.elements;
  const status = document.querySelector("#speech-status");
  const record = document.querySelector("#speech-key");
  const error = document.querySelector("#speech-key-error");
  const key = native ? "omni.speech" : "omni.preview.speechSettings";
  let saved = {
    enabled: false, folder: native ? "" : "models\\parakeet-v3-int8", microphone: "", keep_mic: false, keep_model: true,
    binding: { key: 32, modifiers: 2, label: "Ctrl + Space" }
  };
  let recording = false;
  let active = false;

  function display(value) {
    recording = value;
    record.setAttribute("aria-pressed", String(value));
    record.textContent = value ? "Press keys…" : saved.binding.label;
  }

  function options(names, selected) {
    microphone.replaceChildren(new Option("System default", ""));
    for (const name of names) microphone.add(new Option(name, name));
    if (selected && !names.includes(selected)) {
      microphone.add(new Option(`${selected} (unavailable)`, selected));
    }
    microphone.value = selected;
  }

  try {
    const previous = JSON.parse(localStorage.getItem(key));
    if (previous) saved = previous;
    enabled.checked = saved.enabled;
    keep_mic.checked = saved.keep_mic;
    keep_model.checked = saved.keep_model;
    options([], saved.microphone);
    display(false);
  } catch (err) {
    console.error("Speech settings", err);
    status.textContent = "Cannot read speech settings.";
    return;
  }
  form.onsubmit = event => event.preventDefault();
  if (!native && !desktopPreview) {
    for (const field of form.elements) field.disabled = true;
    record.disabled = true;
    return;
  }
  const models = setupSpeechModels(form, () => saved.folder);
  const invoke = window.__TAURI__?.core.invoke;
  const bind = binding => invoke("set_speech_hotkey", { binding });
  const configure = config => invoke("configure_speech", { config });
  async function refresh() {
    if (!models.busy) await models.refresh();
    if (!native) return;
    try {
      const names = await invoke("microphones");
      options(names, microphone.value);
    } catch (err) {
      status.textContent = `Microphones: ${err}`;
    }
  }
  document.querySelector('[aria-controls="speech"]').addEventListener("click", refresh);
  document.querySelector("#models").addEventListener("toggle", event => {
    if (event.target.open && !models.busy) models.refresh();
  });

  async function commit(next, { startup = false, bindingOnly = false } = {}) {
    const enabledNext = bindingOnly ? active : next.enabled;
    const changeBinding = native && (active !== enabledNext || (active && bindingOnly));
    const previous = active ? saved : null;
    if (changeBinding) await bind(enabledNext ? next.binding : null);
    let configured = false;
    try {
      if (native && !bindingOnly && (active || enabledNext)) {
        await configure(enabledNext ? next : null);
        configured = true;
      }
      if (!startup) localStorage.setItem(key, JSON.stringify(next));
      saved = next;
    } catch (err) {
      // A rejected configure keeps the existing worker. Undo only completed steps.
      try {
        if (configured) await configure(previous);
      } finally {
        if (changeBinding) await bind(previous?.binding ?? null);
      }
      throw err;
    }
  }

  async function apply(next, startup = false) {
    models.setBusy(true);
    status.textContent = native && next.enabled ? "Loading…" : "";
    try {
      await commit(next, { startup });
      active = saved.enabled;
      status.textContent = "";
      await models.refresh();
      error.textContent = "";
    } catch (err) {
      enabled.checked = active;
      microphone.value = saved.microphone;
      keep_mic.checked = saved.keep_mic;
      keep_model.checked = saved.keep_model;
      status.textContent = String(err);
      if (startup) error.textContent = `Speech: ${err}`;
    } finally {
      models.setBusy(false);
    }
  }

  form.addEventListener("change", () => {
    if (enabled.checked && !folder.value) {
      enabled.checked = active;
      status.textContent = "Select or download a speech model first.";
      return;
    }
    apply({
      enabled: enabled.checked, microphone: microphone.value, folder: folder.value || saved.folder,
      keep_mic: keep_mic.checked, keep_model: keep_model.checked, binding: saved.binding
    });
  });
  if (!native) {
    record.disabled = true;
    active = saved.enabled;
    options(["USB microphone", "Microphone array"], saved.microphone);
    refresh();
    return;
  }
  captureHotkey(record, error, display, async binding => {
    display(false);
    if (binding.key === 27) {
      error.textContent = "Esc cancels dictation.";
      return;
    }
    models.setBusy(true);
    try {
      await commit({ ...saved, binding }, { bindingOnly: true });
    } catch (err) {
      error.textContent = String(err);
    } finally {
      display(false);
      models.setBusy(false);
    }
  }, () => recording);
  if (saved.enabled) apply(saved, true);
})();
