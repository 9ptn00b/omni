const preview = document.querySelector("main");
const size = document.querySelector("#size");
const themes = document.querySelector("#themes");
const native = window.__TAURI__?.window.getCurrentWindow();
const clips = document.querySelector("ol");
const palette = !native && new URLSearchParams(location.search).get("palette");
const desktopPreview = !native && !palette;
if (desktopPreview) document.body.classList.add("desktop-preview");
if (native || (desktopPreview && !new URLSearchParams(location.search).has("baseline"))) {
  preview.classList.add("compact");
}
const tokens = ["base", "glow", "ink", "muted", "accent", "line", "tile", "hover"];
function applyPalette([scheme, ...colors], target = document.documentElement) {
  if (!["light", "dark"].includes(scheme) || colors.length !== tokens.length ||
      !colors.every(color => /^[\da-f]{6}([\da-f]{2})?$/i.test(color))) {
    throw new Error("Invalid preview palette");
  }
  const style = target.style;
  style.colorScheme = scheme;
  tokens.forEach((token, i) => style.setProperty(`--${token}`, `#${colors[i]}`));
  style.setProperty("--wash", "radial-gradient(ellipse at top left, var(--glow), transparent 52%)");
}
if (palette) {
  applyPalette(palette.split(","));
  document.body.style.background = "transparent";
  preview.inert = true;
}

const savedRows = palette ? 10 : Number(localStorage.getItem("omni.clipRows") ?? (desktopPreview ? 15 : 10));
let rowCount = [10, 15, 20].includes(savedRows) ? savedRows : 10;

const sizeKey = "omni.windowSize";
let manualSize;
if (native) {
  try {
    const saved = JSON.parse(localStorage.getItem(sizeKey));
    if (Number.isFinite(saved?.width) && saved.width >= 280 &&
        Number.isFinite(saved.height) && saved.height >= 240) manualSize = saved;
  } catch (error) {
    console.error("Could not load window size", error);
  }
}
let sizedFor;

async function fitRows() {
  if (manualSize && sizedFor) return;
  const rows = Math.ceil(document.querySelector("#shortcuts").childElementCount / 4);
  const clipHeight = parseFloat(getComputedStyle(clips).gridAutoRows);
  const autoHeight = Math.round(preview.querySelector("header").offsetHeight + 16 + rows * 56 + rowCount * clipHeight);
  const height = Math.min(manualSize?.height ?? autoHeight, screen.availHeight);
  if (sizedFor?.height === height) return;
  const width = Math.min(manualSize?.width ?? 280, screen.availWidth);
  const { LogicalSize, LogicalPosition } = window.__TAURI__.dpi;
  const left = Math.max(screen.availLeft, Math.min(window.screenX, screen.availLeft + screen.availWidth - width));
  const top = Math.max(screen.availTop, Math.min(window.screenY, screen.availTop + screen.availHeight - height));
  if (left !== window.screenX || top !== window.screenY) await native.setPosition(new LogicalPosition(left, top));
  sizedFor = new LogicalSize(width, height);
  await native.setSize(sizedFor);
}

async function rememberSize() {
  if (!sizedFor || preferences.open) return;
  const [physical, scale] = await Promise.all([native.innerSize(), native.scaleFactor()]);
  const width = Math.round(physical.width / scale);
  const height = Math.round(physical.height / scale);
  if (width < 280 || height < 240 ||
      (width === sizedFor.width && height === sizedFor.height)) return;
  if (await native.isMaximized() || await native.isMinimized() || preferences.open) return;
  manualSize = { width, height };
  sizedFor = manualSize;
  localStorage.setItem(sizeKey, JSON.stringify(manualSize));
}

const preferences = document.querySelector("#preferences");
const settings = document.querySelector("#settings");
const autostart = document.querySelector("#autostart");
const startMinimized = document.querySelector("#startMinimized");
const startupError = document.querySelector("#startup-error");
const minimizeAfterShortcut = document.querySelector("#minimizeAfterShortcut");
const minimizeAfterClip = document.querySelector("#minimizeAfterClip");

const showWeek = document.querySelector("#showWeek");
const week = document.querySelector("#calendar-week");
let weekTimer;

function updateWeek() {
  clearTimeout(weekTimer);
  week.hidden = !showWeek.checked;
  if (week.hidden) return;
  const now = new Date();
  // ISO weeks belong to the year of their Thursday. Use UTC for day arithmetic.
  const thursday = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  thursday.setUTCDate(thursday.getUTCDate() + 4 - (thursday.getUTCDay() || 7));
  const yearStart = Date.UTC(thursday.getUTCFullYear(), 0, 1);
  week.textContent = `W${1 + Math.floor((thursday - yearStart) / 604800000)}`;
  weekTimer = setTimeout(updateWeek, new Date(now).setHours(24, 0, 0, 0) - now);
}

