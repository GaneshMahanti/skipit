/* global chrome */

async function resetCounter() {
  await chrome.storage.local.set({ sponsorsSkipped: 0 });
  const el = document.getElementById("count");
  if (el) el.textContent = "0";
}

async function refreshCounter() {
  const items = await chrome.storage.local.get(["sponsorsSkipped"]);
  const count = Number(items?.sponsorsSkipped || 0);
  const el = document.getElementById("count");
  if (el) el.textContent = String(count);
}

document.addEventListener("DOMContentLoaded", () => {
  const btn = document.getElementById("reset");
  if (btn) btn.addEventListener("click", () => resetCounter().catch(() => {}));

  refreshCounter().catch(() => {});
});

