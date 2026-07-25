# SkipIt ⏭️ — AI-Powered YouTube Sponsor Skipper

> **Dynamic, local-only YouTube sponsor detection and automatic skipping powered by Python in WebAssembly (Pyodide).**

[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)
[![Manifest V3](https://img.shields.io/badge/Chrome%20Extension-Manifest%20V3-brightgreen.svg)](https://developer.chrome.com/docs/extensions/mv3/intro/)
[![Python](https://img.shields.io/badge/Python-Pyodide%20WASM-3776AB.svg)](https://pyodide.org/)

---

## 🌟 Overview

**SkipIt** is a Chrome extension that automatically detects and skips sponsored segments in YouTube videos in real-time.

Unlike traditional crowd-sourced solutions (such as SponsorBlock) that depend on central databases and community submissions, **SkipIt operates locally on Day Zero**. It intercepts YouTube's live transcript text, analyzes sentence structure and natural language patterns using Python running directly inside your browser via Pyodide (WebAssembly), and instantly skips sponsor reads on newly uploaded videos.

---

## ✨ Features

- 🧠 **Local Python NLP Engine**: Runs `brain.py` locally in Pyodide WASM—evaluates brand hits, call-to-action (CTA) density, promo code patterns, and trigger phrases.
- ⚡ **Day-Zero Skipping**: Works immediately on new video uploads without waiting for community tags or server API responses.
- 🔒 **100% Private & Local**: Zero network requests to third-party tracking servers. Transcripts are evaluated entirely on your device.
- ⚙️ **Custom Rules**: Supports adding custom brand patterns and sponsor trigger phrases via Chrome storage (`chrome.storage.local`).
- 📊 **Popup Dashboard**: Displays real-time counts of skipped sponsor segments.

---

## 🏗️ Architecture & Data Flow

```
┌─────────────────┐       window.postMessage       ┌─────────────────┐
│   injected.js   │ ─────────────────────────────> │   content.js    │
│ (Fetch Hook)    │                                │ (YouTube Page)  │
└─────────────────┘                                └────────┬────────┘
                                                            │ chrome.runtime.sendMessage
                                                            ▼
                                                   ┌─────────────────┐
                                                   │  background.js  │
                                                   │ (Service Worker)│
                                                   └────────┬────────┘
                                                            │ Pyodide execution
                                                            ▼
                                                   ┌─────────────────┐
                                                   │    brain.py     │
                                                   │ (NLP Engine)    │
                                                   └─────────────────┘
```

### Component Breakdown

| File | Role | Description |
|------|------|-------------|
| **[`brain.py`](brain.py)** | NLP Logic | Python scoring engine analyzing transcript text for brand patterns, trigger phrases, CTA density, and promo codes. |
| **[`content.js`](content.js)** | Content Script | Monitors YouTube video playback, buffers 18-second transcript windows every 2 seconds, requests classification, and seeks past sponsor segments. |
| **[`injected.js`](injected.js)** | Page Hook | Intercepts `window.fetch` calls to YouTube's `/api/timedtext` API to capture subtitle payloads. |
| **[`background.js`](background.js)** | Service Worker | Extension background worker hosting Pyodide WASM runtime and executing `brain.py` classification tasks. |
| **[`popup.html`](popup.html)** / **[`popup.js`](popup.js)** | UI Popup | Chrome extension popup displaying skip statistics and user configuration. |
| **[`build_extension.py`](build_extension.py)** | Packaging | Python script to bundle production-ready extension into `dist/skipit/`. |
| **[`manifest.json`](manifest.json)** | Manifest V3 | Extension permissions (`storage`, `tabs`, `scripting`), host rules (`*://*.youtube.com/*`), and CSP configuration. |

---

## 🚀 Getting Started

### Prerequisites

- **Google Chrome** (or Chromium-based browser supporting Manifest V3)
- **Python 3.8+** (for building the extension)

### 🔨 Building the Extension

1. Clone the repository:
   ```bash
   git clone https://github.com/YOUR_USERNAME/skipit.git
   cd skipit
   ```

2. Run the build script:
   ```bash
   python build_extension.py
   ```
   This generates the loadable extension inside `dist/skipit/`.

### 📦 Loading into Chrome

1. Open Chrome and navigate to `chrome://extensions`.
2. Enable **Developer mode** (toggle in the upper right corner).
3. Click **Load unpacked**.
4. Select the `dist/skipit` directory.
5. Open any YouTube video with captions available and enjoy automated sponsor skipping!

---

## ⚙️ Sponsor Detection Algorithm (`brain.py`)

The classifier calculates a composite score for transcript windows based on:
1. **Brand Mentions**: Regex pattern matching for major sponsors (NordVPN, BetterHelp, Surfshark, Factor, Raycon, etc.).
2. **Trigger Patterns**: Key phrases such as `"thanks to our sponsor"`, `"this video is sponsored by"`, `"use code"`, `"link in description"`.
3. **CTA Density**: Ratio of action tokens (`discount`, `offer`, `trial`, `promo`, `checkout`, `signup`) in sentence buffers.
4. **Promo Codes**: Detection of uppercase alphanumeric tokens matching coupon pattern formats.

Threshold score $\ge 1.7$ classifies a segment as a sponsor section.

---

## 📁 Repository Structure

```
skipit/
├── brain.py                # Python NLP & sponsor scoring logic
├── content.js              # YouTube content script & skip controller
├── injected.js             # Timedtext fetch interceptor
├── background.js           # Chrome MV3 service worker + Pyodide runner
├── popup.html              # Extension popup HTML UI
├── popup.js                # Extension popup logic
├── py_worker.js            # Alternative web-worker Pyodide runner
├── build_extension.py      # Extension packaging script
├── manifest.json           # Chrome MV3 manifest file
├── vendor/                 # Local Pyodide WASM & PyScript dependencies
└── README.md               # Project documentation
```

---

## 📄 License

This project is licensed under the [MIT License](LICENSE).
