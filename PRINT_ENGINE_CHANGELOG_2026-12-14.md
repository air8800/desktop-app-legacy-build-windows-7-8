# Print Engine Overhaul & Hybrid Stabilization Changelog

**Date:** 2026-12-14  
**Version:** 1.1.70 (Legacy Windows 7 / 8 / 10 / 11 Desktop Build)  
**Architecture:** Hybrid Native Vector Engine (`pdf-lib` + `PDFtoPrinter.exe` primary vector + `SumatraPDF` duplex / extended-size / parallel helper)

---

## 1. Summary of What Changed (Before vs. After)

The print subsystem had accumulated ~14 overlapping JavaScript modules, 4+ bundled or duplicate executables (~98 MB in `extraResources` alone), broken Windows 7 scripts, N-up PDF bloat bugs, and disconnected screen/web metadata options.  

Instead of building and hardware-verifying a brand-new compiled C++ engine before launch, the existing print stack was cleaned up, de-bloated, and re-architected into a **clean Hybrid Engine** using the two lightweight print binaries already bundled inside `extraResources/`.

---

## 2. Files & Binaries Removed

### Redundant Binaries & Clutter Removed
| Removed Item | Previous Size / Role | Why Removed |
| :--- | :--- | :--- |
| `extraResources/PDFPrinter.exe` | 51.4 MB (Softplicity v4.1.0.63) | Never called in `printPdfNatively`; commercial tool adding ~51 MB to every installer. |
| `TotalPDFPrinter.exe` (root) | 26.6 MB | Loose unused duplicate in project root. |
| `PDFtoPrinter.exe` (root) | 12.6 MB | Duplicate copy (`extraResources/PDFtoPrinter.exe` is the actual packaged binary). |
| `2Printer_utf8.ini` | 6.1 KB | Leftover config for already-removed paid 2Printer tool. |
| `diagnose_output.txt`, `temp.ps1`, `temp_check_sizes.ps1`, `capabilities.xml`, `test_bloat.js`, `test_adobe_print.js` | Debug/temp files | Obsolete one-off print debugging scripts & logs. |

### Dead & Obsolete Electron Print Scripts Removed
| Removed File | Previous Status | Why Removed |
| :--- | :--- | :--- |
| `electron/directPrintControl.js` | Unreferenced + syntax error at line 178 | Failed `node -c`; completely unused. |
| `electron/ghostscriptPrinting.js` | Unreferenced | Dead legacy Ghostscript wrapper. |
| `electron/adobePrintHelper.js` | Unreferenced | Fragile Adobe Reader GUI `SendKeys` experiment. |
| `electron/printManager.js` | Unreferenced | Superseded by `nativePrintEngine.js`. |
| `electron/diagnose.js` | Broken | Hardcoded to removed `2Printer.exe` in an old Downloads path. |
| `electron/cpdftPrinting.js` | Legacy fallback | Hardcoded developer Downloads path (`cpdfdemo`), failed on customer PCs. |
| `electron/mupdfPrinting.js` | Legacy fallback | Relied on external unbundled `mutool.exe`. |
| `electron/silentPdfPrinting.js` | Legacy fallback | Superseded by bundled `SumatraPDF` inside `nativePrintEngine.js`. |
| `electron/pdfPrintManager.js` | Legacy fallback | External PDF reader wrapper superseded by `nativePrintEngine.js`. |
| `electron/advancedPaperSizeControl.js` | Legacy helper | Opened blocking `cmd.exe /k` pause windows & relied on Win 8+ `Set-PrintConfiguration`. |

**Remaining active backend print files (`electron/`):** `nativePrintEngine.js`, `recipeProcessor.js`, `orderIdentificationMark.js`, `paperSizeConfig.js`, `directPrint.js` (for non-PDF images/documents & real PDF test sheet creation).

---

## 3. Detailed Code Modifications ("Modified From -> To")

### A. Hybrid Dispatch, Spool Bloat Fixes & Per-Printer Parallelism (`electron/nativePrintEngine.js`)
* **PDF Bloat Fix in Multi-Page Grid (`createNupLayout`):**
  * *Modified from:* Embedding each page inside nested loops (`await newPdf.embedPages([sourcePage])`), saving uncompressed (`newPdf.save()`), and ignoring user margin choices.
  * *Modified to:* Batch-embedding all source pages once before loops (`await newPdf.embedPages(sourcePages)`), saving with `useObjectStreams: true`, aligning `36pt` outer margin + `18pt` gap + dynamic `marginFactor` (`1.0` / `0.97` / `0.92`) to match `PdfPreview`, and preventing font/image duplication bloat.
