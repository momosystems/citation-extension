// popup.js — complete file (MV3)
// Handles: page citation, image pick start, reliable-source check, clipboard copy,
// and loading last picked image citation from chrome.storage.local

const RELIABLE_SOURCES = new Set([
  "tagesschau.de",
  "zdf.de",              // ZDFheute lives under zdf.de
  "br.de",               // BR24 lives under br.de
  "sueddeutsche.de",
  "faz.net",
  "zeit.de",
  "nzz.ch",
  "pnp.de",
]);

const CRITICAL_SOURCE_CONTAINS = "innsalzach24";

function $(id) {
  return document.getElementById(id);
}

function getBerlinDateDDMMYYYY(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return fmt.format(date); // e.g. 23.02.2026
}

function normalizeHost(url) {
  try {
    const u = new URL(url);
    return u.hostname.replace(/^www\./i, "").toLowerCase();
  } catch {
    return "";
  }
}

function isReliable(host) {
  for (const d of RELIABLE_SOURCES) {
    if (host === d) return { status: "ok", match: d };
    if (host.endsWith("." + d)) return { status: "ok", match: d };
  }
  if (host.includes(CRITICAL_SOURCE_CONTAINS)) {
    return { status: "warn", match: CRITICAL_SOURCE_CONTAINS };
  }
  return { status: "unknown", match: "" };
}

function setCheckUI(url) {
  const host = normalizeHost(url);
  const res = isReliable(host);
  const box = $("sourceCheck");

  if (!host) {
    box.textContent = "Quelle: ?";
    box.style.borderColor = "rgba(255,255,255,0.10)";
    box.style.color = "var(--muted)";
    return;
  }

  if (res.status === "ok") {
    box.textContent = `✓ Verlässlich (${res.match})`;
    box.style.borderColor = "rgba(61,220,151,0.45)";
    box.style.color = "var(--green)";
    return;
  }

  if (res.status === "warn") {
    box.textContent = "⚠ Eher kritisch zu sehen";
    box.style.borderColor = "rgba(255,207,92,0.5)";
    box.style.color = "var(--yellow)";
    return;
  }

  box.textContent = `Quelle: ${host}`;
  box.style.borderColor = "rgba(255,255,255,0.10)";
  box.style.color = "var(--muted)";
}

function parseNameToLastnameFirstnameInitial(fullName) {
  const name = (fullName || "").trim().replace(/\s+/g, " ");
  if (!name) return "";

  // "Nachname, Vorname"
  if (name.includes(",")) {
    const [last, first] = name.split(",").map((s) => s.trim());
    const initial = first ? first[0].toUpperCase() + "." : "";
    return `${last}${initial ? ", " + initial : ""}`;
  }

  // "Vorname Nachname ..."
  const parts = name.split(" ").filter(Boolean);
  if (parts.length === 1) return parts[0];
  const last = parts[parts.length - 1];
  const first = parts[0];
  const initial = first ? first[0].toUpperCase() + "." : "";
  return `${last}, ${initial}`;
}

function formatCitationPage(data) {
  const accessed = getBerlinDateDDMMYYYY();
  const url = data?.url || "";
  const title = (data?.title || "").trim();
  const site = (data?.siteName || "").trim();
  const author = (data?.author || "").trim();

  // Priority 1: author found
  if (author) {
    const name = parseNameToLastnameFirstnameInitial(author);
    // Schema: Nachname, Vorname Initial., Titel, auf: URL, Zugriff vom [heutiges Datum].
    return `${name}, ${title}, auf: ${url}, Zugriff vom ${accessed}.`;
  }

  // Priority 2: fallback (no author)
  const siteClean = site || "Webseite";
  let titleClean = title;

  // Dedupe: if title equals site name, don't repeat
  if (
    titleClean &&
    siteClean &&
    titleClean.trim().toLowerCase() === siteClean.trim().toLowerCase()
  ) {
    titleClean = "";
  }

  // If title is empty after dedupe, use path/startpage fallback
  if (!titleClean) {
    try {
      const u = new URL(url);
      titleClean = u.pathname && u.pathname !== "/" ? u.pathname : "Startseite";
    } catch {
      titleClean = "Startseite";
    }
  }

  // Schema: Webseite, Titel, auf: URL, Zugriff vom [heutiges Datum].
  return `${siteClean}, ${titleClean}, auf: ${url}, Zugriff vom ${accessed}.`;
}

