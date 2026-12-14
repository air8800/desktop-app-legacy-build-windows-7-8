# PrintGet Shop Manager — Development Progress & Handoff Guide

**Last Updated:** 2026-12-14  
**Current App Version:** `1.1.69` (`package.json`)  
**Git Branch & Head:** `main` @ `32a9809` (clean working tree, synced with `origin/main`)  
**Target Platform:** Desktop App (Windows 7 / 8 / 10 / 11 x64 via Electron 22.3.27 + Squirrel.Windows)

---

## 1. Quick Context for Continuing in a New Tab

Read these project rule files first before making edits:
- `.agents/AGENTS.md` — **Mandatory WhatsApp safety rules** (`@g.us` group chat filter, `800ms+` typing delays) and **plain-English communication rule** (no internal identifiers/code snippets in main explanations; list technical references only at the bottom in brackets).
- `.agents/WHATSAPP_FLOW_RULES.md` — Full WhatsApp ordering, merging, `wait`/`done`, `cancel`, 45-minute/2-hour expiry, and Marathi blank-line spacing rules.

> **Important Release Rule:** Always bump `"version"` in `package.json` before releasing so the Squirrel auto-updater detects and installs the new build on shop PCs.

---

## 2. Completed Milestones (`v1.1.56` – `v1.1.69`)

### A. Self-Healing Auto-Updater & Telemetry
- Multi-IP GitHub Fastly failover + Electron `net` fallback + resumable Squirrel staging (`electron/squirrelAutoUpdater.js`, `electron/main.js`, `electron/preload.js`).
- Clean percentage progress indicator without pre-download stall (`src/components/UpdateBanner.tsx`).
- Shop update telemetry tracking synced to Supabase (`src/utils/shopUpdateTracker.ts`, `supabase/migrations/20261211173000_add_shop_update_tracker.sql`).

### B. Auth & Session Stability (`src/utils/auth.ts`, `src/App.tsx`, `src/pages/Dashboard.tsx`)
- Persisted refreshed Supabase tokens cleanly (`TOKEN_REFRESHED` / `SIGNED_IN`), serialized session rehydration (`ensureValidSupabaseSession()`), removed boot race condition, and prevented stale empty RLS flashes after PC sleep/network drops.

### C. Dashboard & Print Queue Job Card UX (`v1.1.61` – `v1.1.69`)
- **Slim Dashboard Header:** Replaced oversized top KPI boxes with an inline non-clickable live summary strip (`Waiting | Done Today | Today ₹`), dedicated **Analytics** modal (`src/components/StatsCards.tsx`), and **Refresh Orders**.
- **WhatsApp Disconnected / Paused Alert:** Top warning banner on `Dashboard.tsx` with **Connect** and **Ignore** actions, plus a red alert dot on the right side of **Connect** in `src/components/Sidebar.tsx`.
- **Spacious 3-Zone Job Card (`src/components/JobList.tsx`):**
  - Top bar: clickable `Edit Needed` badge (when customer requested edits) + Date/Time + `Order No.` (without `#`), paired with `Payment Paid` + `₹Price` on a clean `184px` right rail.
  - Middle row: PDF thumbnail / download ring, filename, phone number, **non-clickable** printer assignment badge with `i`-icon hover popover (`src/utils/printerRouting.ts`), and balanced `184px` `Print Now` / active controls / `Completed` + `Printed at:` status.
  - Bottom row: 4-column specs (`Copies`, `Sides`, `Color`, `Paper`) + labeled `Preview` button + `⋮` `ActionMenu` (including manual `Mark Completed`).
  - Removed duplicate active-status badge above `Downloading... / Printing... / Cancelling...` buttons (kept only elapsed timer).

### D. Multi-Printer Routing & Hybrid Auto-Balancing (`v1.1.63`, `v1.1.67`)
- Windows printer color-capability hardware detection (`electron/main.js` -> `get-printers` inspects `PrintCapabilitiesXML` `PageOutputColor`, `Get-PrintConfiguration.Color`, and `Win32_Printer.Capabilities`).
- **Paper Size Config (`src/components/PrinterConfig.tsx`, `src/pages/Printers.tsx`):**
  - Reordered tabs to **Paper Size Config** (default) → **Cost Configuration** → **Connected Printers** (last).
  - Added detected hybrid printer confirmation banner (**Confirm Hybrid + Turn Auto ON**, **Color Only**, **B&W Only**) and per-size Color Role selectors (`B&W Only`, `Color Only`, `Hybrid · Auto`, `Hybrid · Color 1st`, `Hybrid · B&W 1st`).