for (const toggle of [startMinimized, minimizeAfterShortcut, minimizeAfterClip, showWeek]) {
  const key = `omni.${toggle.id}`;
  const saved = localStorage.getItem(key);
  toggle.checked = saved === null ? toggle.defaultChecked : saved === "true";
  toggle.addEventListener("change", () => {
    try {
      localStorage.setItem(key, String(toggle.checked));
    } catch (error) {
      toggle.checked = !toggle.checked;
      console.error("General preference failed", error);
      alert("Could not save setting.");
    }
  });
}
showWeek.addEventListener("change", updateWeek);
updateWeek();

async function minimizeAfter(toggle) {
  if (!native || !toggle.checked || preferences.open) return;
  try {
    await native.minimize();
  } catch (error) {
    console.error("Could not minimize Omni", error);
  }
}

async function syncStartup(change = false) {
  autostart.disabled = true;
  startupError.hidden = true;
  const requested = autostart.checked;
  try {
    if (change) {
      const action = requested ? "enable" : "disable";
      await window.__TAURI__.core.invoke(`plugin:autostart|${action}`);
    }
    autostart.checked = await window.__TAURI__.core.invoke("plugin:autostart|is_enabled");
    if (change && requested !== autostart.checked) throw new Error("Startup change not applied");
    autostart.disabled = false;
  } catch (error) {
    console.error("Windows startup setting failed", error);
    if (change) autostart.checked = !requested;
    startupError.textContent = change ? "Could not change startup." : "Startup unavailable.";
    startupError.hidden = false;
  }
}

if (native) {
  autostart.addEventListener("change", () => syncStartup(true));
} else {
  autostart.title = "Desktop only";
}

function setExpanded(expanded) {
  preview.classList.toggle("expanded", expanded);
  size.title = expanded ? "Restore" : "Maximize";
  size.setAttribute("aria-label", size.title);
}

async function hideToTray() {
  try {
    await native.hide();
  } catch (error) {
    console.error("Cannot hide Omni", error);
    alert("Could not hide Omni.");
  }
}

if (native) {
  document.body.classList.add("native");
  let pinned = true;
  const syncSize = async () => {
    const maximized = await native.isMaximized();
    setExpanded(maximized);
    const pin = !maximized && !preferences.open;
    if (pin !== pinned) {
      pinned = pin;
      try {
        await native.setAlwaysOnTop(pin);
      } catch (error) {
        pinned = undefined;
        console.error("Could not update always-on-top", error);
      }
    }
    if (pin) await fitRows();
  };
  let resizeTimer;
  window.addEventListener("resize", () => {
    syncSize();
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => rememberSize().catch(error =>
      console.error("Could not save window size", error)), 150);
  });
  preferences.addEventListener("toggle", syncSize);
  document.addEventListener("DOMContentLoaded", async () => {
    try {
      await syncSize();
    } catch (error) {
      console.error("Could not restore window size", error);
    }
    if (!startMinimized.checked) {
      await native.show();
      await native.setFocus();
    }
  }, { once: true });
  size.addEventListener("click", async () => {
    if (await native.isMaximized()) await native.unmaximize();
    else await native.maximize();
  });
  const minimize = document.getElementById("minimize");
  const close = document.getElementById("close");
  minimize.disabled = close.disabled = false;
  minimize.addEventListener("click", () => native.minimize());
  close.addEventListener("click", hideToTray);
} else {
  size.addEventListener("click", () => setExpanded(!preview.classList.contains("expanded")));
}

settings.addEventListener("click", async () => {
  settings.disabled = true;
  try {
    const restore = native && !(await native.isMaximized());
    if (restore) await native.maximize();
    preferences.showModal();
    if (native) syncStartup();
    if (restore) {
      preferences.addEventListener("close", () => native.unmaximize(), { once: true });
    }
  } finally {
    settings.disabled = false;
  }
});
preferences.addEventListener("close", () => settings.blur());
for (const button of preferences.querySelectorAll("#back, #close-settings")) {
  button.addEventListener("click", () => preferences.close());
}
preferences.addEventListener("mouseup", event => {
  if (event.button !== 3) return;
  event.preventDefault();
  preferences.close();
});
preferences.addEventListener("keydown", event => {
  if ((event.key === "Escape" || event.key === "BrowserBack") && !event.isComposing) {
    event.preventDefault();
    preferences.close();
  }
});

for (const button of preferences.querySelectorAll("nav button")) {
  button.addEventListener("click", () => {
    const current = preferences.querySelector('[aria-current="page"]');
    document.getElementById(current.getAttribute("aria-controls")).hidden = true;
    current.removeAttribute("aria-current");
    button.setAttribute("aria-current", "page");
    document.getElementById(button.getAttribute("aria-controls")).hidden = false;
  });
}

