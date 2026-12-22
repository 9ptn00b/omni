(() => {
  const main = document.querySelector("#shortcuts");
  const library = document.querySelector("#icon-library").content;
  if (palette) {
    main.append(library.cloneNode(true));
    return;
  }
  const grid = document.querySelector("#button-grid");
  const editor = document.querySelector("#editor");
  const caption = document.querySelector("#caption");
  const action = document.querySelector("#action");
  const target = document.querySelector("#target");
  const admin = document.querySelector("#admin");
  const remove = document.querySelector("#remove-button");
  const error = document.querySelector("#editor-error");
  const icons = document.querySelector("#icons");
  const search = document.querySelector("#icon-search");
  const results = document.querySelector("#icon-results");
  const upload = document.querySelector("#upload");
  const symbols = new Map([...library.querySelectorAll("button")].map(button =>
    [button.textContent.trim(), button.querySelector("svg")]));
  const key = "omni.buttons";
  let buttons;
  let index = -1;
  let icon = "";
  let image = "";

  const iconLimit = 96;
  async function decodeIcon(src) {
    const prefix = "data:image/png;base64,";
    if (typeof src !== "string" || !src.startsWith(prefix)) throw new Error("Invalid PNG");
    const data = atob(src.slice(prefix.length));
    // Check the PNG signature and IHDR dimensions before allocating a bitmap.
    if (data.length < 33 || !data.startsWith("\x89PNG\r\n\x1a\n\x00\x00\x00\x0dIHDR")) {
      throw new Error("Invalid PNG");
    }
    const bytes = Uint8Array.from(data, c => c.charCodeAt(0));
    const header = new DataView(bytes.buffer);
    const width = header.getUint32(16);
    const height = header.getUint32(20);
    if (!width || !height || width > iconLimit || height > iconLimit) {
      throw new Error("Invalid icon dimensions");
    }
    return createImageBitmap(new Blob([bytes], { type: "image/png" }));
  }

  function picture(src) {
    const canvas = document.createElement("canvas");
    canvas.setAttribute("aria-hidden", "true");
    decodeIcon(src).then(bitmap => {
      try {
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext("2d").drawImage(bitmap, 0, 0);
      } finally {
        bitmap.close();
      }
    }).catch(() => canvas.replaceWith("?"));
    return canvas;
  }

  function control(name, onClick) {
    const button = document.createElement("button");
    button.type = "button";
    button.title = name;
    button.setAttribute("aria-label", name);
    button.addEventListener("click", onClick);
    return button;
  }

  function graphic(name) {
    if (symbols.has(name)) return symbols.get(name).cloneNode(true);
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 24 24");
    for (const [tag, attrs] of lucideIcons[name][0]) {
      const node = document.createElementNS(ns, tag);
      for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
      svg.append(node);
    }
    return svg;
  }

  function tile(item, onClick) {
    const button = control(item.caption || item.icon || item.kind, onClick);
    if (item.image) button.append(picture(item.image));
    else if (item.icon) button.append(graphic(item.icon));
    if (item.caption) {
      const label = document.createElement("span");
      label.textContent = item.caption;
      button.append(label);
    }
    return button;
  }

  function render() {
    main.replaceChildren();
    grid.replaceChildren();
    if (desktopPreview && !buttons.length) {
      for (const [caption, icon] of [["VS Code", "code"], ["Vikunja", "book-check"]]) {
        const sample = tile({ caption, icon }, () => {});
        sample.disabled = true;
        main.append(sample);
      }
    }
    buttons.forEach((item, i) => {
      const run = tile(item, async () => {
        run.disabled = true;
        try {
          const { kind, target, admin } = item;
          await window.__TAURI__.core.invoke("launch", { kind, target, admin });
          await minimizeAfter(minimizeAfterShortcut);
        } catch (err) {
          console.error("Launch failed", err);
          alert(String(err));
        } finally {
          run.disabled = false;
        }
      });
      run.disabled = !native;
      main.append(run);
      grid.append(tile(item, () => edit(i)));
    });
    const add = control("Add button", () => edit(buttons.length));
    add.id = "add-button";
    add.textContent = "+";
    grid.append(add);
  }

  function selectIcon(name, src = "") {
    icon = name;
    image = src;
    for (const button of icons.querySelectorAll("button")) {
      button.setAttribute("aria-pressed", String(button.title === (image ? "Import image" : icon || "None")));
    }
    importButton.replaceChildren(image ? picture(image) : "Image…");
  }
  const none = control("None", () => selectIcon(""));
  none.textContent = "None";
  const importButton = control("Import image", () => upload.click());
  results.before(none, importButton);
  const names = [...symbols.keys(), ...Object.keys(lucideIcons)];
  let matches = [];
  function showMore() {
    const start = results.childElementCount;
    for (const name of matches.slice(start, start + 100)) {
      const button = control(name, () => selectIcon(name));
      button.append(graphic(name));
      button.setAttribute("aria-pressed", String(icon === name));
      results.append(button);
    }
  }
  function filterIcons() {
    const query = search.value.trim().toLowerCase();
    const words = query.split(/[\s-]+/);
    matches = names.filter(name => {
      const terms = `${name} ${lucideIcons[name]?.[1] ?? ""}`.toLowerCase();
      return words.every(word => terms.includes(word));
    });
    const first = query ? query.replaceAll(" ", "-") : icon;
    const i = matches.indexOf(first);
    if (i > 0) matches.unshift(...matches.splice(i, 1));
    results.replaceChildren();
    results.scrollTop = 0;
    if (!matches.length) results.textContent = "No matches";
    else showMore();
  }
  results.addEventListener("scroll", () => {
    if (results.scrollTop + results.clientHeight >= results.scrollHeight - 80) showMore();
  });
  search.addEventListener("input", filterIcons);
  search.addEventListener("keydown", event => {
    if (event.key === "Enter") {
      event.preventDefault();
      results.firstElementChild?.click();
    }
  });
  upload.addEventListener("change", async () => {
    const file = upload.files[0];
    if (!file) return;
    upload.value = "";
    const editing = index;
    try {
      const bitmap = await createImageBitmap(file);
      const canvas = document.createElement("canvas");
      const scale = Math.min(1, iconLimit / Math.max(bitmap.width, bitmap.height));
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      bitmap.close();
      if (editing === index) {
        selectIcon("", canvas.toDataURL());
        error.textContent = "";
      }
    } catch (err) {
      console.error("Image import failed", err);
      error.textContent = "Cannot read image.";
    }
  });

  function updateAction() {
    const link = action.value === "link";
    const file = ["exe", "script"].includes(action.value);
    document.querySelector("#target-label").textContent = link ? "URL" : file ? "Path" : "Command";
    document.querySelector("#elevation").hidden = link;
    if (link) admin.checked = false;
  }
  action.addEventListener("change", () => {
    admin.checked = false;
    updateAction();
  });

  function edit(i) {
    index = i;
    const item = buttons[i];
    for (const button of grid.children) {
      button.setAttribute("aria-pressed", String(button === grid.children[i]));
    }
    editor.hidden = false;
    remove.hidden = !item;
    caption.value = item?.caption ?? "";
    action.value = item?.kind ?? "link";
    target.value = item?.target ?? "";
    admin.checked = item?.admin ?? false;
    selectIcon(item?.icon ?? "", item?.image);
    search.value = "";
    filterIcons();
    updateAction();
    error.textContent = "";
    caption.focus();
  }
  function cancel() {
    index = -1;
    editor.hidden = true;
    grid.querySelector('[aria-pressed="true"]')?.removeAttribute("aria-pressed");
  }
  document.querySelector("#cancel-button").addEventListener("click", cancel);
  preferences.addEventListener("close", cancel);

  function commit(next, feedback = error) {
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch (err) {
      console.error("Button storage failed", err);
      feedback.textContent = "Could not save buttons.";
      return false;
    }
    buttons = next;
    cancel();
    render();
    return true;
  }
  function targetError(kind, value) {
    if (!value.trim() || /[\r\n\0]/.test(value)) return "Enter a valid target.";
    if (kind === "exe" || kind === "script") {
      const extension = kind === "exe" ? ".exe" : ".ps1";
      if (!/^(?:[a-z]:[\\/]|\\\\)/i.test(value) || !value.toLowerCase().endsWith(extension)) {
        return `Enter a full ${extension} path.`;
      }
    }
    if (kind === "link" && (!/^https?:\/\//i.test(value) || !URL.canParse(value))) {
      return "Enter an HTTP or HTTPS link.";
    }
    return "";
  }
  remove.addEventListener("click", () => commit(buttons.filter((_, i) => i !== index)));
  editor.addEventListener("submit", event => {
    event.preventDefault();
    const kind = action.value;
    const text = caption.value.trim();
    let value = target.value.trim();
    if (!text && !icon && !image) {
      error.textContent = "Choose an icon, image or text.";
      return;
    }
    if (kind === "exe" || kind === "script") {
      value = value.replace(/^"(.*)"$/, "$1");
    }
    error.textContent = targetError(kind, value);
    if (error.textContent) return;
    const next = buttons.slice();
    next[index] = { caption: text, icon, image, kind, target: value, admin: kind !== "link" && admin.checked };
    commit(next);
  });

  const picker = document.querySelector("#settings-file");
  const choice = document.querySelector("#import-choice");
  const status = document.querySelector("#transfer-status");
  const importButtonSettings = document.querySelector("#import-settings");
  let pending = null;

  function resetImport() {
    pending = null;
    choice.hidden = true;
    choice.querySelector("ol").replaceChildren();
    status.textContent = "";
  }
  preferences.addEventListener("close", resetImport);
  document.querySelector("#cancel-import").addEventListener("click", resetImport);
  importButtonSettings.addEventListener("click", () => {
    resetImport();
    picker.click();
  });

  const actionKinds = new Set([...action.options].map(option => option.value));
  const captionInputLimit = caption.maxLength;
  async function readButton({ caption, icon, image, kind, target, admin }) {
    if (![caption, icon, image, kind, target].every(value => typeof value === "string") ||
        typeof admin !== "boolean" || (kind === "link" && admin) ||
        !actionKinds.has(kind) ||
        targetError(kind, target) || caption.length > captionInputLimit ||
        (!caption.trim() && !icon && !image) || (icon && image) ||
        (icon && !symbols.has(icon) && !Object.hasOwn(lucideIcons, icon))) {
      throw new Error("Invalid button");
    }
    if (image) (await decodeIcon(image)).close();
    return { caption, icon, image, kind, target, admin };
  }
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    if (!file) return;
    resetImport();
    picker.value = "";
    importButtonSettings.disabled = true;
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error("File too large");
      const data = JSON.parse(await file.text());
      if (data?.version !== 1 || !Array.isArray(data.buttons)) throw new Error("Invalid format");
      const incoming = [];
      const list = document.createDocumentFragment();
      for (const item of data.buttons) {
        const button = await readButton(item);
        incoming.push(button);
        const row = document.createElement("li");
        row.textContent = `${button.caption || button.kind}${button.admin ? " (admin)" : ""}: ${button.target}`;
        list.append(row);
      }
      if (!preferences.open) return;
      pending = incoming;
      choice.querySelector("summary").textContent = `${pending.length} incoming · ${buttons.length} current`;
      choice.querySelector("ol").replaceChildren(list);
      choice.hidden = false;
      document.querySelector("#cancel-import").focus();
    } catch (err) {
      console.error("Import failed", err);
      status.textContent = "Invalid or unreadable settings file.";
    } finally {
      importButtonSettings.disabled = false;
    }
  });
  function applyImport(append) {
    if (commit(append ? buttons.concat(pending) : pending, status)) {
      resetImport();
      status.textContent = "Buttons imported.";
    }
  }
  document.querySelector("#append-buttons").addEventListener("click", () => applyImport(true));
  document.querySelector("#replace-buttons").addEventListener("click", () => applyImport(false));

  document.querySelector("#export-settings").addEventListener("click", async () => {
    status.textContent = "";
    const name = "omni-settings.json";
    const json = JSON.stringify({ version: 1, buttons }, null, 2);
    try {
      if (window.showSaveFilePicker) {
        const handle = await window.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: "JSON", accept: { "application/json": [".json"] } }]
        });
        const stream = await handle.createWritable();
        await stream.write(json);
        await stream.close();
      } else {
        const link = document.createElement("a");
        link.download = name;
        link.href = URL.createObjectURL(new Blob([json], { type: "application/json" }));
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 30000);
      }
    } catch (err) {
      if (err.name === "AbortError") return;
      console.error("Export failed", err);
      status.textContent = "Could not export settings.";
    }
  });

  try {
    buttons = JSON.parse(localStorage.getItem(key) ?? "[]");
    render();
  } catch (err) {
    console.error("Button loading failed", err);
    alert("Could not load buttons.");
  }
})();
