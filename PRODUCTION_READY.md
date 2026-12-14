# PrintGet Shop Manager — Production Readiness & Release Documentation

**Product:** PrintGet Shop Manager (Desktop Legacy Build for Windows 7 / 8 / 10 / 11)  
**Version:** `1.1.69`  
**Repository:** `air8800/desktop-app-legacy-build-windows-7-8` (`main` branch)  
**Runtime Stack:** Electron `22.3.27` · React 18 · TypeScript · Vite `5.4.8` · Tailwind CSS · Supabase · Baileys `@whiskeysockets/baileys` `^6.7.9`

---

## 1. System Architecture Map

### Renderer (`src/`)
| Area | Key Files | Responsibility |
|---|---|---|
| App Shell & Auth | `src/App.tsx`, `src/utils/auth.ts`, `src/utils/sessionStorage.ts` | Persistent token handling, single-flight session refresh, account switch isolation, update telemetry sync |
| Print Queue & Cards | `src/pages/Dashboard.tsx`, `src/components/JobList.tsx`, `src/components/StatsCards.tsx` | Realtime + fallback order polling, WhatsApp status alert banner, multi-printer Ready queue, Analytics modal |
| Printer & Hybrid Routing | `src/pages/Printers.tsx`, `src/components/PrinterConfig.tsx`, `src/components/PrinterList.tsx`, `src/utils/printerRouting.ts` | Paper-size & Color-role mapping (`bw`, `color`, `hybrid`), detected-hybrid confirmation, Smart Auto queue balancer |
| PDF Editor & Margin | `src/components/PdfPreview.tsx`, `src/components/PdfThumbnail.tsx`, `src/utils/pdfTransformations.ts`, `src/utils/printPreferences.ts` | Live N-up/single preview, per-PDF margin, Crop, Rotate, Scale, Clean Dark Scan (Auto + manual), universal margin store |
| WhatsApp UI | `src/pages/ConnectPage.tsx`, `src/components/Sidebar.tsx` | QR linking, Pause/Resume toggle, paired number & shared files history, Connect red-dot indicator |
| Settings | `src/pages/Settings.tsx`, `src/components/QRUploader.tsx` | Shop info, timing, payout info, business KYC, `Downloads & Margin`, locked `QR Codes` (future), Legal links |
| Cloud & Telemetry | `src/utils/supabase.ts`, `src/utils/shopUpdateTracker.ts` | Print jobs, printer/cost configs sync, Khata/dues, WhatsApp connect/shared history, update status reporting |

### Electron Main & Printing Pipeline (`electron/`)
| Module | Responsibility |
|---|---|
| `electron/main.js` | Window lifecycle, IPC handlers, Windows printer/paper-size/color-capability detection, `before-quit` safe flush, sleep/wake recovery |
| `electron/preload.js` | Secure `contextBridge` APIs (`window.electron`) |
| `electron/whatsappBot.js` | Baileys socket manager, per-account session/job isolation, one-email-to-one-number policy, ordering/merging/expiry rules, real paper-size polls |
| `electron/squirrelAutoUpdater.js` | Self-healing multi-IP GitHub Fastly downloader with Electron `net` fallback, progress events, and Squirrel `Update.exe` staging |
| `electron/downloadManager.js` | Background file downloads, pause/resume/cancel, local cache management |
| `electron/nativePrintEngine.js`, `electron/recipeProcessor.js`, `electron/orderIdentificationMark.js` | Native PDF transforms, scan cleanup, N-up layout, silent Windows printing (`MuPDF` / `PDFtoPrinter` / `SumatraPDF`), on-page/slip order marks |

### Database Migrations (`supabase/migrations/`)
- `20251006000000_add_nup_fields.sql`
- `20251006120000_add_auth_security_constraints.sql`
- `20251031000000_add_row_level_security.sql`
- `20260524000000_add_shop_coordinates.sql`
- `20260524100000_add_desktop_live.sql`
- `20261211173000_add_shop_update_tracker.sql`

---

## 2. Verified Production Safeguards

1. **WhatsApp Anti-Ban & Compliance (`electron/whatsappBot.js`, `electron/main.js`):**
   - Explicitly ignores group chats (`@g.us`) and `status@broadcast` across incoming handlers and outgoing senders.
   - Enforces at least an `800ms` typing/composing delay before sending messages, polls, or in-place edits.
   - Clean typographic symbols only (`✓`, `•`, `›`, `·`, `────────────`) and mandatory blank line above Marathi blocks (`.agents/WHATSAPP_FLOW_RULES.md`).
