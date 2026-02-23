(() => {
  let pickModeActive = false;
  let overlayEl = null;

  function getMeta(name) {
    const el =
      document.querySelector(`meta[name="${CSS.escape(name)}"]`) ||
      document.querySelector(`meta[property="${CSS.escape(name)}"]`);
    return el?.getAttribute("content")?.trim() || "";
  }

  function safeText(s) {
    return (s || "").replace(/\s+/g, " ").trim();
  }

  function parseJsonLd() {
    const scripts = Array.from(document.querySelectorAll('script[type="application/ld+json"]'));
    const items = [];
    for (const s of scripts) {
      try {
        const json = JSON.parse(s.textContent);
        if (Array.isArray(json)) items.push(...json);
        else items.push(json);
      } catch (_) {}
    }
    return items;
  }

  function extractAuthorFromJsonLd(ldItems) {
    // Try: NewsArticle/Article/BlogPosting author
    const flatten = (v) => (Array.isArray(v) ? v : v ? [v] : []);
    for (const item of ldItems) {
      const graph = flatten(item["@graph"]);
      const candidates = graph.length ? graph : [item];
      for (const c of candidates) {
        const author = c?.author || c?.creator;
        const arr = flatten(author);
        for (const a of arr) {
          const name = typeof a === "string" ? a : a?.name;
          if (name && typeof name === "string") return safeText(name);
        }
      }
    }
    return "";
  }

  function extractTitle() {
    return (
      safeText(getMeta("citation_title")) ||
      safeText(getMeta("og:title")) ||
      safeText(document.title) ||
      ""
    );
  }

  function extractSiteName() {
    const fromMeta = safeText(getMeta("og:site_name")) || safeText(getMeta("application-name"));
    if (fromMeta) return fromMeta;

    // Fallback: hostname without www
    try {
      const u = new URL(location.href);
      return u.hostname.replace(/^www\./i, "");
    } catch {
      return "";
    }
  }

  function extractAuthor() {
    // Common meta patterns
    const candidates = [
      getMeta("author"),
      getMeta("article:author"),
      getMeta("parsely-author"),
      getMeta("citation_author"),
      getMeta("dc.creator"),
      getMeta("DC.creator"),
      getMeta("dc:creator")
    ]
      .map(safeText)
      .filter(Boolean);

    if (candidates.length) return candidates[0];

    // JSON-LD
    const ld = parseJsonLd();
    const ldAuthor = extractAuthorFromJsonLd(ld);
    if (ldAuthor) return ldAuthor;

    return "";
  }

  function extractPageMetadata() {
    const url = location.href;
    const title = extractTitle();
    const siteName = extractSiteName();
    const author = extractAuthor();

    return {
      url,
      title,
      siteName,
      author,
      meta: {
        ogTitle: safeText(getMeta("og:title")),
        ogSiteName: safeText(getMeta("og:site_name")),
        authorMeta: safeText(getMeta("author")),
        citationAuthor: safeText(getMeta("citation_author"))
      }
    };
  }

  function ensureOverlay() {
    if (overlayEl) return overlayEl;
    overlayEl = document.createElement("div");
    overlayEl.style.position = "fixed";
    overlayEl.style.inset = "0";
    overlayEl.style.zIndex = "2147483647";
    overlayEl.style.background = "rgba(0,0,0,0.10)";
    overlayEl.style.cursor = "crosshair";
    overlayEl.style.backdropFilter = "blur(1px)";
    overlayEl.style.pointerEvents = "none"; // WICHTIG: Klicks gehen "durch" zum Bild

    const badge = document.createElement("div");
    badge.textContent = "Bild auswählen: Klick auf ein Foto (ESC zum Abbrechen)";
    badge.style.position = "fixed";
    badge.style.top = "12px";
    badge.style.left = "12px";
    badge.style.padding = "10px 12px";
    badge.style.background = "rgba(17,24,35,0.92)";
    badge.style.color = "white";
    badge.style.border = "1px solid rgba(255,255,255,0.18)";
    badge.style.borderRadius = "12px";
    badge.style.fontFamily = "system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
    badge.style.fontSize = "13px";
    badge.style.zIndex = "2147483647";
    badge.style.pointerEvents = "auto"; // Badge bleibt "real", falls du später Buttons willst
    overlayEl.appendChild(badge);

    document.documentElement.appendChild(overlayEl);
    return overlayEl;
  }

  function findNearestCaption(img) {
    // 1) figcaption
    const fig = img.closest("figure");
    if (fig) {
      const fc = fig.querySelector("figcaption");
      if (fc) return safeText(fc.innerText);
    }
    // 2) aria-describedby
    const descId = img.getAttribute("aria-describedby");
    if (descId) {
      const el = document.getElementById(descId);
      if (el) return safeText(el.innerText);
    }
    // 3) sibling caption-ish
    const parent = img.parentElement;
    if (parent) {
      const maybe = parent.querySelector(".caption, .image-caption, .media-caption, .credit, .byline");
      if (maybe) return safeText(maybe.innerText);
    }
    return "";
  }

  function parsePhotographerOrAgency(text) {
    // Heuristics: "Foto: X", "Bild: X", "Quelle: X", "© X", "X / Y"
    const t = safeText(text);
    if (!t) return { credit: "", description: "" };

    // Split typical "credit — description" cases
    // We'll keep description as entire caption, but try to extract credit part.
    const patterns = [
      /(?:foto|bild|quelle|credit|credits)\s*:\s*([^|•—–]+)$/i,
      /©\s*([^|•—–]+)$/i
    ];

    for (const p of patterns) {
      const m = t.match(p);
      if (m?.[1]) return { credit: safeText(m[1]), description: t };
    }

    // If it contains " / " it might be "Agentur / Fotograf" or "Fotograf / Agentur"
    if (t.includes(" / ")) {
      const parts = t.split(" / ").map(safeText).filter(Boolean);
      if (parts.length >= 2) {
        // Return first two combined as credit, rest as description
        const credit = `${parts[0]} / ${parts[1]}`;
        return { credit, description: t };
      }
    }

    // Fallback: unknown credit
    return { credit: "", description: t };
  }

  function extractImageBibliography(img) {
    const url = location.href;
    const alt = safeText(img.getAttribute("alt")) || "";
    const titleAttr = safeText(img.getAttribute("title")) || "";
    const caption = findNearestCaption(img);

    // Try to find credit in caption OR alt
    const bestTextForCredit = caption || alt || titleAttr;
    const parsed = parsePhotographerOrAgency(bestTextForCredit);

    // Description priority: caption > alt > title
    const description = caption || alt || titleAttr || "Foto";

    return {
      url,
      credit: parsed.credit, // may be empty
      description,
      raw: { alt, titleAttr, caption }
    };
  }

  function stopPickMode() {
    pickModeActive = false;
    if (overlayEl) overlayEl.remove();
    overlayEl = null;
    window.removeEventListener("keydown", onKeydown, true);
    document.removeEventListener("click", onClickCapture, true);
    document.removeEventListener("mousemove", onMouseMoveCapture, true);
  }

  function onKeydown(e) {
    if (e.key === "Escape") stopPickMode();
  }

  function onMouseMoveCapture(e) {
    if (!pickModeActive) return;
    // Optional: highlight hovered image
    const el = e.target;
    if (el && el.tagName === "IMG") {
      el.style.outline = "3px solid rgba(61,220,151,0.8)";
      el.style.outlineOffset = "2px";
      // remove outline shortly for others
      setTimeout(() => {
        try {
          el.style.outline = "";
          el.style.outlineOffset = "";
        } catch {}
      }, 120);
    }
  }

  function onClickCapture(e) {
  if (!pickModeActive) return;

  // Wir wollen den Klick abfangen, aber das "echte" Element unter dem Mauszeiger ermitteln
  e.preventDefault();
  e.stopPropagation();

  const underPointer = document.elementFromPoint(e.clientX, e.clientY);

  // Nimm direkt IMG oder nächstes IMG in der Nähe
  const img =
    (underPointer && underPointer.tagName === "IMG" ? underPointer : null) ||
    (underPointer ? underPointer.closest("img") : null);

  if (!img) return;

  const data = extractImageBibliography(img);
  stopPickMode();

  // Wichtig: an background senden (der speichert in storage)
  chrome.runtime.sendMessage({ type: "IMAGE_PICKED", payload: data }, () => {
    // optional: kleines Feedback auf der Seite (hilft beim Testen)
    try {
      const toast = document.createElement("div");
      toast.textContent = "✓ Foto gespeichert — Popup öffnen zum Kopieren";
      toast.style.position = "fixed";
      toast.style.bottom = "16px";
      toast.style.left = "16px";
      toast.style.zIndex = "2147483647";
      toast.style.padding = "10px 12px";
      toast.style.borderRadius = "12px";
      toast.style.background = "rgba(17,24,35,0.92)";
      toast.style.color = "white";
      toast.style.border = "1px solid rgba(255,255,255,0.18)";
      toast.style.fontFamily = "system-ui, -apple-system, Segoe UI, Roboto, Arial, sans-serif";
      toast.style.fontSize = "13px";
      document.documentElement.appendChild(toast);
      setTimeout(() => toast.remove(), 2000);
    } catch {}
  });
}

  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg?.type === "EXTRACT_PAGE") {
      const data = extractPageMetadata();
      sendResponse({ ok: true, data });
      return true;
    }

    if (msg?.type === "START_IMAGE_PICK") {
      if (pickModeActive) {
        sendResponse({ ok: true });
        return true;
      }
      pickModeActive = true;
      ensureOverlay();
      window.addEventListener("keydown", onKeydown, true);
      document.addEventListener("click", onClickCapture, true);
      document.addEventListener("mousemove", onMouseMoveCapture, true);
      sendResponse({ ok: true });
      return true;
    }

    if (msg?.type === "STOP_IMAGE_PICK") {
      stopPickMode();
      sendResponse({ ok: true });
      return true;
    }
  });
})();