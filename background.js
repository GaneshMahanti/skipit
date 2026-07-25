import { loadPyodide } from "./vendor/pyodide/pyodide.mjs";

let pyodide = null;
let initPromise = null;

function extUrl(path) {
  return chrome.runtime.getURL(path);
}

async function initPy() {
  if (pyodide) return pyodide;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const indexURL = extUrl("vendor/pyodide/");
      console.log("[SkipIt] Pyodide indexURL:", indexURL);

      // Validate the index URL resolves before attempting to loadPyodide.
      const probe = await fetch(extUrl("vendor/pyodide/pyodide.mjs"), { cache: "no-store" });
      if (!probe.ok) {
        throw new Error(`Failed to load ${extUrl("vendor/pyodide/pyodide.mjs")}: ${probe.status}`);
      }

      pyodide = await loadPyodide({ indexURL });

      const brainUrl = extUrl("brain.py");
      const brainResp = await fetch(brainUrl);
      if (!brainResp.ok) {
        throw new Error(`Failed to fetch brain.py: ${brainResp.status} ${brainResp.statusText}`);
      }
      const brainCode = await brainResp.text();
      pyodide.runPython(brainCode);

      return pyodide;
    } catch (err) {
      console.error("[SkipIt] Pyodide init failed:", err);
      pyodide = null;
      throw err;
    }
  })();

  return initPromise.catch((err) => {
    // Allow retry on the next request.
    initPromise = null;
    throw err;
  });
}

async function scoreSponsor(text) {
  const py = await initPy();
  const escaped = JSON.stringify(String(text ?? ""));
  const code = `
_d = score_sponsor(${escaped})
{"sponsor": bool(_d.sponsor), "score": float(_d.score), "reasons": list(_d.reasons)}
`;
  return py.runPython(code);
}

async function updateRules(brands, triggers) {
  const py = await initPy();
  const code = `update_memory(${JSON.stringify(brands || [])}, ${JSON.stringify(triggers || [])})`;
  py.runPython(code);
  return true;
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  const m = msg || {};

  if (m.type === "is_sponsor") {
    scoreSponsor(m.text)
      .then((res) => sendResponse({ ok: true, ...res }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }

  if (m.type === "update_rules") {
    updateRules(m.brands, m.triggers)
      .then(() => sendResponse({ ok: true }))
      .catch((err) => sendResponse({ ok: false, error: String(err?.message || err) }));
    return true;
  }

  return false;
});