* **Copy Duplication Compression & Smart Skip (`duplicatePdfPages` & `processPdf`):**
  * *Modified from:* Uncompressed `newPdf.save()` and duplicating pages in memory even when Sumatra could handle copies natively (causing 30 MB PDF growth or odd-page duplex back-side bleed between copies).
  * *Modified to:* `newPdf.save({ useObjectStreams: true })`, and skipping in-memory copy duplication whenever `SumatraPDF` executes the job directly via native `${copies}x` copy counts.
* **Smart Hybrid Engine Routing (`printPdfNatively`):**
  * *Modified from:* Always calling `PDFtoPrinter.exe` first even for `Double` sided jobs, custom/extended paper sizes (which silently ignored duplex and defaulted sizes back to A4), or large multi-copy overflow loops.
  * *Modified to:*
    * **`PDFtoPrinter.exe` (Primary Vector):** Runs for standard single-sided jobs (`A3`, `A4`, `A5`, `Letter`, `Legal`, `Executive`) to preserve tiny vector GDI spool sizes. Its brief ~1–3s spool handoff stays serialized to prevent exit code `11` collisions, and `taskkill` only triggers during actual error-11 recovery inside the lock (no blind startup kill sweep).
    * **`SumatraPDF.exe` / `SumatraPDF-3.6.1-32.exe` (Duplex / Extended / Parallel Worker):** Automatically used whenever `printType === 'Double'` (`duplexlong`), non-standard / custom paper dimensions are requested (`paper=${widthMm}mm x ${heightMm}mm`), double-sided copies > 1, or copies exceed the 30 MB / 150-page pre-duplication guardrail — plus automatic fallback if `PDFtoPrinter.exe` fails. Each printer runs under a **per-printer lock** so 4 different printers submit in parallel with zero blocking between printers.
    * Left `monochrome` disabled in `SumatraPDF` so software doesn't force extra grayscale raster conversion; B&W vs Color stays controlled safely by dedicated Windows printer queues.
* **Custom & Extended Paper Sizes + Margins (`resizePdfToPaperSize`, `electron/paperSizeConfig.js`):**
  * *Modified from:* Hardcoded 6 sizes (`A3`, `A4`, `A5`, `Letter`, `Legal`, `Executive`), dropping custom sizes back to `A4`, ignoring `CropBox`, ignoring user margins, and failing noisily with Win 8+ `Set-PrintConfiguration` on Windows 7.
  * *Modified to:* Shared `getPaperDimensionsInPoints()` + `normalizePaperSizeKey()` supporting `A2`, `A6`, `B4`, `B5`, `Statement`, `Tabloid`, Windows Print Schema aliases (`ISOA4`, `JISB4`, etc.), and user-created custom paper dimensions (`mm` or `in`); `addCustomPaperSize` guarded so standard definitions are never overwritten; `setPrinterPaperSize` checks `Get-Command Set-PrintConfiguration` before calling; `resizePdfToPaperSize` applies `marginFactor` (`off`/`low`/`normal`) even when source PDF matches paper dimensions.

### B. Windows 7 Discovery, Live Spooler Queue Tracking, Test Print & Slips (`electron/main.js`, `electron/orderIdentificationMark.js`, `electron/directPrint.js`, `electron/preload.js`)
* **Windows 7 Compatible Printer Scan (`get-printers`):**
  * *Modified from:* Running `$results | ConvertTo-Json -Depth 3` (which fails on stock Windows 7 PowerShell 2.0 and falls back to `'Microsoft Print to PDF'`).
  * *Modified to:* PowerShell 2.0–safe Base64 tab-delimited output (`[Convert]::ToBase64String(...)`), preserving full printer names, statuses, ports, supported sizes, and color detection cleanly across Windows 7, 8, 10, and 11.
* **Live Windows Spooler Availability Tracking (`get-printer-queues`):**
  * *Added:* Cross-version WMI query (`Win32_PrintJob` + `Win32_Printer`) returning per-printer `activeJobs`, `hasError`, and `errorText` (`Offline`, `Out of Paper`, `Paper Jam`, `Cover Open`, etc.).
* **Order Slip Remote QR Download Fix (`electron/orderIdentificationMark.js`):**
  * *Modified from:* Calling global `fetch()` (undefined in Electron 22 / Node 16 main process) and hardcoding only 4 paper sizes for `SEPARATE_SLIP`.
  * *Modified to:* Importing `node-fetch` and reading slip page dimensions from `paperSizeConfig.js`.