const approved = [
  ["Dark", "dark", "0a1a0f", "19381e", "eff5ed", "9aac9f", "53dd48", "b3d8bc22", "142b19", "43d33916"],
  ["Light", "light", "fafbf8", "e2f4dc", "102416", "56685b", "197b22", "163e2526", "edf4eb", "34d3391c"],
  ["Abyss", "dark", "071524", "10394b", "e3f4ff", "90afc4", "43e4de", "a1deff24", "10293b", "43e4de19"],
  ["Kiln", "dark", "1b1512", "492819", "fff1de", "c6a996", "ff994e", "ffc49a25", "302018", "ff994e1c"],
  ["Iris", "dark", "161327", "37254f", "f6efff", "b4a8cf", "cc9aff", "d6c0ff26", "282040", "cc9aff1a"],
  ["Porcelain", "light", "f6f6f2", "dce6fc", "16223e", "525f76", "2454c5", "264b8529", "e6ecf9", "2454c513"],
  ["Carbon", "dark", "101112", "303235", "f5f5f2", "afb0af", "e1fc54", "e2e4e620", "212326", "e1fc5415"],
  ["Cherry", "dark", "200e19", "51172d", "ffedf1", "d0a3af", "ff6686", "ffabc628", "381827", "ff66861c"],
  ["Jade", "dark", "071b18", "114535", "e6fff4", "95b9af", "61f5b5", "a1efd425", "12332c", "61f5b518"],
  ["Volt", "dark", "0b0d21", "202667", "f0f1ff", "a4aedc", "819aff", "b2beff27", "191e44", "819aff20"],
  ["Graphite", "dark", "080808", "242424", "ededed", "a3a3a3", "ffffff", "ffffff21", "191919", "ffffff12"],
  ["Ember", "dark", "140f10", "421b18", "ffefec", "bfa39f", "ff624d", "ffc0ae24", "2c1919", "ff624d1c"],
  ["Pulse", "dark", "110c20", "401449", "fceeff", "bca2ce", "fa73ef", "ecbcff26", "281635", "fa73ef1c"],
  ["Alloy", "dark", "111315", "323536", "f7f2ec", "bcb4ae", "ffb792", "f6e3d924", "242627", "ffb79219"],
  ["Onyx", "dark", "09090b", "2d0d19", "f8f2f5", "baabb3", "ff3268", "f9bcd023", "1e151b", "ff32681c"],
  ["Laser", "dark", "090910", "241647", "f5f1ff", "afa8c7", "996bff", "c7baff26", "1b162d", "996bff20"],
  ["Blueprint", "dark", "183e94", "2353ab", "f2f8ff", "bfd9ff", "fff5c5", "bbdbff55", "102e70", "ffffff18"],
  ["E-Ink", "light", "deded7", "f3f2ea", "212422", "525650", "141714", "25282349", "f7f6f0", "15181512"],
  ["Lagoon", "dark", "114343", "235953", "fff5df", "bbdacf", "ffbba4", "e7e8bb38", "153235", "ffd5ab21"],
  ["Bakelite", "light", "efaa7f", "ffda98", "331d36", "603744", "541c48", "57253e47", "ffd6ad", "611a3a18"]
];
if (!palette) {
  const saved = localStorage.getItem("omni.theme");
  const known = approved.some(([name]) => name.toLowerCase() === saved);
  if (saved && !known) console.warn("Saved theme unavailable:", saved);
  const initial = known ? saved : desktopPreview ? "laser" : "dark";
  for (const [name, ...colors] of approved) {
    const choice = document.createElement("button");
    const swatch = document.createElement("span");
    swatch.className = "swatch";
    applyPalette(colors, swatch);
    choice.append(swatch, name);
    const id = name.toLowerCase();
    choice.dataset.theme = id;
    choice.setAttribute("aria-pressed", "false");
    themes.append(choice);

    function select() {
      if (!preview.classList.contains("compact")) applyPalette(colors);
      document.documentElement.dataset.theme = id;
      themes.querySelector('[aria-pressed="true"]')?.setAttribute("aria-pressed", "false");
      choice.setAttribute("aria-pressed", "true");
    }
    if (id === initial) select();
    choice.addEventListener("click", () => {
      select();
      try {
        localStorage.setItem("omni.theme", id);
      } catch (error) {
        console.error("Theme storage failed", error);
        alert("Could not save theme.");
      }
    });
  }
}

if (desktopPreview && !new URLSearchParams(location.search).has("baseline")) {
  preferences.querySelector('nav button[aria-controls="speech"]').click();
  preferences.showModal();
}
