if (preview.classList.contains("compact")) {
  const editor = document.querySelector("#color-editor");
  const fields = document.querySelector("#color-fields");
  const reset = document.querySelector("#reset-colors");
  const error = document.querySelector("#color-error");
  const example = document.querySelector("#theme-example");
  const labels = ["Background", "Glow", "Text", "Muted text", "Accent", "Dividers", "Buttons", "Hover"];

  // Only clone static markup. Never mirror the clipboard, saved actions or drafts.
  const sample = preview.cloneNode(false);
  sample.inert = true;
  const header = preview.querySelector("header").cloneNode(true);
  header.removeAttribute("data-tauri-drag-region");
  header.querySelectorAll("[id]").forEach(node => node.removeAttribute("id"));
  header.querySelector("span").hidden = true;
  const content = document.createElement("div");
  content.className = "content";
  const list = document.createElement("ol");
  list.append(document.querySelector("#sample-clips").content.cloneNode(true));
  for (const text of list.querySelectorAll("span, code")) {
    const field = document.createElement("textarea");
    field.classList.toggle("code", text.matches("code"));
    field.rows = 1;
    field.wrap = "off";
    field.value = text.textContent;
    text.replaceWith(field);
  }
  const shortcuts = document.createElement("section");
  for (const tile of Array.from(document.querySelector("#icon-library").content.children).slice(0, 4)) {
    const button = tile.cloneNode(true);
    const label = document.createElement("span");
    label.textContent = button.textContent;
    button.lastChild.replaceWith(label);
    shortcuts.append(button);
  }
  content.append(list, shortcuts);
  sample.append(header, content);
  example.append(sample);
  example.hidden = editor.hidden = false;
  document.querySelector("#appearance-layout").classList.add("editing");

  const palettes = new Map();
  for (const [name, scheme, ...defaults] of approved) {
    const id = name.toLowerCase();
    const key = "omni.colors." + id;
    const swatch = themes.querySelector('[data-theme="' + id + '"] .swatch');
    let colors = defaults.slice();
    try {
      const saved = JSON.parse(localStorage.getItem(key));
      if (Array.isArray(saved) && saved.length === defaults.length &&
          saved.every((value, i) => typeof value === "string" &&
            value.length === defaults[i].length && /^[a-f0-9]+$/i.test(value))) colors = saved;
    } catch {
      error.textContent = "Could not load saved colors.";
    }
    applyPalette([scheme, ...colors], swatch);
    palettes.set(id, { name, scheme, key, swatch, defaults, colors });
  }

  let indicatorColors;
  function editTheme() {
    const theme = palettes.get(document.documentElement.dataset.theme);
    const { name, scheme, key, swatch, defaults, colors } = theme;
    document.querySelector("#palette-name").textContent = name;
    fields.replaceChildren();

    function update(save = false) {
      applyPalette([scheme, ...colors]);
      applyPalette([scheme, ...colors], swatch);
      if (native) {
        const [base, , ink, , accent] = colors;
        const next = [base, ink, accent].map(hex => parseInt(hex, 16));
        if (next.some((value, i) => value !== indicatorColors?.[i])) {
          indicatorColors = next;
          window.__TAURI__.core.invoke("set_indicator_theme", { colors: next })
            .catch(error => console.error("Speech indicator theme failed", error));
        }
      }
      reset.disabled = colors.every((color, i) => color === defaults[i]);
      if (!save) return;
      try {
        if (reset.disabled) localStorage.removeItem(key);
        else localStorage.setItem(key, JSON.stringify(colors));
        error.textContent = "";
      } catch {
        error.textContent = "Could not save colors.";
      }
    }

    colors.forEach((color, i) => {
      const row = document.createElement("div");
      row.className = "color-row";
      const label = document.createElement("label");
      label.textContent = labels[i];
      const picker = document.createElement("input");
      picker.type = "color";
      label.htmlFor = picker.id = "color-" + tokens[i];
      const hex = document.createElement("input");
      hex.type = "text";
      hex.maxLength = color.length + 1;
      hex.spellcheck = false;
      hex.setAttribute("aria-label", labels[i] + " hex");
      row.append(label, picker, hex);
      const alpha = document.createElement("input");
      if (color.length === 8) {
        alpha.type = "range";
        alpha.max = 255;
        alpha.setAttribute("aria-label", labels[i] + " opacity");
        row.append(alpha);
      }
      function sync() {
        const value = colors[i];
        picker.value = "#" + value.slice(0, 6);
        hex.value = "#" + value.toUpperCase();
        if (value.length === 8) {
          alpha.value = parseInt(value.slice(6), 16);
          alpha.title = Math.round(alpha.value / 255 * 100) + "%";
          alpha.setAttribute("aria-valuetext", alpha.title);
        }
      }
      function set(value) {
        colors[i] = value;
        sync();
        update(true);
      }
      picker.oninput = () => set(picker.value.slice(1) + colors[i].slice(6));
      alpha.oninput = () => set(colors[i].slice(0, 6) + Number(alpha.value).toString(16).padStart(2, "0"));
      hex.onchange = () => {
        let value = hex.value.trim().replace(/^#/, "").toLowerCase();
        if (value.length === 6) value += colors[i].slice(6);
        if (value.length === color.length && /^[a-f0-9]+$/.test(value)) set(value);
        else sync();
      };
      hex.onkeydown = event => {
        if (event.key === "Enter") hex.blur();
      };
      sync();
      fields.append(row);
    });
    reset.onclick = () => {
      if (!confirm("Reset " + name + " to its default colors?")) return;
      colors.splice(0, colors.length, ...defaults);
      update(true);
      editTheme();
    };
    update();
  }
  themes.addEventListener("click", event => {
    if (event.target.closest("button")) editTheme();
  });
  editTheme();
}
