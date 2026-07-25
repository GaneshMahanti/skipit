/* global chrome */

// SkipIt uses Dynamic Detection:
// - We classify transcript text at runtime (local-only, no API calls) and skip sponsor segments immediately.
// - This works on Day Zero for brand-new uploads, unlike SponsorBlock-style systems that rely on a database of timestamps.

const DEBUG = false;
const ORIGIN_TAG = "SKIPIT_TIMEDTEXT";

function log(...args) {
  if (DEBUG) console.log("[SkipIt]", ...args);
}

function getVideo() {
  return document.querySelector("video");
}

function nowSeconds() {
  const v = getVideo();
  return v ? Number(v.currentTime || 0) : 0;
}

async function incrementCounter() {
  const current = await chrome.storage.local.get(["sponsorsSkipped"]);
  const next = Number(current?.sponsorsSkipped || 0) + 1;
  await chrome.storage.local.set({ sponsorsSkipped: next });
}

// --- Transcript segment buffer (from intercepted timedtext) ---

/** @type {{start:number, dur:number, text:string}[]} */
let segments = [];

function pruneSegments(currentTime) {
  const cutoff = Math.max(0, currentTime - 10);
  segments = segments.filter((s) => s.start + s.dur >= cutoff).slice(-400);
}

function mergeIncomingSegments(incoming) {
  const byKey = new Map(segments.map((s) => [`${s.start.toFixed(3)}:${s.dur.toFixed(3)}:${s.text}`, s]));
  for (const s of incoming) {
    if (!s || typeof s.text !== "string") continue;
    const start = Number(s.start);
    const dur = Number(s.dur);
    if (!Number.isFinite(start) || !Number.isFinite(dur) || dur <= 0) continue;
    const text = s.text.replace(/\s+/g, " ").trim();
    if (!text) continue;
    const key = `${start.toFixed(3)}:${dur.toFixed(3)}:${text}`;
    if (!byKey.has(key)) byKey.set(key, { start, dur, text });
  }
  segments = Array.from(byKey.values()).sort((a, b) => a.start - b.start).slice(-600);
}

function pickUpcomingWindow(currentTime) {
  // Select the next caption segment starting at/after currentTime, or the closest one within a small window.
  const windowStart = currentTime - 0.5;
  const windowEnd = currentTime + 12;
  const upcoming = segments.filter((s) => s.start >= windowStart && s.start <= windowEnd);
  if (!upcoming.length) return null;

  const first = upcoming.sort((a, b) => a.start - b.start)[0];
  // Use a slightly larger neighborhood so we capture full sponsor sentences
  // (e.g. "thanks to NordVPN for sponsoring" often spans multiple segments).
  const neighborhood = upcoming.filter((s) => s.start >= first.start && s.start <= first.start + 18);
  const joined = neighborhood.map((s) => s.text).join(" ").replace(/\s+/g, " ").trim();
  return {
    start: first.start,
    end: Math.max(...neighborhood.map((s) => s.start + s.dur)),
    text: joined,
  };
}

function scrapeLiveCaptionsText() {
  // Fallback when timedtext interception yields nothing (captions must be enabled).
  const containers = [
    ".ytp-caption-segment",
    ".caption-window",
    ".ytp-caption-window-container",
    ".ytp-caption-window-bottom",
  ];
  for (const sel of containers) {
    const el = document.querySelector(sel);
    if (el && el.textContent) {
      const t = el.textContent.replace(/\s+/g, " ").trim();
      if (t) return t;
    }
  }
  return "";
}

// --- Python bridge (Background service worker) ---

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function sendMessage(msg) {
  return new Promise((resolve, reject) => {
    try {
      chrome.runtime.sendMessage(msg, (response) => {
        const err = chrome.runtime.lastError;
        if (err) {
          reject(new Error(err.message || String(err)));
          return;
        }
        resolve(response);
      });
    } catch (e) {
      reject(e);
    }
  });
}

async function sendMessageWithRetry(msg, attempts = 4) {
  let lastErr = null;
  for (let i = 0; i < attempts; i++) {
    try {
      return await sendMessage(msg);
    } catch (e) {
      lastErr = e;
      // Background service worker may not be started yet.
      await sleep(150 + i * 200);
    }
  }
  throw lastErr || new Error("Failed to reach background service worker");
}

async function isSponsorViaPython(text) {
  const res = await sendMessageWithRetry({ type: "is_sponsor", text });
  if (!res?.ok) throw new Error(res?.error || "Unknown background error");
  return res;
}

function isSponsorViaHeuristic(text) {
  const t = String(text || "");
  if (!t.trim()) return false;
  const brand = /\bnord\s*vpn\b/i.test(t) || /\bbetter\s*help\b/i.test(t) || /\bsurf\s*shark\b/i.test(t);
  if (!brand) return false;
  const cta = /\b(code|coupon|promo|link|description|sponsor|sponsored|offer|deal|discount)\b/i.test(t);
  return cta;
}

// --- Inject fetch hook (page world) ---

