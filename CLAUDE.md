# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build and Development

**Build the extension:**
```bash
python build_extension.py
```
This creates `dist/skipit/` — load this folder in Chrome at `chrome://extensions` (Developer mode).

**No package.json or test suite** — this is a vanilla Chrome extension with Python runtime via Pyodide.

## Architecture

SkipIt is a Chrome extension that performs **local-only sponsor detection** on YouTube using Python (Pyodide). Unlike SponsorBlock, it works on Day Zero for new uploads by analyzing transcript text in real-time.

### Core Components

| File | Purpose |
|------|---------|
| `brain.py` | Python sponsor detection logic with brand/trigger patterns, scoring algorithm |
| `background.js` | Service worker that loads Pyodide and runs `brain.py` for classification |
| `content.js` | Main content script: intercepts timedtext, runs detection loop, skips sponsors |
| `injected.js` | Fetch hook injected into page world to intercept YouTube timedtext API responses |
| `popup.html/js` | Extension popup showing sponsor skip counter |
| `py_worker.js` | Alternative worker-based Pyodide implementation (not currently used) |

### Data Flow

1. **Transcript capture**: `injected.js` hooks `window.fetch` to intercept `/api/timedtext` responses, parses JSON3/XML format, and posts segments to `content.js` via `window.postMessage`
2. **Detection loop**: `content.js` runs every 2 seconds, buffers upcoming transcript segments, and sends text to `background.js` for classification
3. **Classification**: `background.js` loads Pyodide, runs `brain.py`'s `score_sponsor()` function, returns decision with score/reasons
4. **Skipping**: If sponsor detected, `content.js` seeks video to segment end and shows toast notification

### Sponsor Detection Logic (`brain.py`)

- **Brand patterns**: Regex patterns for known sponsor brands (NordVPN, BetterHelp, etc.)
- **Trigger patterns**: Phrases like "sponsored by", "use my code", "link in description"
- **CTA tokens**: Call-to-action words (code, coupon, promo, link, etc.)
- **Scoring**: Combines brand hits, trigger hits, CTA density, and coupon-like tokens into a score ≥1.7 threshold
- **Custom rules**: Users can add custom brands/triggers via `chrome.storage.local` (`customBrands`, `customTriggers`)

### Build Process

`build_extension.py` copies only allowlisted files to `dist/skipit/`:
- Root files: `manifest.json`, `content.js`, `injected.js`, `background.js`, `brain.py`, `popup.html`, `popup.js`, `py_worker.js`, `pyscript-2026.3.1.zip`
- Vendor runtime: `vendor/` (Pyodide, PyScript)

Excludes: `_`-prefixed files, `.DS_Store`, `__pycache__`

### Extension Permissions

- `storage`, `tabs`, `scripting`
- `host_permissions`: `*://*.youtube.com/*`
- CSP allows `wasm-unsafe-eval` for Pyodide WASM

### Key Constants

- `ORIGIN_TAG = "SKIPIT_TIMEDTEXT"` — message source tag for timedtext communication
- Detection loop interval: 2000ms
- Segment buffer window: 18 seconds for full sponsor sentence capture
- Skip cooldown: 1200ms after last skip