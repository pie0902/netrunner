(function () {
  "use strict";

  const store = [];

  function generateId(base) {
    const seed =
      base?.requestId ||
      base?.id ||
      `${Date.now().toString(36)}-${Math.random()
        .toString(36)
        .slice(2, 8)}`;
    return seed;
  }

  function normalizeRawRequest(raw) {
    if (!raw) return null;
    const request = raw.request || raw;
    const response = raw.response || {};
    const content = response.content || {};
    const method = (request.method || raw.method || "GET").toUpperCase();
    const url = request.url || raw.url || "";
    const mimeType = content.mimeType || raw.mimeType || "";
    const size =
      typeof response.bodySize === "number"
        ? response.bodySize
        : typeof raw.size === "number"
        ? raw.size
        : typeof response.encodedDataLength === "number"
        ? response.encodedDataLength
        : null;

    return {
      id: generateId(raw),
      method,
      url,
      size,
      mimeType,
      time: typeof raw.time === "number" ? raw.time : null,
      resourceType:
        raw._resourceType ||
        raw.resourceType ||
        request.resourceType ||
        "",
      status: response.status,
      statusText: response.statusText,
      transferSize: response.transferSize,
      encodedDataLength: response.encodedDataLength,
    };
  }

  function add(raw) {
    const entry = normalizeRawRequest(raw);
    if (!entry) return null;
    store.push(entry);
    return entry;
  }

  function clear() {
    store.length = 0;
  }

  function getAll() {
    return store.slice();
  }

  function exportJSON() {
    if (!store.length) {
      console.warn("[NetRunner] No requests to export.");
    }
    const payload = JSON.stringify(store, null, 2);
    const blob = new Blob([payload], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const filename = `netrunner_session_${new Date()
      .toISOString()
      .replace(/[:.]/g, "-")}.json`;

    return new Promise((resolve, reject) => {
      chrome.downloads.download(
        {
          url,
          filename,
          saveAs: true,
        },
        (downloadId) => {
          URL.revokeObjectURL(url);
          if (chrome.runtime.lastError) {
            reject(chrome.runtime.lastError);
          } else {
            resolve(downloadId);
          }
        }
      );
    });
  }

  function importJSON(file) {
    return new Promise((resolve, reject) => {
      if (!file) {
        reject(new Error("No file provided"));
        return;
      }
      const reader = new FileReader();
      reader.onload = () => {
        try {
          const parsed = JSON.parse(reader.result || "[]");
          if (!Array.isArray(parsed)) {
            throw new Error("Invalid session format");
          }
          clear();
          for (const item of parsed) {
            const normalized = normalizeRawRequest(item);
            if (normalized) store.push(normalized);
          }
          resolve(getAll());
        } catch (error) {
          reject(error);
        }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsText(file);
    });
  }

  window.SessionManager = {
    add,
    clear,
    getAll,
    exportJSON,
    importJSON,
  };
})();
