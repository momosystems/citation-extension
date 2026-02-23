function getBerlinDateDDMMYYYY(date = new Date()) {
  const fmt = new Intl.DateTimeFormat("de-DE", {
    timeZone: "Europe/Berlin",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  });
  return fmt.format(date);
}

function formatCitationImage(imgData) {
  const accessed = getBerlinDateDDMMYYYY();
  const url = imgData.url || "";
  const credit = (imgData.credit || "").trim() || "Agentur / Fotograf";
  const description = (imgData.description || "").trim() || "Beschreibung";
  return `${credit}, ${description}, auf: ${url}, Zugriff vom ${accessed}.`;
}

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg?.type === "IMAGE_PICKED") {
    const payload = msg.payload || {};
    const citation = formatCitationImage(payload);

    chrome.storage.local.set(
      {
        lastImagePick: {
          ts: Date.now(),
          payload,
          citation,
        },
      },
      () => {
        // kleines visuelles Signal
        chrome.action.setBadgeText({ text: "✓", tabId: sender?.tab?.id }).catch(() => {});
        chrome.action.setBadgeBackgroundColor({ color: "#3ddc97" }).catch(() => {});
      }
    );

    sendResponse({ ok: true });
    return true;
  }

  if (msg?.type === "CLEAR_BADGE") {
    chrome.action.setBadgeText({ text: "", tabId: sender?.tab?.id }).catch(() => {});
    sendResponse({ ok: true });
    return true;
  }

  if (msg?.type === "PING") {
    sendResponse({ ok: true });
    return true;
  }
});