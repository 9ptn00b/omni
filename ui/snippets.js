const openSnippets = (() => {
  const panel = document.querySelector("#snippets");
  const toggle = document.querySelector("#open-snippets");
  const picker = document.querySelector("#snippet-picker");
  const list = document.querySelector("#snippet-list");
  const add = document.querySelector("#add-snippet");
  const form = document.querySelector("#snippet-form");
  const { title, order, body } = form.elements;
  const remove = document.querySelector("#delete-snippet");
  const error = document.querySelector("#snippet-error");
  const key = "omni.snippets";
  let items = [];
  let editing = -1;
  let origin = "visible";
  let copying = false;

  function show(from = "visible") {
    if (preferences.open) preferences.close();
    document.querySelector("#task-editor").hidden = true;
    if (panel.hidden || from !== "visible") origin = from;
    panel.hidden = false;
    if (form.hidden) {
      picker.focus();
      panel.scrollTop = 0;
    } else {
      body.focus();
    }
  }

  async function dismiss() {
    panel.hidden = true;
    toggle.blur();
    if (native && origin === "tray") await hideToTray();
    if (native && origin === "minimized") {
      try {
        await native.minimize();
      } catch (err) {
        console.error("Cannot minimize Omni", err);
        alert("Could not minimize Omni.");
      }
    }
  }

  async function copy(item) {
    if (copying) return;
    copying = true;
    try {
      if (native) await window.__TAURI__.core.invoke("copy_snippet", { text: item.text });
      else await navigator.clipboard.writeText(item.text);
      error.textContent = "";
      if (!panel.hidden && !preferences.open) await dismiss();
    } catch (err) {
      console.error("Snippet copy failed", err);
      error.textContent = "Could not copy snippet.";
    } finally {
      copying = false;
    }
  }

  function edit(index) {
    if (copying) return;
    editing = index;
    const item = items[index];
    title.value = item?.title ?? "";
    order.value = item?.order ?? Math.min(Number.MAX_SAFE_INTEGER, (items.at(-1)?.order ?? 0) + 1);
    body.value = item?.text ?? "";
    remove.hidden = !item;
    error.textContent = "";
    picker.hidden = true;
    form.hidden = false;
    title.focus();
  }

  function cancel() {
    form.hidden = true;
    picker.hidden = false;
    error.textContent = "";
    picker.focus({ preventScroll: true });
  }

  function render() {
    list.replaceChildren();
    items.forEach((item, index) => {
      const row = document.createElement("div");
      const select = document.createElement("button");
      const number = document.createElement("span");
      const label = document.createElement("span");
      number.textContent = index < 9 ? index + 1 : "";
      label.textContent = item.title;
      select.title = item.title;
      select.append(number, label);
      select.addEventListener("click", () => copy(item));
      const pencil = document.createElement("button");
      pencil.setAttribute("aria-label", `Edit ${item.title}`);
      pencil.title = "Edit";
      pencil.textContent = "✎";
      pencil.addEventListener("click", () => edit(index));
      row.append(select, pencil);
      list.append(row);
    });
  }

  function byOrder(a, b) {
    return a.order - b.order;
  }

  function save(next) {
    next.sort(byOrder);
    try {
      localStorage.setItem(key, JSON.stringify(next));
    } catch (err) {
      console.error("Snippet storage failed", err);
      error.textContent = "Could not save snippets.";
      return;
    }
    items = next;
    render();
    cancel();
  }

  form.addEventListener("submit", event => {
    event.preventDefault();
    if (!title.value.trim() || !body.value.trim()) {
      error.textContent = "Enter a title and text.";
      return;
    }
    const next = items.slice();
    next[editing] = { title: title.value.trim(), order: order.valueAsNumber, text: body.value };
    save(next);
  });
  remove.addEventListener("click", () => save(items.filter((_, index) => index !== editing)));
  document.querySelector("#cancel-snippet").addEventListener("click", cancel);
  add.addEventListener("click", () => edit(items.length));
  toggle.addEventListener("click", () => {
    if (panel.hidden) show();
    else dismiss();
  });
  document.addEventListener("keydown", event => {
    if (panel.hidden || preferences.open || event.isComposing || event.repeat) return;
    if (event.key === "Escape") {
      event.preventDefault();
      if (form.hidden) dismiss();
      else cancel();
      return;
    }
    if (!form.hidden || event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code);
    if (!digit) return;
    const item = items[Number(digit[1]) - 1];
    if (item) {
      event.preventDefault();
      copy(item);
    }
  });

  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? "[]");
    if (!Array.isArray(saved) || !saved.every(item =>
      typeof item?.title === "string" && typeof item.text === "string" &&
      Number.isSafeInteger(item.order) && item.order > 0)) {
      throw new Error("Invalid snippet data");
    }
    items = saved.sort(byOrder);
    render();
  } catch (err) {
    console.error("Snippet loading failed", err);
    add.disabled = true;
    error.textContent = "Could not load snippets.";
  }
  return show;
})();
