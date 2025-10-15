console.log("game.js loaded");

const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");
const exportBtn = document.getElementById("exportBtn");
const importBtn = document.getElementById("importBtn");
const fileInput = document.getElementById("fileInput");

const Session = window.SessionManager;

function renderSession(requests = []) {
  if (!window.GameLogic) return;
  if (typeof GameLogic.reset === "function") {
    GameLogic.reset();
  }
  for (const entry of requests) {
    GameLogic.addBlock(entry, {
      type: entry.method,
      url: entry.url,
      detail: entry.mimeType || entry.method,
      id: entry.id,
      summary: entry,
      resourceType: entry.resourceType,
      method: entry.method,
    });
  }
}

function handleNetworkRequest(request) {
  const stored = Session ? Session.add(request) : null;
  if (!window.GameLogic) return;
  GameLogic.addBlock(request, {
    detail: stored?.mimeType || request?.response?.content?.mimeType,
    url: stored?.url || request?.request?.url,
    id: stored?.id || request?.requestId,
    summary: stored,
    resourceType: stored?.resourceType || request?._resourceType || request?.resourceType,
    type: stored?.method || request?.request?.method,
  });
}

function handleExport() {
  if (!Session) return;
  Session.exportJSON().catch((error) => {
    console.warn("[NetRunner] Export failed", error);
    alert("Export failed: " + error.message);
  });
}

function handleImport(files) {
  if (!Session) return;
  const file = files?.[0];
  if (!file) return;
  Session.importJSON(file)
    .then((records) => {
      renderSession(records);
    })
    .catch((error) => {
      console.warn("[NetRunner] Import failed", error);
      alert("Import failed: " + error.message);
    })
    .finally(() => {
      if (fileInput) fileInput.value = "";
    });
}

if (exportBtn) {
  exportBtn.addEventListener("click", handleExport);
}

if (importBtn && fileInput) {
  importBtn.addEventListener("click", () => fileInput.click());
  fileInput.addEventListener("change", (event) => handleImport(event.target.files));
}

// Register network listeners once
if (!window.__netRunnerNetworkListener) {
  window.__netRunnerNetworkListener = handleNetworkRequest;
  chrome.devtools.network.onRequestFinished.addListener(
    window.__netRunnerNetworkListener
  );
}

if (!window.__netRunnerNavigatedListener) {
  window.__netRunnerNavigatedListener = function () {
    if (Session) Session.clear();
    renderSession([]);
  };
  chrome.devtools.network.onNavigated.addListener(
    window.__netRunnerNavigatedListener
  );
}

// Initialize canvas/game
if (window.GameLogic) {
  GameLogic.init(canvas, ctx);
}

function draw() {
  if (window.GameLogic) GameLogic.update();
  requestAnimationFrame(draw);
}
draw();