2. **Data & Session Safety:**
   - Strictly isolates WhatsApp auth directories and job stores per shop account (`wa-sessions/<accountKey>/`), enforces one email per WhatsApp phone number, and preserves paired credentials cleanly on app exit (`prepareForQuit()`).
   - Paid print orders cannot be deleted until printed/completed (`onlyIfPrinted: true` / `job.job_status === 'completed'`).
   - Customer-facing Settings contains **no** Web App disconnect or cloud endpoint-override controls (`WebAppConnection.tsx` and `webAppSync.ts` removed).
3. **Resilient Updates & Telemetry:**
   - Pushing to `main` runs `.github/workflows/release.yml` on `windows-latest` (Node 20), producing Squirrel x64 release artifacts (`PrintGet-Shop-Manager-Legacy-Setup-<version>.exe`, `printget-shop-manager-<version>-full.nupkg`, `RELEASES`).
   - Built-in auto-updater falls back across multiple GitHub release IPs and Electron `net` if any CDN edge times out, and reports update status back to Supabase (`shopUpdateTracker.ts`).

---

## 3. Build, Verification & Release Commands

Run from `d:\desktop-app-legacy build windows 7,8` (PowerShell 5.1):

```powershell
# 1. Syntax & TypeScript verification
node -c electron/whatsappBot.js
node -c electron/main.js
npx tsc --noEmit

# 2. Production frontend bundle check
npm run build

# 3. Local Windows x64 Squirrel installer build (output in release\squirrel-windows\, gitignored)
npx electron-builder --win --x64 --publish never

# 4. Windows 32-bit (ia32) local build if needed for legacy 32-bit Windows 7 PCs
npm run dist:ia32
```

### Standard Release Flow
1. Update `"version"` in `package.json` (strictly greater than previous shipped tag/version).
2. Run `node -c electron/whatsappBot.js`, `npx tsc --noEmit`, and `npm run build` (verify 0 errors).
3. Commit and push to `origin main`.
4. Confirm GitHub Actions workflow **Build and Publish Release** (`.github/workflows/release.yml`) completes green and publishes `.exe`, `.nupkg`, and `RELEASES` to the new GitHub Release.
5. Verify a running shop client receives the update cleanly in the sidebar updater banner and reports the new version in Supabase update telemetry.

---

## 4. Pre-Rollout Production Smoke-Test Checklist

- [ ] **Auth & Reload:** Sign in, close/reopen app, test PC sleep/wake — Dashboard loads orders cleanly without needing sign-out/sign-in.
- [ ] **WhatsApp Next-Day Continuity:** Link WhatsApp, close app cleanly, reopen — number auto-reconnects without QR re-scan; if paused or unlinked, Dashboard shows top warning (`Connect` / `Ignore`) and Sidebar shows red dot on `Connect`.
- [ ] **WhatsApp Ordering Flow:**
  - Single-size shop skips size poll and displays real default size.
  - 2–3 size shop shows exact real sizes only.
  - 4+ size shop shows top 3 + `Show More` -> second poll shows all configured sizes.
  - `wait` -> copies typed on hold -> `done` -> `CONFIRM` poll -> `Show edits` / payment link -> 2-hour follow-up merge/new/cancel all behave per `.agents/WHATSAPP_FLOW_RULES.md`.
- [ ] **Multi-Printer & Hybrid Auto Queue:**
  - Configured printers appear in `Printers -> Paper Size Config` with accurate Color Roles (`B&W Only`, `Color Only`, `Hybrid · Auto`).
  - Idle printers each spotlight 1 matching job under **Ready to Print** and **Print All Ready (N)** dispatches them in parallel.
  - Printer pill displays only printer name + `i` icon, non-clickable, with hover side detail popup.
- [ ] **Preview, Margin & Settings:**
  - `Settings -> Downloads & Margin` updates universal default margin and opens `DownloadManager`.
  - `Settings -> QR Codes` is locked; `Settings -> Web App` is absent.
  - `PdfPreview` right sidebar sections are cleanly grouped, per-PDF Margin overrides only that PDF, and range sliders show translucent blue progress fill.
- [ ] **Supabase Migrations:** Confirm all files in `supabase/migrations/` (including `20261211173000_add_shop_update_tracker.sql`) are applied on the target Supabase project.
