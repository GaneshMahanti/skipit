/* global importScripts, self */

let pyodideReady = false;
let pyodide = null;

function extBaseUrl() {
  // When the worker is created from a `blob:` URL, `self.location.origin` may be `null`.
  // content.js injects `self.__SKIPIT_EXTENSION_BASE_URL__` so we can reliably fetch extension assets.
  const injected = self.__SKIPIT_EXTENSION_BASE_URL__;
  if (typeof injected === "string" && injected) return injected.endsWith("/") ? injected : `${injected}/`;
  const origin = self?.location?.origin;
  if (typeof origin === "string" && origin) return `${origin}/`;
  return "";
}

async function initPyodide() {
  if (pyodideReady) return;

  // Local-only: pyodide runtime must be vendored under vendor/pyodide/
  const base = extBaseUrl();
  importScripts(base + "vendor/pyodide/pyodide.js");

  // loadPyodide is provided by pyodide.js
  // eslint-disable-next-line no-undef
  pyodide = await loadPyodide({
    indexURL: base + "vendor/pyodide/",
  });

  const brainUrl = base + "brain.py";
  const brainCode = await (await fetch(brainUrl)).text();
  pyodide.runPython(brainCode);
  pyodideReady = true;
}

async function handleUpdateRules(brands, triggers) {
  await initPyodide();
  // Pass arrays into python's update_memory() so it recompiles the master regexes.
  const py = `
update_memory(${JSON.stringify(brands || [])}, ${JSON.stringify(triggers || [])})
`;
  pyodide.runPython(py);
  self.postMessage({ type: "rules_updated" });
}

async function handleIsSponsor(requestId, text) {
  await initPyodide();
  const escaped = JSON.stringify(String(text ?? ""));
  const py = `
_d = score_sponsor(${escaped})
{"sponsor": bool(_d.sponsor), "score": float(_d.score), "reasons": list(_d.reasons)}
`;
  const result = pyodide.runPython(py);
  self.postMessage({ type: "result", requestId, ...result });
}

self.onmessage = (event) => {
  const msg = event?.data || {};

  if (msg.type === "update_rules") {
    handleUpdateRules(msg.brands, msg.triggers).catch((err) => {
      self.postMessage({
        type: "error",
        error: String(err?.message || err),
      });
    });
    return;
  }

  if (msg.type === "is_sponsor") {
    handleIsSponsor(msg.requestId, msg.text).catch((err) => {
      self.postMessage({
        type: "error",
        requestId: msg.requestId,
        error: String(err?.message || err),
      });
    });
  }
};

// Proactively initialize so the content script can push custom rules immediately.
initPyodide()
  .then(() => {
    self.postMessage({ type: "ready" });
  })
  .catch((err) => {
    self.postMessage({ type: "error", error: String(err?.message || err) });
  });

