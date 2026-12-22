const openTaskEditor = (() => {
  const editor = document.querySelector("#task-editor");
  const text = document.querySelector("#task-text");
  const send = document.querySelector("#send-task");
  const reset = document.querySelector("#reset-task");
  const error = document.querySelector("#task-error");
  const open = document.querySelector("#new-task");
  const images = new Map();
  let sequence = 0;
  let hideOnFinish = false;
  let blocked = null;

  const destination = document.querySelector("#task-destination");
  const sections = document.querySelectorAll(".task-destinations details");
  const destinationKey = "omni.taskDestination";
  let destinationNotice = "";
  function showDestination() {
    sections.forEach((section, index) => section.open = index === destination.selectedIndex);
    send.disabled = destination.value !== "vikunja";
    destinationNotice = send.disabled
      ? sections[destination.selectedIndex]?.querySelector("p")?.textContent ?? "Choose a task destination."
      : "";
    error.textContent = destinationNotice || blocked?.message || "";
  }
  if (native) destination.value = localStorage.getItem(destinationKey) ?? "vikunja";
  showDestination();
  destination.addEventListener("change", () => {
    showDestination();
    if (!native) return;
    try {
      localStorage.setItem(destinationKey, destination.value);
    } catch {
      alert("Task destination changed for this session only.");
    }
  });

  function show(restored = false) {
    if (preferences.open) preferences.close();
    document.querySelector("#snippets").hidden = true;
    if (restored || editor.hidden) hideOnFinish = restored;
    editor.hidden = false;
    text.focus();
  }

  function dismiss({ restoreFocus = true } = {}) {
    editor.hidden = true;
    if (hideOnFinish && native && !preferences.open) {
      hideToTray();
    } else if (restoreFocus) {
      open.focus();
    }
    hideOnFinish = false;
  }

  function clearDraft() {
    text.value = "";
    images.clear();
    blocked = null;
    error.textContent = destinationNotice;
  }

  open.addEventListener("click", () => {
    if (editor.hidden) show();
    else dismiss();
  });
  document.querySelector("#dismiss-task").addEventListener("click", () => dismiss());
  editor.addEventListener("keydown", event => {
    if (event.key === "Escape" && !event.isComposing) {
      event.preventDefault();
      dismiss();
    }
  });
  reset.addEventListener("click", () => {
    clearDraft();
    text.focus();
  });

  text.addEventListener("paste", event => {
    const file = [...event.clipboardData.files].find(file => file.type.startsWith("image/"));
    if (!file) return;
    event.preventDefault();
    if (text.readOnly) return;
    if (file.type !== "image/png") {
      error.textContent = "Paste a PNG screenshot.";
      return;
    }
    const id = ++sequence;
    const ref = `![Screenshot](image-${id}.png)`;
    images.set(ref, { id, file });
    text.setRangeText(ref, text.selectionStart, text.selectionEnd, "end");
    error.textContent = destinationNotice;
  });

  function encode({ id, file }) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve({ id, data: reader.result.split(",")[1] });
      reader.onerror = () => reject(new Error("Cannot read screenshot."));
      reader.readAsDataURL(file);
    });
  }

  editor.addEventListener("submit", async event => {
    event.preventDefault();
    if (send.disabled || destination.value !== "vikunja") return;
    if (!native) {
      error.textContent = "Desktop only.";
      return;
    }
    const draft = text.value;
    // Match the title and description trimming in Draft::parse.
    const newline = draft.indexOf("\n");
    const title = newline < 0 ? draft : draft.slice(0, newline);
    const body = newline < 0 ? "" : draft.slice(newline + 1);
    const normalized = title.trim() + "\n" + body.trim();
    if (blocked?.draft === normalized) {
      error.textContent = blocked.message;
      return;
    }
    const selected = [...images].filter(([ref]) => draft.includes(ref)).map(([, image]) => image);
    if (selected.reduce((bytes, image) => bytes + image.file.size, 0) > 32 * 1024 * 1024) {
      error.textContent = "Images exceed 32 MiB.";
      return;
    }
    text.readOnly = reset.disabled = send.disabled = destination.disabled = true;
    send.textContent = "Sending…";
    error.textContent = "";
    try {
      const payload = await Promise.all(selected.map(encode));
      await window.__TAURI__.core.invoke("send_task", { text: draft, images: payload });
      clearDraft();
      if (!editor.hidden) dismiss({ restoreFocus: false });
    } catch (err) {
      error.textContent = err?.message ?? String(err);
      if (err?.uncertain) blocked = { draft: normalized, message: err.message };
      if (!editor.hidden) text.focus();
    } finally {
      text.readOnly = reset.disabled = send.disabled = destination.disabled = false;
      send.textContent = "Send";
    }
  });
  return show;
})();

(() => {
  const form = document.querySelector("#vikunja");
  const { server, project, token, client_id, secret } = form.elements;
  const save = form.querySelector("button");
  const status = document.querySelector("#task-status");
  let saved = null;

  function updateFields() {
    const sameServer = saved && saved.server === server.value.trim();
    const keepSecret = sameServer && saved.client_id && saved.client_id === client_id.value.trim();
    token.required = !sameServer;
    token.placeholder = sameServer ? "••••••••" : "";
    secret.required = !!client_id.value.trim() && !keepSecret;
    secret.placeholder = keepSecret ? "••••••••" : "";
  }

  function populate(config) {
    saved = config;
    server.value = saved?.server ?? "";
    project.value = saved?.project ?? "";
    client_id.value = saved?.client_id ?? "";
    token.value = secret.value = "";
    updateFields();
  }

  form.addEventListener("input", () => {
    status.textContent = "";
    updateFields();
  });
  preferences.addEventListener("close", () => {
    populate(saved);
    status.textContent = "";
  });
  form.addEventListener("submit", async event => {
    event.preventDefault();
    if (!native || save.disabled) return;
    save.disabled = true;
    const config = {
      server: server.value.trim(), project: project.valueAsNumber, token: token.value.trim(),
      client_id: client_id.value.trim(), secret: secret.value.trim()
    };
    try {
      populate(await window.__TAURI__.core.invoke("save_task_settings", { config }));
      status.textContent = "Saved";
    } catch (err) {
      status.textContent = String(err);
    } finally {
      save.disabled = false;
    }
  });
  if (native) {
    window.__TAURI__.core.invoke("task_settings").then(populate).catch(err => {
      status.textContent = String(err);
    }).finally(() => { save.disabled = false; });
  } else {
    for (const field of form.querySelectorAll("input")) field.disabled = true;
  }
})();