async function getActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  return tab;
}

async function sendToActiveTab(message) {
  const tab = await getActiveTab();
  if (!tab?.id) throw new Error("Kein aktiver Tab gefunden.");
  return chrome.tabs.sendMessage(tab.id, message);
}

function setStatus(text, kind = "info") {
  const el = $("status");
  el.textContent = text || "";
  el.style.color =
    kind === "ok"
      ? "var(--green)"
      : kind === "warn"
      ? "var(--yellow)"
      : kind === "err"
      ? "var(--red)"
      : "var(--muted)";
}

function setDebug(obj) {
  $("debug").textContent = JSON.stringify(obj, null, 2);
}

function setOutput(text) {
  $("out").value = text || "";
}

function mode() {
  return document.querySelector('input[name="mode"]:checked')?.value || "page";
}

function setModeUI() {
  const m = mode();
  $("btnPickImage").disabled = m !== "image";
  $("btnExtract").textContent = m === "image" ? "Auswahl starten" : "Extrahieren";
}

async function extractPage() {
  const res = await sendToActiveTab({ type: "EXTRACT_PAGE" });
  if (!res?.ok) throw new Error("Extraktion fehlgeschlagen.");
  return res.data;
}

async function startImagePick() {
  const res = await sendToActiveTab({ type: "START_IMAGE_PICK" });
  if (!res?.ok) throw new Error("Bild-Auswahl konnte nicht gestartet werden.");
}

async function stopImagePick() {
  try {
    await sendToActiveTab({ type: "STOP_IMAGE_PICK" });
  } catch {}
}

async function copyOutput() {
  const text = $("out").value || "";
  await navigator.clipboard.writeText(text);
  setStatus("Kopiert.", "ok");
}

async function refreshCheck() {
  const tab = await getActiveTab();
  setCheckUI(tab?.url || "");
}

async function loadLastImagePick() {
  const { lastImagePick } = await chrome.storage.local.get("lastImagePick");
  return lastImagePick || null;
}

document.addEventListener("DOMContentLoaded", async () => {
  // Mode changes
  document.querySelectorAll('input[name="mode"]').forEach((r) => {
    r.addEventListener("change", () => {
      setModeUI();
      setStatus("");
    });
  });

  // Main extract button
  $("btnExtract").addEventListener("click", async () => {
    setStatus("");
    const m = mode();

    try {
      const tab = await getActiveTab();
      setCheckUI(tab?.url || "");

      if (m === "page") {
        const data = await extractPage();
        const citation = formatCitationPage(data);
        setOutput(citation);
        setDebug({ mode: "page", extracted: data, citation });
        setStatus("Fertig.", "ok");
        return;
      }

      // Image mode: start pick flow (popup may close; result stored in background)
      await startImagePick();
      setStatus("Bild auswählen: Klick auf ein Foto im Tab (ESC zum Abbrechen).", "info");
    } catch (e) {
      setStatus(e?.message || "Fehler.", "err");
    }
  });

  // Separate button to start picking an image
  $("btnPickImage").addEventListener("click", async () => {
    setStatus("");
    try {
      await startImagePick();
      setStatus("Bild auswählen: Klick auf ein Foto im Tab (ESC zum Abbrechen).", "info");
    } catch (e) {
      setStatus(e?.message || "Fehler.", "err");
    }
  });

  // Copy button
  $("btnCopy").addEventListener("click", async () => {
    try {
      await copyOutput();
    } catch {
      setStatus("Kopieren fehlgeschlagen (Clipboard).", "err");
    }
  });

  // Refresh check button
  $("btnRefreshCheck").addEventListener("click", async () => {
    await refreshCheck();
    setStatus("Check aktualisiert.", "ok");
  });

  // Init UI
  setModeUI();
  await refreshCheck();

  // If an image citation was stored while popup was closed, load it now
  const last = await loadLastImagePick();
  if (last?.citation) {
    setOutput(last.citation);
    setDebug({ mode: "image", stored: last });
    setStatus("Letztes Foto-Zitat geladen.", "ok");

    // Optional: clear badge
    try {
      chrome.runtime.sendMessage({ type: "CLEAR_BADGE" });
    } catch {}
  }

  // If popup closes while in pick mode, try to stop it (best effort)
  window.addEventListener("unload", () => stopImagePick());
});