* **Real PDF Test Print (`electron/directPrint.js` + `electron/main.js`):**
  * *Modified from:* Writing a `.txt` file (`test-pdf-*.txt`) and printing through a batch command prompt window.
  * *Modified to:* Generating a calibrated vector PDF (`PrintGet Test Print Calibration Sheet` with exact dimensions and 0.25" border box via `pdf-lib`) and routing `test-print` & `create-test-print-with-paper-size` straight through `nativePrintEngine.printPdfNatively()`.

### C. Web Metadata Fidelity, Preview-to-Paper Alignment & Queue UI (`electron/recipeProcessor.js`, `src/utils/pdfTransformations.ts`, `src/components/PdfPreview.tsx`, `src/components/PrinterConfig.tsx`, `src/components/JobList.tsx`, `src/utils/printerRouting.ts`, `src/pages/Dashboard.tsx`)
* **Web Crop & Selected Pages Fidelity (`electron/recipeProcessor.js`):**
  * *Modified from:* Ignoring `fitCropToPage` (leaving small crops floating unscaled inside blank space), ignoring `selected_pages` / `selectedPages`, and saving uncompressed.
  * *Modified to:* Scaling cropped selections cleanly to page bounds when `fitCropToPage !== false`, removing pages excluded by `selectedPages` / `selected_pages` or `excludedPages`, and saving with `useObjectStreams: true`.
* **Margin, Orientation, Custom Sizes & Page Filtering (`PdfPreview.tsx`, `JobList.tsx`, `pdfTransformations.ts`, `PrinterConfig.tsx`, `Dashboard.tsx`):**
  * *Modified from:* Preview sending `margin` and forcing `'landscape'` while `JobList` dropped `margin`, Quick Print defaulted N-up to `'portrait'`, `handlePrintFromPreview` omitted `setActivePrinterByJobId`, `selected_pages` was ignored, extended sizes like B4/B5/Tabloid crashed Preview or reverted to dummy `210x297`, and UI messages still referenced `MuPDF`.
  * *Modified to:* Both Preview and Quick Print read the same `margin` (`off` -> `1.0`, `low` -> `0.97`, `normal` -> `0.92`), N-up side-by-side orientation defaults consistently to `'landscape'` unless explicitly overridden, `selected_pages` works across Background Queue / Quick Print / Preview, `handlePrintFromPreview` tracks `activePrinterByJobId`, `PrinterConfig` preserves real paper dimensions, and `JobList` polls `getPrinterQueues()` while jobs are active or recently spooled — integrating live spooler busy & error states into multi-printer slot routing (`computeMultiPrinterQueue`, `resolveBestPrinterForJob`).

---

## 4. Pros vs. Cons of the Updated System

### Pros
* **Small vector spools preserved for standard jobs:** Fixing `createNupLayout` loop-embedding bloat + `useObjectStreams: true` eliminates huge self-inflicted PDF inflation, while `PDFtoPrinter.exe` sends lean vector GDI print streams for standard single-sided orders.
* **Duplex, extended/custom sizes, and native copies actually work:** Routing double-sided, custom sizes, and oversized copy jobs cleanly to bundled `SumatraPDF` stops silent drops and removes 30 MB memory bloat / loop bottlenecks.
* **Staggered & parallel 4-printer friendly:** `SumatraPDF` runs with per-printer parallel locks (zero global contention across 4 printers), and `PDFtoPrinter.exe` only holds its lock during brief ~1–3s handoff while all 4 physical machines print together — backed by live Windows Spooler queue monitoring and error detection (`Offline`, `Paper Jam`, `Out of Paper`).
* **Screen preview & web metadata match paper accurately:** Universal margins, `fitCropToPage` crops, `selected_pages`, booklet orientation, extended paper sizes, and separate QR order slips are all connected end-to-end.
* **~90+ MB leaner & cleaner codebase:** Removed ~51.4 MB unused `PDFPrinter.exe`, ~39.2 MB loose root EXEs, and 10 dead scripts; works cleanly on Windows 7 SP1 PS 2.0 through Windows 11.

### Cons & Known Trade-Offs (Post-Launch Roadmap)
* **Rasterization still happens on `SumatraPDF` path:** Any job routed to `SumatraPDF` (Double-sided, custom/extended paper sizes, or large overflow copy counts) is rasterized by `SumatraPDF` 3.5/3.6 at the Windows printer driver's DPI. *Mitigation:* Set shop Windows printer drivers to 300 DPI (or configure a second Windows queue defaulted to Duplex so even double-sided jobs can go through the vector path).
* **No per-job CLI tray/hardware B&W override in `PDFtoPrinter.exe`:** `PDFtoPrinter.exe` still relies on Windows printer queues for tray pinning and Grayscale ink defaults, and brief concurrency (~2s submission lock) still applies when two `PDFtoPrinter.exe` submissions start at the exact same instant.
* **Windows Spooler blind spot on physical final-page drop:** `Win32_PrintJob` confirms when Windows finished sending data and detects jams/offline errors, **but** low-end USB printers still remove jobs from the Windows spooler as soon as internal printer RAM receives the buffer (before the final sheet finishes exiting).
* **CI Release target remains `x64` (`electron-builder --win --x64`):** While the bundled 32-bit `SumatraPDF-3.6.1-32.exe` supports x86 Windows 7 PCs locally (`npm run dist:ia32`), `.github/workflows/release.yml` currently publishes x64 builds only unless an x86 target is added if needed.
* **Long-term replacement:** After launch, replacing both third-party EXEs with a compiled **native PDFium vector print helper** (`FPDF_PRINTMODE_EMF` + Win32 `DocumentProperties` / `DEVMODE`) will unlock pure vector spools *together* with programmatic duplex, tray/bin selection, copies, and driver B&W across 4 simultaneous printers.

---

## 5. Verification Checklist

* **Static & Build Checks (verify after every edit):**
  * `node -c electron/*.js` -> All Electron JS files valid syntax.
  * `npx tsc --noEmit` -> Zero TypeScript errors.
  * `npm run build` -> Clean Vite production bundle.
* **Recommended Shop Hardware Smoke Tests Before Shipping Installer:**
  1. **Vector Single-Sided + N-up:** Print a 10-page text PDF in `Normal` vs `Booklet (2-up)` to confirm tiny spool size & side-by-side layout.
  2. **Duplex (`Double`) + Multiple Copies:** Print a 3-page PDF (`2 copies`, `Double`) to confirm both sides print properly and Copy 2 starts on a fresh sheet.
  3. **Margins (`Off` vs `Normal`) & Web Crop (`fitCropToPage`):** Print calibrated PDF & cropped PDF to verify physical borders match Preview.
  4. **Windows 7 Printer Scan & Test Print:** Open Printers tab on Windows 7 and run **Test Print** to confirm physical printers appear and print the blue calibration sheet.
  5. **4-Printer Parallel & Spooler Busy Pill:** Send 4 jobs to 4 printers back-to-back and watch live queue busy pills and error alerts (`Offline` / `Paper Out`).

---

## 6. Follow-Up Stabilization Patch (2026-12-16, v1.1.77)

* **Fixed Duplicate Printing & Timeout Falls:**
  * Virtual printer detection in `nativePrintEngine.js` and `main.js` (`get-printers`) now inspects Windows **DriverName** + **PortName** (`HKLM\SYSTEM\CurrentControlSet\Control\Print\Printers`, `PORTPROMPT:`, `FILE:`, `NUL:`, `Microsoft Print To PDF`, OneNote drivers, etc.) in addition to display name, catching renamed virtual printers (such as `asim`, `toshal`, `test`).
  * Print binaries now run via `spawn` (`windowsHide: true`) with targeted PID tree termination (`taskkill /PID ... /T /F`) on timeout, and fallback to the secondary print engine is strictly skipped on virtual printers and after timeouts so one job never triggers two print runs.
* **Fast Upfront Paper-Size Routing (Win 7 through Win 11):**
  * Checks live GDI `DevModePerUser` / `Default DevMode` in Windows Registry (~50–200ms vs 15s PowerShell cold-starts) and verifies `Set-PrintConfiguration` on Windows 8+. When a driver rejects paper changes or cannot change paper size on Windows 7, the job routes directly to `SumatraPDF` once upfront using per-job `DEVMODE` (`paper=...`) instead of failing/printing on wrong paper first.
* **Background PDF Worker Queue & Read-Once Compile (`pdfCompiler.js`, `pdfWorker.js`, `pdfWorkerClient.js`):**
  * Consolidates PDF inspection, page filtering, N-up/resize layout, inline copy duplication, and order slip/ID stamping into a single read + single load + single save inside a dedicated background worker queue (Electron `UtilityProcess` / Node `worker_threads` fallback), preventing Electron Main Process freezes during printing, reprinting, and 4-printer parallel dispatches.
* **Cleared Stuck Printing Timers & Stale States (`JobList.tsx`, `Dashboard.tsx`, `whatsappBot.js`, `main.js`):**
  * Fixed stale React closures in `handlePrintFromPreview` and `confirmCancelJob` cleanup, kept `job_status: 'completed'` untouched in Supabase during reprints while showing local `Printing Now` state, and added startup/session reconciliation (`getActivePrintJobs`, `markJobPending`, `wa-jobs.json` `PRINTING` cleanup) so aborted or crashed orders never remain stuck in `Printing Now`.
