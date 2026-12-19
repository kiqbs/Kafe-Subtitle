# Kafe Subtitle — Dual Subtitles Addon (EN + PT-BR) for Stremio & Nuvio

> [!NOTE]
> **Educational / Study Project** — This repository was created as a **study project** to explore Node.js, TypeScript, Fastify, the Stremio/Nuvio Addon HTTP protocol, subtitle parsing/synchronization algorithms, character encoding handling, and styled `.ass` (Advanced SubStation Alpha) generation.

## Overview

**Kafe Subtitle** is a server-side Stremio and Nuvio subtitle addon that displays **two subtitle tracks simultaneously** (**English** and **Brazilian Portuguese**).

Because standard media players in Stremio and Nuvio only allow selecting a single subtitle track at a time, this addon:
1. Searches for English (`en`) and Brazilian Portuguese (`pt-br`) subtitles across modular providers (**OpenSubtitles REST API v1** and **SubDL**).
2. Ranks `(EN, PT-BR)` pairs prioritizing exact `videoHash` matches and compatible release names.
3. Performs **lazy, on-demand downloading and merging** when the user selects a track in the player.
4. Serves a single merged **`.ass`** file with distinct visual styling (**PT-BR in yellow at the bottom**, **EN in white directly above it**, with dynamic vertical margin adjustment for multi-line cues), plus a **`.srt` fallback** option.

---

## Key Features & Concepts Explored

- **Stremio / Nuvio Addon Protocol:** Implements `/manifest.json`, `/subtitles/:type/:id.json`, and `/subtitles/:type/:id/:extra.json` supporting `movie` and `series` (`idPrefixes: ['tt']`), capturing `videoHash`, `videoSize`, and `filename`.
- **Modular Provider Layer:** Decoupled `SubtitleProvider` interface with parallel queries per language (preventing language starvation on popular titles) and graceful fallback between **OpenSubtitles REST API v1** and **SubDL** (including in-memory `.zip` extraction with `fflate`).
- **Subtitle Merge Engine:**
  - Safe character encoding detection and decoding (UTF-8 with/without BOM, UTF-16, and Windows-1252 / ISO-8859-1) so Portuguese accents never break.
  - Tolerant `.srt` parser with HTML/ASS tag sanitization and internal self-overlap resolution.
  - Configurable timestamp alignment window (default `±450ms`) to snap near-simultaneous cues and eliminate visual flicker.
  - Styled **`.ass`** generator (`1920x1080`) with dynamic `MarginV` bumping when concurrent PT-BR lines wrap to 2+ lines.
  - **`.srt`** fallback generator using sweep-line interval slicing with anti-flicker filtering (`< 150ms`).
- **Lazy Delivery & LRU Caching:** Two-tier in-memory LRU cache (pair descriptors + rendered subtitle files) with in-flight promise deduplication so concurrent player requests do not trigger duplicate upstream downloads.

---

## Tech Stack

- **Runtime & Language:** Node.js 20+ & TypeScript (ESM, strict mode)
- **HTTP Server:** Fastify + `@fastify/cors` (`origin: '*'`)
- **Validation & Config:** Zod + dotenv
- **Encoding & Compression:** `chardet`, `iconv-lite`, `fflate`
- **Caching:** `lru-cache`
- **Testing:** Vitest (unit & Fastify integration tests)

---

## Project Structure

```text
src/
├── cache/          # Two-tier LRU cache with in-flight request deduplication
├── config/         # Environment variable schema & validation (Zod)
├── core/           # Encoding, SRT parser, timestamp merger, ASS & SRT generators
├── matching/       # Release token parser and (EN + PT-BR) pair ranking engine
├── providers/      # Modular provider interface, OpenSubtitles v1, SubDL, and manager
├── routes/         # /manifest.json, /subtitles, /download/:id.{ass|srt}, /health
├── types/          # Stremio protocol and internal domain types
├── app.ts          # Fastify application factory
└── server.ts       # HTTP server bootstrap & graceful shutdown
tests/              # Unit and end-to-end integration tests
```

---

## Getting Started

### 1. Prerequisites
- **Node.js 20+**
- At least one free API key from:
  - **SubDL:** https://subdl.com/panel/api
  - **OpenSubtitles:** https://www.opensubtitles.com/consumers *(optional username/password increases daily quota)*

### 2. Configure Environment Variables
Copy `.env.example` to `.env` and fill in your API key(s):

```bash
cp .env.example .env
```

```env
PORT=7000
HOST=0.0.0.0
SUBDL_API_KEY=your_subdl_api_key
OPENSUBTITLES_API_KEY=your_opensubtitles_api_key
```

### 3. Install & Run

```bash
npm install
npm run dev
```

Verify the server is running:
- Health check: `http://127.0.0.1:7000/health`
- Addon manifest: `http://127.0.0.1:7000/manifest.json`

### 4. Add to Stremio / Nuvio
1. Open **Stremio** → **Addons** → **+ Add Addon**.
2. Paste `http://127.0.0.1:7000/manifest.json` and click **Install**.
3. Play any movie or TV episode, open the **Subtitles** menu, and look under **Portuguese (Brazil)** (`pob`) to select one of the **Kafe Subtitle** tracks (the first 3 are styled `.ass` ranked pairs, and the 4th is the `.srt` fallback).

> **Tip for TV / Mobile devices:** `127.0.0.1` only works on the same machine. To access from other devices on your network or remotely, set `PUBLIC_URL` in `.env` to your LAN IP or deployed HTTPS domain.

---

## Scripts

| Command | Description |
| :--- | :--- |
| `npm run dev` | Start development server with hot-reload (`tsx watch`) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm start` | Run compiled production build |
| `npm test` | Run all unit and integration tests (Vitest) |
| `npm run typecheck` | Run strict TypeScript type checking (`tsc --noEmit`) |

---

## Docker

```bash
docker build -t kafe-subtitle .
docker run -p 7000:7000 --env-file .env kafe-subtitle
```

---

## Disclaimer

This project is intended solely for **learning and personal study purposes**. It does not host or distribute any copyrighted media or subtitle files; it acts purely as an on-the-fly subtitle formatting proxy using official third-party subtitle APIs with user-supplied API keys.
