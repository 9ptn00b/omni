function clipKind(value) {
  const text = value.trim();
  if (/^(?:https?:\/\/|www\.)\S+$/i.test(text) &&
      URL.canParse(/^www\./i.test(text) ? `https://${text}` : text)) return "link";
  if (/^(?:[a-z]:[\\/]|\\\\|\/(?:home|usr|etc|var|tmp)\/)/i.test(text)) return "folder";
  const command = text.replace(/^(?:PS [^\r\n>]+>|[a-z]:\\[^\r\n>]*>|\$ )\s*/i, "");
  const cli = /^(?:git|cargo|rustup|npm|npx|pnpm|yarn|docker|kubectl|dotnet|pip3?|python3?|node|curl|winget|pwsh|powershell|cmd|bash|sudo|ls|cd|dir|mkdir|echo|ssh)(?:\.exe)?(?:[ \t]+[^\s=(]|$)/i;
  const cmdlet = /^(?:Get|Set|New|Remove|Start|Stop|Invoke|Test|Import|Export|Select|Write|Read|Add|Install|Update|Copy|Move|Where|ForEach|Out)-[a-z]\w*(?:\s|$)/i;
  if (cli.test(command) || cmdlet.test(command) || /^\.([\\/])\S+\.(?:exe|ps1|cmd|bat|sh)(?:\s|$)/i.test(command)) return "terminal";
  if (/^(?:select\b[^\n]+\bfrom|insert into|update \S+ set|delete from)\b/im.test(text) ||
      /^\s*(?:(?:const|let|var)\s+[\w$]+\s*[:=]|(?:pub\s+)?(?:fn|def|function)\s+\w+\s*\(|(?:if|for|while)\s*\(|(?:public|private|class|interface|struct|using|import)\s+[\w.]+[; {]|[\w.]+!?\(.*\);?|<[\w-]+[\s/>]|[{\[]\s*"[^"]+"\s*:)/m.test(text) ||
      /(?:=>|:=|===|::\w+\(|;\s*$\s*})/m.test(text) ||
      /^\s*(?:\$\w+|[\w.]+)\s*=(?!=)\s*.+(?:;|$)/m.test(text)) return "code";
  return "text";
}

function addClip({ id, text, thumbnail }) {
  const row = document.createElement("li");
  row.dataset.id = id;
  const icon = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS(icon.namespaceURI, "use");
  icon.append(use);
  const time = document.createElement("time");
  time.textContent = new Date().toTimeString().slice(0, 5);
  const value = document.createElement(text === null ? "img" : "textarea");
  function classify() {
    const kind = text === null ? "image" : clipKind(text);
    use.setAttribute("href", `#${kind}`);
    icon.setAttribute("viewBox", kind === "image" ? "0 0 20 20" : "0 0 24 24");
    icon.classList.toggle("image-icon", kind === "image");
    value.classList.toggle("code", ["code", "terminal", "folder"].includes(kind));
    value.setAttribute("aria-label", `${kind} ${time.textContent}`);
  }
  if (text === null) {
    value.className = "thumbnail";
    value.src = `data:image/png;base64,${thumbnail}`;
    value.alt = "Image";
  } else {
    value.rows = 1;
    value.wrap = "off";
    value.spellcheck = false;
    value.autocomplete = "off";
    value.value = text;
    value.addEventListener("keydown", event => {
      if (event.key === "Enter" && !event.isComposing) {
        event.preventDefault();
        value.blur();
      }
    });
    value.addEventListener("input", () => {
      text = value.value;
      classify();
    });
    value.addEventListener("blur", () => value.scrollTo(0, 0));
  }
  classify();
  row.append(icon, value, time);
  row.addEventListener("dblclick", async () => {
    value.blur();
    try {
      await window.__TAURI__.core.invoke("copy_clip", { id, text });
      if (row.isConnected) {
        time.textContent = new Date().toTimeString().slice(0, 5);
        classify();
        clips.prepend(row);
        row.scrollIntoView({ block: "nearest" });
      }
      await minimizeAfter(minimizeAfterClip);
    } catch (error) {
      console.error("Clipboard write failed", error);
      alert("Copy failed.");
    }
  });
  clips.lastElementChild.remove();
  clips.prepend(row);
}

const rowOptions = document.querySelector("#clip-rows");

function updateSlots() {
  rowOptions.querySelector(`[value="${rowCount}"]`).checked = true;
  while (clips.childElementCount > rowCount) clips.lastElementChild.remove();
  while (clips.childElementCount < rowCount) {
    const slot = document.createElement("li");
    slot.setAttribute("aria-hidden", "true");
    clips.append(slot);
  }
}

rowOptions.addEventListener("change", async event => {
  const limit = Number(event.target.value);
  try {
    if (native) await window.__TAURI__.core.invoke("set_clip_limit", { limit });
    rowCount = limit;
    localStorage.setItem("omni.clipRows", String(limit));
  } catch (error) {
    console.error("Clipboard row setting failed", error);
    alert("Could not save clipboard rows.");
  } finally {
    updateSlots();
  }
});

if (native) {
  updateSlots();
  const stream = new window.__TAURI__.core.Channel();
  stream.onmessage = addClip;
  window.__TAURI__.core.invoke("set_clip_limit", { limit: rowCount })
    .then(() => window.__TAURI__.core.invoke("watch_clips", { stream }))
    .catch(error => {
    console.error("Clipboard monitoring failed", error);
    alert("Clipboard unavailable.");
  });
} else {
  clips.append(document.querySelector("#sample-clips").content.cloneNode(true));
  updateSlots();
}

for (const clip of document.querySelectorAll("li > span, li > code")) {
  const time = clip.nextElementSibling.textContent;
  const key = `omni.preview.clip.${time}`;
  const input = document.createElement("textarea");
  input.rows = 1;
  input.wrap = "off";
  input.classList.toggle("code", clip.matches("code"));
  input.setAttribute("aria-label", `Clip ${time}`);
  input.spellcheck = false;
  input.autocomplete = "off";
  input.value = palette ? clip.textContent : sessionStorage.getItem(key) ?? clip.textContent;
  input.addEventListener("keydown", event => {
    if (event.key === "Enter" && !event.isComposing) input.blur();
  });
  input.addEventListener("change", () => sessionStorage.setItem(key, input.value));
  clip.replaceWith(input);
}

async function samplePng(svg) {
  const copy = svg.cloneNode(true);
  const styles = getComputedStyle(svg);
  copy.style.setProperty("--accent", styles.getPropertyValue("--accent"));
  copy.style.setProperty("--muted", styles.getPropertyValue("--muted"));
  copy.setAttribute("width", "50");
  copy.setAttribute("height", "20");
  const image = new Image();
  image.src = "data:image/svg+xml," + encodeURIComponent(new XMLSerializer().serializeToString(copy));
  await image.decode();
  const canvas = new OffscreenCanvas(50, 20);
  const context = canvas.getContext("2d");
  context.fillStyle = styles.backgroundColor;
  context.fillRect(0, 0, 50, 20);
  context.drawImage(image, 0, 0);
  return canvas.convertToBlob();
}

if (!native) clips.addEventListener("dblclick", async event => {
  const row = event.target.closest("li");
  if (!row || row.matches(":empty")) return;
  const input = row.querySelector("textarea");
  try {
    if (input) {
      input.blur();
      await navigator.clipboard.writeText(input.value);
    } else {
      const item = new ClipboardItem({ "image/png": samplePng(row.querySelector(".thumbnail")) });
      await navigator.clipboard.write([item]);
    }
  } catch (error) {
    console.error("Clipboard write failed", error);
    alert("Copy failed. Check clipboard permissions.");
    return;
  }
  clips.prepend(row);
  row.scrollIntoView({ block: "nearest" });
});
