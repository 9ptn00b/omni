function setupSpeechModels(form, selected) {
  const select = form.elements.folder;
  const list = document.querySelector("#model-list");
  const feedback = document.querySelector("#model-feedback");
  const folders = document.querySelector("#model-folders");
  const open = document.querySelector("#open-models");
  const add = document.querySelector("#add-model");
  // Browser preview uses sample data. Desktop gets the verified catalog from Rust.
  let catalog = native ? [] : [
    { id: "v3", name: "Parakeet V3", language: "25 languages · Recommended", size: 488000000 },
    { id: "v2", name: "Parakeet V2", language: "English", size: 482000000 }
  ];
  function setFolders() {
    for (const model of catalog) model.folder = "models\\parakeet-" + model.id + "-int8";
  }
  setFolders();
  const invoke = window.__TAURI__?.core.invoke;
  const storage = native ? "omni.speechFolders" : "omni.preview.modelFolders";
  const initial = native ? [] : [catalog[0].folder];
  let extra = initial;
  try {
    const saved = JSON.parse(localStorage.getItem(storage));
    if (Array.isArray(saved)) extra = saved.filter(path => typeof path === "string");
  } catch {
    feedback.textContent = "Could not read local model folders.";
  }
  let installed = [];
  let download = null;
  let busy = false;
  let generation = 0;
  const equal = (a, b) => a.replaceAll("/", "\\").toLowerCase() === b.replaceAll("/", "\\").toLowerCase();
  const known = folder => catalog.find(m => equal(m.folder, folder));
  const mb = bytes => Math.max(1, Math.round(bytes / 1000000));
  const report = err => { feedback.textContent = String(err); };

  function remember(paths) {
    localStorage.setItem(storage, JSON.stringify(paths));
    extra = paths;
  }

  async function refresh() {
    const current = ++generation;
    const active = selected();
    try {
      const data = native ? await invoke("speech_models", { extra, selected: active }) :
        extra.map(folder => ({ folder, bytes: known(folder)?.id === "v2" ? 662000000 : 672000000 }));
      if (current !== generation) return;
      if (native) {
        catalog = data.catalog;
        setFolders();
      }
      const entries = native ? data.installed : data;
      installed = entries;
      // Preserve an existing custom path when the user later switches away.
      if (native && active && !known(active) && !/^models[\\/][^\\/]+$/i.test(active)
          && entries.some(e => e.selected && equal(e.folder, active))
          && !extra.some(path => equal(path, active))) remember([...extra, active]);
      render();
    } catch (err) {
      report(err);
    }
  }

  function render() {
    select.replaceChildren();
    list.replaceChildren();
    folders.replaceChildren();
    const local = installed.filter(e => !known(e.folder)).map(e => ({
      folder: e.folder, name: e.folder.split(/[\\/]/).pop(), language: "Local"
    }));
    for (const model of [...catalog, ...local]) {
      const item = installed.find(e => equal(e.folder, model.folder));
      const active = item && (item.selected || equal(item.folder, selected()));
      const row = document.querySelector("#model-row").content.cloneNode(true);
      const button = row.querySelector("button");
      row.querySelector("b").textContent = model.name;
      row.querySelector(".model-title span").textContent = active ? "Active" : item ? "Installed" : "";
      const size = item ? mb(item.bytes) + " MB on disk" : "~" + mb(model.size) + " MB";
      row.querySelector(".model-info").textContent = model.language + " · " + size;
      if (item) {
        const option = new Option(model.name + " · " + model.language.split(" · ")[0], item.folder);
        option.title = item.folder;
        select.add(option);
        if (active) option.selected = true;
        if (!native && model.id) {
          const entry = document.createElement("div");
          entry.textContent = item.folder;
          folders.append(entry);
        }
        const scanned = !model.id && /^models[\\/][^\\/]+$/i.test(item.folder);
        if (scanned) {
          button.remove();
        } else {
          button.textContent = model.id ? "Delete" : "Remove";
          button.disabled = busy || !!active;
          if (active) button.title = "Switch to another model first.";
          button.onclick = () => remove(model, item).catch(report);
        }
      } else if (download?.id === model.id) {
        button.textContent = "Cancel";
        button.disabled = download.canceling;
        button.onclick = () => cancel().catch(report);
        const progress = row.querySelector(".model-progress");
        progress.hidden = false;
        progress.querySelector("progress").setAttribute("aria-label", model.name + " download");
        download.progress = progress;
        updateProgress(download.received);
      } else {
        button.textContent = "Download";
        button.className = "model-download";
        button.disabled = busy || !!download;
        button.onclick = () => start(model).catch(report);
      }
      button.setAttribute("aria-label", button.textContent + " " + model.name);
      list.append(row);
    }
    if (!installed.some(item => item.selected || equal(item.folder, selected()))) {
      select.add(new Option(installed.length ? "Select a model" : "No models installed", ""), 0);
      select.options[0].disabled = true;
      select.selectedIndex = 0;
    }
    select.disabled = busy || !installed.length;
    add.disabled = busy || (!native && extra.includes("Local Parakeet V3"));
    if (!folders.childElementCount) folders.textContent = "Empty folder";
  }

  function updateProgress(received) {
    if (!download) return;
    download.received = received;
    const { progress, size } = download;
    if (!size) {
      progress.querySelector("progress").removeAttribute("value");
      progress.querySelector("span").textContent = received ? mb(received) + " MB" : "Connecting…";
      progress.querySelector("span:last-child").textContent = "";
      return;
    }
    const percent = Math.floor(received * 100 / size);
    progress.querySelector("progress").value = percent;
    progress.querySelector("span").textContent = received === size ? "Installing…" :
      Math.floor(received / 1000000) + " / " + mb(size) + " MB";
    progress.querySelector("span:last-child").textContent = percent + "%";
  }

  async function start(model) {
    if (download) return;
    feedback.textContent = native ? "" : "Simulated download";
    download = { ...model, size: native ? null : model.size, received: 0 };
    render();
    try {
      if (native) {
        const progress = new window.__TAURI__.core.Channel();
        const current = download;
        progress.onmessage = ([received, total]) => {
          if (current !== download) return;
          download.size = total;
          updateProgress(received);
        };
        await invoke("download_speech_model", { id: model.id, progress });
      } else {
        for (let step = 1; step <= 100; step++) {
          await new Promise(resolve => setTimeout(resolve, 90));
          if (download.canceling) throw new Error("Download canceled.");
          updateProgress(Math.round(model.size * step / 100));
        }
        remember([...extra, model.folder]);
      }
      feedback.textContent = model.name + " installed.";
    } finally {
      download = null;
      await refresh();
    }
  }

  async function cancel() {
    download.canceling = true;
    render();
    if (native) {
      try {
        await invoke("cancel_speech_download");
      } catch (err) {
        if (download) download.canceling = false;
        render();
        report(err);
      }
    }
  }

  async function remove(model, item) {
    if (busy || item.selected || equal(item.folder, selected())) return;
    const question = native && model.id ? "Delete " + model.name + " from disk?" :
      "Remove " + model.name + " from the list?";
    if (!confirm(question)) return;
    setBusy(true);
    try {
      if (native && model.id) {
        await invoke("delete_speech_model", { id: model.id, selected: selected() });
      } else {
        remember(extra.filter(folder => !equal(folder, item.folder)));
      }
      feedback.textContent = "";
      await refresh();
    } finally {
      setBusy(false);
    }
  }

  open.onclick = () => {
    if (native) return invoke("open_speech_models").catch(report);
    folders.hidden = !folders.hidden;
    open.setAttribute("aria-expanded", String(!folders.hidden));
  };
  if (native) {
    open.removeAttribute("aria-expanded");
    open.removeAttribute("aria-controls");
  }
  add.onclick = async () => {
    setBusy(true);
    try {
      const folder = native ? await invoke("pick_speech_model") : "Local Parakeet V3";
      if (!folder) return;
      if (!installed.some(item => equal(item.folder, folder))) remember([...extra, folder]);
      await refresh();
      feedback.textContent = native ? "Local model available to select." : "Added a sample local model.";
    } catch (err) {
      report(err);
    } finally {
      setBusy(false);
    }
  };

  function setBusy(value) {
    busy = value;
    for (const field of form.querySelectorAll("input, select")) field.disabled = value;
    document.querySelector("#speech-key").disabled = !native || value;
    render();
  }
  return { refresh, setBusy, get busy() { return busy; } };
}
