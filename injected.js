(() => {
  const ORIGIN_TAG = "SKIPIT_TIMEDTEXT";

  function parseTimedText(bodyText) {
    const text = String(bodyText || "").trim();
    if (!text) return [];

    // JSON3 timedtext
    if (text.startsWith("{")) {
      try {
        const obj = JSON.parse(text);
        const events = Array.isArray(obj?.events) ? obj.events : [];
        const segments = [];
        for (const ev of events) {
          const startMs = Number(ev?.tStartMs ?? ev?.tStartMs === 0 ? ev.tStartMs : NaN);
          const durMs = Number(ev?.dDurationMs ?? NaN);
          if (!Number.isFinite(startMs) || !Number.isFinite(durMs)) continue;
          const segs = Array.isArray(ev?.segs) ? ev.segs : [];
          const joined = segs
            .map((s) => s?.utf8)
            .filter(Boolean)
            .join("");
          const cleaned = joined.replace(/\n+/g, " ").trim();
          if (!cleaned) continue;
          segments.push({
            start: startMs / 1000,
            dur: durMs / 1000,
            text: cleaned,
          });
        }
        return segments;
      } catch {
        return [];
      }
    }

    // XML timedtext
    if (text.startsWith("<")) {
      try {
        const doc = new DOMParser().parseFromString(text, "text/xml");
        const nodes = Array.from(doc.getElementsByTagName("text"));
        const segments = [];
        for (const n of nodes) {
          const start = Number(n.getAttribute("start"));
          const dur = Number(n.getAttribute("dur"));
          const content = (n.textContent || "")
            .replace(/&#39;/g, "'")
            .replace(/&quot;/g, '"')
            .replace(/&amp;/g, "&")
            .replace(/\s+/g, " ")
            .trim();
          if (!Number.isFinite(start) || !Number.isFinite(dur) || !content) continue;
          segments.push({ start, dur, text: content });
        }
        return segments;
      } catch {
        return [];
      }
    }

    return [];
  }

  function shouldInspectUrl(url) {
    try {
      const u = new URL(url, location.href);
      return u.pathname.includes("/api/timedtext");
    } catch {
      return false;
    }
  }

  const originalFetch = window.fetch.bind(window);
  window.fetch = async (...args) => {
    const res = await originalFetch(...args);
    try {
      const url = typeof args[0] === "string" ? args[0] : args[0]?.url;
      if (url && shouldInspectUrl(url)) {
        const clone = res.clone();
        clone
          .text()
          .then((body) => {
            const segments = parseTimedText(body);
            if (segments.length) {
              window.postMessage({ source: ORIGIN_TAG, segments }, "*");
            }
          })
          .catch(() => {});
      }
    } catch {
      // ignore
    }
    return res;
  };
})();