- **Parallel Ready-to-Print Queue & Smart Auto Algorithm (`src/utils/printerRouting.ts`):**
  - Promotes 1 compatible waiting job per idle configured printer (`Ready to Print (N)` + **Print All Ready (N)** button).
  - Dedicated B&W and Color printers claim matching jobs first; confirmed **Hybrid** printers in **Auto** mode choose between Color and B&W dynamically using order value/revenue, queue wait per printer, and large-PDF (`>= 20` pages or `>= 50s`) bottleneck relief.

### E. PDF Preview, Margin, & Settings Hardening (`v1.1.64`, `v1.1.69`)
- **Settings Cleanup (`src/pages/Settings.tsx`):**
  - Removed **Web App** tab and deleted `WebAppConnection.tsx` / `webAppSync.ts` so shop owners cannot override endpoints or disconnect from cloud sync.
  - Locked **QR Codes** tab with a lock icon and placeholder notice for future release.
  - Added **Downloads & Margin** tab (`src/utils/printPreferences.ts`) holding the universal default Margin (`Off` / `Low` / `Normal`) and **Open Downloads** (`DownloadManager`), removing both clutter buttons from the `JobList` header.
- **Organized PDF Preview (`src/components/PdfPreview.tsx`, `src/index.css`):**
  - Reorganized right sidebar into 4 clear cards: **Print Setup**, **Layout & Margin** (including per-PDF **Margin** override), **Page Adjustments** (scope toggle, `Clear All Edits`, Content Scale, Crop, Position Reset, Rotation), and **Image Cleanup** (`Clean Dark Scan` Auto switch + presets + strength slider).
  - Styled `.pg-slider` range inputs with a translucent blue filled progress track (`--slider-pct`).

### F. WhatsApp Bot Persistence & Real Shop Paper Sizes (`v1.1.64` – `v1.1.65`)
- **Next-Day Persistence (`electron/whatsappBot.js`, `electron/main.js`, `electron/preload.js`):**
  - Fixed cold-start reconnect when switching from `'local'` to `<accountKey>` in `setShopConfig()`, added `ensureConnected()` on startup/online/Windows `powerMonitor` `resume`, added `prepareForQuit()` on `before-quit` so credentials and orders save cleanly overnight without logging out.
- **Real Paper Sizes & `Show More` Pagination (`electron/whatsappBot.js`, `Dashboard.tsx`, `Printers.tsx`):**
  - Syncs real configured printer paper sizes from `Dashboard`, `Printers`, `wa-shop-config.json`, and Supabase `printer_configs` into `whatsappBot`.
  - If shop offers `1` size: skips size poll and displays that size as default. If `2–3` sizes: shows those exact options. If `4+` sizes: Poll 1 shows top `3` + 4th option **Show More** (`और साइज देखें`), which opens Poll 2 with all real offered sizes.
  - Audited all polls for clean typographic symbols, Marathi `\n\n` spacing, and fixed Hindi micro-page poll options (`4 पेज`, `6 पेज`, `9 पेज`).

---

## 3. Recent Commit Log

| Commit | Version | Summary |
|---|---|---|
| `32a9809` | `1.1.69` | Non-clickable Dashboard summary strip, Downloads & Margin moved to Settings, per-PDF Margin & organized sections in Preview, translucent blue sliders |
| `33be6fa` | `1.1.68` | Non-clickable printer badge guard on job cards |
| `a07c5a2` | `1.1.67` | Compact printer pill with `i` icon and hover detail popover |
| `de4f393` | `1.1.66` | Tightened job card right column to balanced `184px` width |
| `f92d438` | `1.1.65` | Real shop paper sizes in WhatsApp polls with Show More pagination + poll audit fixes |
| `b67177d` | `1.1.64` | Removed Web App tab, locked QR Codes, Connect red dot & Dashboard warning, next-day WhatsApp reconnect |
| `237108d` | `1.1.63` | Multi-printer Ready slots, Hybrid Auto algorithm, Color Config UI, card alignment fixes |

---

## 4. Recommended Next Steps for the New Tab

1. **Publish / Verify `v1.1.69` Release:** Verify GitHub Actions workflow (`.github/workflows/release.yml`) built and attached `PrintGet-Shop-Manager-Legacy-Setup-1.1.69.exe`, `.nupkg`, and `RELEASES` on GitHub Releases (or build locally if publishing manually).
2. **Real-Shop End-to-End Smoke Test on `v1.1.69`:**
   - Test **multi-printer parallel queue** with real B&W A4, Color, Hybrid Auto, and A5 printers connected.
   - Test **WhatsApp bot** with a shop offering 1 size, 2–3 sizes, and 4+ sizes (`Show More` -> second poll), plus overnight close/reopen reconnect.
   - Test **PDF Preview** (`Margin` Off/Low/Normal, `Clean Dark Scan` Auto, `.pg-slider` fill, `Edit Needed` flow).
3. **Database / Telemetry Check:** Confirm `supabase/migrations/20261211173000_add_shop_update_tracker.sql` is applied in production Supabase so shop version telemetry is live.