function injectScript() {
  const existing = document.getElementById("skipit-injected");
  if (existing) return;
  const s = document.createElement("script");
  s.id = "skipit-injected";
  s.src = chrome.runtime.getURL("injected.js");
  s.async = false;
  (document.head || document.documentElement).appendChild(s);
  s.onload = () => s.remove();
}

injectScript();

window.addEventListener("message", (event) => {
  if (event.source !== window) return;
  const data = event.data;
  if (!data || data.source !== ORIGIN_TAG) return;
  if (Array.isArray(data.segments)) {
    mergeIncomingSegments(data.segments);
  }
});

// --- Main loop: every 2 seconds classify upcoming transcript and skip ---

function showSponsorBypassToast(video) {
  try {
    if (!video || typeof video.getBoundingClientRect !== "function") return;
    const rect = video.getBoundingClientRect();
    if (!rect || !Number.isFinite(rect.top) || !Number.isFinite(rect.left)) return;

    const existing = document.getElementById("skipit-toast");
    if (existing) existing.remove();

    const div = document.createElement("div");
    div.id = "skipit-toast";
    div.textContent = "✨ SkipIt: Sponsor Bypassed";
    div.style.position = "absolute";
    div.style.zIndex = "2147483647";
    div.style.left = `${rect.left + window.scrollX + rect.width / 2}px`;
    div.style.top = `${rect.top + window.scrollY + 12}px`;
    div.style.transform = "translateX(-50%)";
    div.style.background = "rgba(0, 0, 0, 0.75)";
    div.style.color = "#fff";
    div.style.fontFamily = "Arial, sans-serif";
    div.style.fontSize = "14px";
    div.style.fontWeight = "600";
    div.style.padding = "8px 12px";
    div.style.borderRadius = "999px";
    div.style.boxShadow = "0 6px 20px rgba(0,0,0,0.35)";
    div.style.backdropFilter = "blur(4px)";
    div.style.pointerEvents = "none";
    div.style.opacity = "1";
    div.style.transition = "opacity 0.8s ease";

    document.body.appendChild(div);

    setTimeout(() => {
      div.style.opacity = "0";
    }, 3000);

    setTimeout(() => {
      if (div.parentNode) div.remove();
    }, 4200);
  } catch {
    // Best-effort only; never block sponsor skipping on toast failures.
  }
}

let lastSkipAt = 0;
let mainLoopStarted = false;
function startMainLoop() {
  if (mainLoopStarted) return;
  mainLoopStarted = true;

  setInterval(async () => {
    const video = getVideo();
    if (!video) return;

    const t = nowSeconds();
    pruneSegments(t);

    // Prefer timedtext-derived segments; fallback to on-screen captions.
    const windowSeg = pickUpcomingWindow(t);
    const upcomingText = windowSeg?.text || scrapeLiveCaptionsText();
    if (!upcomingText) return;

    // Avoid hammering Python if we just skipped.
    if (Date.now() - lastSkipAt < 1200) return;

    try {
      const res = await isSponsorViaPython(upcomingText);
      const sponsor = Boolean(res?.sponsor) || isSponsorViaHeuristic(upcomingText);
      if (sponsor) {
        showSponsorBypassToast(video);

        const targetEnd = windowSeg?.end;
        if (typeof targetEnd === "number" && Number.isFinite(targetEnd) && targetEnd > t + 0.25) {
          log("Sponsor detected; skipping", { from: t, to: targetEnd, score: res.score, reasons: res.reasons });
          video.currentTime = targetEnd;
          lastSkipAt = Date.now();
          await incrementCounter();
        } else {
          // If we don't have segment timing (DOM fallback), do a small skip forward.
          log("Sponsor detected (fallback); skipping forward", { from: t, score: res.score, reasons: res.reasons });
          video.currentTime = t + 15;
          lastSkipAt = Date.now();
          await incrementCounter();
        }
      }
    } catch (e) {
      // Don't silently fail in production: this is critical to user trust.
      console.warn("[SkipIt] Sponsor decision failed", e);
    }
  }, 2000);
}

function storageGet(keys) {
  return new Promise((resolve) => chrome.storage.local.get(keys, resolve));
}

function normalizeStringArray(value) {
  if (!Array.isArray(value)) return [];
  return value.filter((x) => typeof x === "string" && x.trim()).map((x) => x.trim());
}

async function bootstrap() {
  const customRulesPromise = storageGet(["customBrands", "customTriggers"]).catch(() => ({}));

  const stored = await customRulesPromise;
  const customBrands = normalizeStringArray(stored?.customBrands);
  const customTriggers = normalizeStringArray(stored?.customTriggers);

  // Update the Python-side memory before starting the main loop.
  try {
    await sendMessageWithRetry({ type: "update_rules", brands: customBrands, triggers: customTriggers });
  } catch (e) {
    log("rules update failed; starting anyway", e);
  }

  startMainLoop();
}

bootstrap().catch((e) => {
  log("bootstrap failed; not starting main loop", e);
});

