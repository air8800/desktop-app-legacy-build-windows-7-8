const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { exec, execFile, spawn } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);
const execFilePromise = util.promisify(execFile);
const { PDFDocument } = require('pdf-lib');
const pdfWorkerClient = require('./pdfWorkerClient');
const { createStandaloneSlipPdfBytes } = require('./orderIdentificationMark');
const {
  TEMP_DIR,
  PAPER_SIZES,
  resolveMarginFactor,
  compilePrintPdf,
  processPdf,
  createNupLayout,
  resizePdfToPaperSize,
} = require('./pdfCompiler');
const {
  normalizePaperSizeKey,
  getPaperDimensionsInPoints,
  getCustomPaperSizes,
} = require('./paperSizeConfig');

if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

// ============================================================================
// OS & PRINT BINARY HELPERS
// ============================================================================

const isWindows7OrOlder = () => {
  if (process.platform !== 'win32') return false;
  const parts = String(os.release() || '').split('.').map(Number);
  const major = parts[0] || 0;
  const minor = parts[1] || 0;
  return major < 6 || (major === 6 && minor <= 1);
};

// Automatically selects the correct SumatraPDF binary for the OS architecture:
//   - 64-bit Windows -> SumatraPDF.exe
//   - 32-bit Windows -> SumatraPDF-3.6.1-32.exe
const getSumatraPath = (isDev) => {
  const is32bit = process.arch === 'ia32';
  const sumatraExe = is32bit ? 'SumatraPDF-3.6.1-32.exe' : 'SumatraPDF.exe';
  console.log(`🔍 [SumatraPDF] OS arch: ${process.arch} → using: ${sumatraExe}`);

  const base = isDev
    ? path.join(__dirname, '..', 'extraResources')
    : path.join(process.resourcesPath, 'extraResources');

  return path.join(base, sumatraExe);
};

const isSumatraAvailable = (isDev) => {
  return fs.existsSync(getSumatraPath(isDev));
};

const getPDFtoPrinterPath = (isDev) => {
  if (isDev) {
    return path.join(__dirname, '..', 'extraResources', 'PDFtoPrinter.exe');
  }
  return path.join(process.resourcesPath, 'extraResources', 'PDFtoPrinter.exe');
};

const isPDFtoPrinterAvailable = (isDev) => {
  return fs.existsSync(getPDFtoPrinterPath(isDev));
};

// ============================================================================
// PRINT JOB LOCKING
// - PDFtoPrinter.exe uses a single-instance wrapper mutex internally, so only
//   its brief handoff to the Windows Spooler is serialized globally.
// - SumatraPDF runs independently per process, so each printer gets its own
//   per-printer queue lock -> 4 different printers submit concurrently.
// ============================================================================
let pdfToPrinterLockPromise = Promise.resolve();
const sumatraPrinterLocks = new Map();
let activePrintCount = 0;

const getActivePrintCount = () => activePrintCount;

const acquirePrintLock = () => {
  let releaseLock;
  const previousLock = pdfToPrinterLockPromise;
  pdfToPrinterLockPromise = new Promise(resolve => {
    releaseLock = resolve;
  });
  return {
    waitForTurn: previousLock,
    release: releaseLock
  };
};

const acquirePrinterLock = (printerName) => {
  const key = String(printerName || '__default__').toLowerCase();
  let releaseLock;
  const previousLock = sumatraPrinterLocks.get(key) || Promise.resolve();
  const nextLock = new Promise(resolve => {
    releaseLock = resolve;
  });
  sumatraPrinterLocks.set(key, nextLock);
  return {
    waitForTurn: previousLock,
    release: () => {
      releaseLock();
      if (sumatraPrinterLocks.get(key) === nextLock) {
        sumatraPrinterLocks.delete(key);
      }
    }
  };
};

/**
 * Kill stale PDFtoPrinter.exe only when recovering from exit code 11 inside the lock.
 */
const killStalePDFtoPrinter = async () => {
  try {
    await execPromise('taskkill /IM PDFtoPrinter.exe /F 2>nul', { timeout: 5000 });
    console.log('🔪 Cleared stuck PDFtoPrinter process on retry');
    await new Promise(resolve => setTimeout(resolve, 600));
  } catch {
    // No process to kill
  }
};

/**
 * Spawns a print binary directly without shell wrapping and kills its specific PID
 * tree cleanly on timeout so orphaned GUI helpers never keep handles open or hang.
 */
const runPrintBinary = (binaryPath, args, timeoutMs = 120000) => {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timedOut = false;
    let stdout = '';
    let stderr = '';

    const child = spawn(binaryPath, args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    if (child.stdout) {
      child.stdout.on('data', (chunk) => {
        if (stdout.length < 4096) stdout += String(chunk);
      });
    }
    if (child.stderr) {
      child.stderr.on('data', (chunk) => {
        if (stderr.length < 4096) stderr += String(chunk);
      });
    }

    const timer = setTimeout(() => {
      if (settled) return;
      timedOut = true;
      if (child.pid) {
        exec(`taskkill /PID ${child.pid} /T /F 2>nul`, { timeout: 5000 }, () => {});
      } else {
        try { child.kill('SIGKILL'); } catch {}
      }
    }, timeoutMs);

    child.on('error', (spawnErr) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      spawnErr.timedOut = false;
      spawnErr.code = spawnErr.code || -1;
      reject(spawnErr);
    });

    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (timedOut) {
        const timeoutErr = new Error(`Print binary timed out after ${Math.round(timeoutMs / 1000)}s`);
        timeoutErr.timedOut = true;
        timeoutErr.code = code;
        timeoutErr.stdout = stdout;
        timeoutErr.stderr = stderr;
        reject(timeoutErr);
        return;
      }
      if (code === 0) {
        resolve({ code: 0, stdout, stderr });
      } else {
        const isKilledOrBlocked = code === null || code < 0 || code >= 0xC0000000;
        const exitErr = new Error(
          isKilledOrBlocked
            ? `Windows Security or Antivirus may have blocked the print helper (${path.basename(binaryPath)}) before it could finish (exit=${code ?? 'killed'}). Please temporarily pause antivirus or add an exclusion for PrintGet, then tap Reprint.`
            : `Print binary exited with code ${code}${stderr ? `: ${stderr.trim()}` : ''}`
        );
        exitErr.timedOut = false;
        exitErr.code = code;
        exitErr.isAntivirusBlocked = isKilledOrBlocked;
        exitErr.stdout = stdout;
        exitErr.stderr = stderr;
        reject(exitErr);
      }
    });
  });
};

// ============================================================================
// VIRTUAL PRINTER & DRIVER / DEVMODE DETECTION
// Checks DriverName + PortName + Name so renamed virtual printers like
// "asim" (Microsoft Print To PDF on PORTPROMPT:) or "toshal" (OneNote on nul:)
// are always identified accurately without slow PowerShell calls.
// ============================================================================
const VIRTUAL_PRINTER_KEYWORDS = [
  'pdf', 'xps', 'fax', 'onenote', 'microsoft print', 'microsoft xps',
  'microsoft virtual print', 'foxit', 'cutepdf', 'dopdf', 'bullzip',
  'nitro', 'primopdf', 'pdf24', 'pdfcreator', 'adobe pdf', 'send to',
  'print to', 'win2pdf', 'pdf-xchange', 'evernote', 'snagit', 'ghostscript',
  'image writer', 'shared fax'
];

const VIRTUAL_PORT_MARKERS = [
  'PORTPROMPT', 'FILE', 'NUL', 'XPSPORT', 'SHRFAX', 'FOXIT', 'PDFFILE',
  'PDFCMON', 'PXCL', 'CUTEPDF', 'DOPDF', 'BULLZIP', 'PDF:', 'ONENOTE',
  'EVERNOTE', 'WIN2PDF', 'SEND TO'
];

const PHYSICAL_PORT_PREFIXES = [
  'USB', 'LPT', 'COM', 'WSD-', 'IP_', 'IP ', 'TCP', 'DOT4_', 'HPLJ', 'CNBJNP', 'BRN', 'EP'
];

const isVirtualPort = (portName) => {
  if (!portName || typeof portName !== 'string') return false;
  const up = portName.toUpperCase().trim();
  if (!up) return false;
  if (/^TS\d+/i.test(up)) return true; // RDP redirected printer port
  if (up === 'FILE:' || up === 'FILE' || up === 'NUL:' || up === 'NUL') return true;
  if (VIRTUAL_PORT_MARKERS.some((m) => up.includes(m))) return true;
  return false;
};

const isPhysicalPort = (portName) => {
  if (!portName || typeof portName !== 'string') return false;
  const up = portName.toUpperCase().trim();
  if (!up) return false;
  if (up.startsWith('\\\\')) return true;
  if (/^\d{1,3}(\.\d{1,3}){3}/.test(up)) return true;
  return PHYSICAL_PORT_PREFIXES.some((p) => up.startsWith(p));
};

const isVirtualDriverName = (driverName) => {
  const lower = String(driverName || '').toLowerCase();
  if (!lower) return false;
  return VIRTUAL_PRINTER_KEYWORDS.some((kw) => lower.includes(kw));
};

const isVirtualPrinterName = (printerName) => {
  const lower = String(printerName || '').toLowerCase();
  if (!lower) return false;
  return VIRTUAL_PRINTER_KEYWORDS.some((kw) => lower.includes(kw));
};

const isVirtualPrinter = (printerName, driverName = '', portName = '') => {
  // Software port or software driver is virtual even when the shop renamed the queue
  // ("asim" on PORTPROMPT:, "toshal" on nul:).
  if (isVirtualPort(portName) || isVirtualDriverName(driverName)) return true;
  // A physical port is a real printer. The custom display name must not reclassify it.
  if (isPhysicalPort(portName)) return false;
  // No port and no driver yet: only then fall back to the queue name.
  if (!String(portName || '').trim() && !String(driverName || '').trim()) {
    return isVirtualPrinterName(printerName);
  }
  return false;
};

// In-memory cache populated by main.js get-printers + live reg queries
const printerMetadataCache = new Map(); // lowerName -> { name, driverName, portName, isVirtual, defaultPaperCode, updatedAt }
const canSetPrintConfigCache = new Map(); // lowerName -> boolean

const setPrinterMetadataCache = (printers = []) => {
  if (!Array.isArray(printers)) return;
  const now = Date.now();
  for (const p of printers) {
    if (!p || !p.name) continue;
    const key = String(p.name).toLowerCase();
    const existing = printerMetadataCache.get(key) || {};
    const driverName = p.driverName || existing.driverName || '';
    const portName = p.portName || existing.portName || '';
    const virtualFlag =
      typeof p.isVirtual === 'boolean'
        ? p.isVirtual
        : isVirtualPrinter(p.name, driverName, portName);
    printerMetadataCache.set(key, {
      name: p.name,
      driverName,
      portName,
      isVirtual: virtualFlag,
      defaultPaperCode: p.defaultPaperCode ?? existing.defaultPaperCode ?? null,
      updatedAt: now
    });
  }
};

/**
 * Fast (~50-200ms) Windows Registry inspection for printer driver, port, and GDI DEVMODE paper size.
 * Works identically on Windows 7, 8, 10, and 11 without launching PowerShell.
 */
const readPrinterRegistryInfo = async (printerName) => {
  if (process.platform !== 'win32' || !printerName) {
    return { driverName: '', portName: '', defaultPaperCode: null, userPaperCode: null, effectivePaperCode: null };
  }

  let driverName = '';
  let portName = '';
  let defaultPaperCode = null;
  let userPaperCode = null;

  const parseDevModePaperCode = (hexStr) => {
    if (!hexStr || hexStr.length < 168) return null;
    try {
      const buf = Buffer.from(hexStr, 'hex');
      const code = buf.readInt16LE(78); // DEVMODEW.dmPaperSize offset
      return code > 0 ? code : null;
    } catch {
      return null;
    }
  };

  const safeRegQuery = async (args) => {
    try {
      const { stdout } = await execFilePromise('reg', args, {
        encoding: 'utf8',
        timeout: 3000,
        windowsHide: true
      });
      return stdout || '';
    } catch {
      return '';
    }
  };

  const [hklmOut, hkcuOut] = await Promise.all([
    safeRegQuery(['query', `HKLM\\SYSTEM\\CurrentControlSet\\Control\\Print\\Printers\\${printerName}`]),
    safeRegQuery(['query', 'HKCU\\Printers\\DevModePerUser', '/v', printerName])
  ]);

  if (hklmOut) {
    const dmMatch = hklmOut.match(/^\s*Printer Driver\s+REG_SZ\s+(.+)$/m);
    const portMatch = hklmOut.match(/^\s*Port\s+REG_SZ\s+(.+)$/m);
    const devModeMatch = hklmOut.match(/^\s*Default DevMode\s+REG_BINARY\s+([0-9A-Fa-f]+)$/m);
    if (dmMatch) driverName = dmMatch[1].trim();
    if (portMatch) portName = portMatch[1].trim();
    if (devModeMatch) defaultPaperCode = parseDevModePaperCode(devModeMatch[1]);
  }

  if (hkcuOut) {
    const userMatch = hkcuOut.match(/^\s*[^\r\n]+\s+REG_BINARY\s+([0-9A-Fa-f]+)$/m);
    if (userMatch) userPaperCode = parseDevModePaperCode(userMatch[1]);
  }

  const effectivePaperCode = userPaperCode ?? defaultPaperCode ?? null;
  return { driverName, portName, defaultPaperCode, userPaperCode, effectivePaperCode };
};

const queryPrinterWmiFallback = async (printerName) => {
  if (process.platform !== 'win32' || !printerName) return null;
  try {
    const escaped = String(printerName).replace(/\\/g, '\\\\').replace(/'/g, "\\'");
    const psScript = `
$tab = [char]9
function ToB64([string]$s) { if ([string]::IsNullOrEmpty($s)) { return "" }; return [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($s)) }
$p = Get-WmiObject -Class Win32_Printer -Filter "Name='${escaped}'" -ErrorAction SilentlyContinue
$c = Get-WmiObject -Class Win32_PrinterConfiguration -Filter "Name='${escaped}'" -ErrorAction SilentlyContinue
$drv = if ($p) { [string]$p.DriverName } else { "" }
$prt = if ($p) { [string]$p.PortName } else { "" }
$pw = if ($c) { [int]$c.PaperWidth } else { 0 }
$pl = if ($c) { [int]$c.PaperLength } else { 0 }
$psName = if ($c) { [string]$c.PaperSize } else { "" }
Write-Output ("WMIINFO" + $tab + (ToB64 $drv) + $tab + (ToB64 $prt) + $tab + $pw + $tab + $pl + $tab + (ToB64 $psName))
`;
    const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
    const { stdout } = await execPromise(
      `powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encoded}`,
      { timeout: 15000 }
    );
    const line = String(stdout || '').split(/\r?\n/).find((l) => l.startsWith('WMIINFO\t'));
    if (!line) return null;
    const parts = line.split('\t');
    const fromB64 = (s) => (s ? Buffer.from(s, 'base64').toString('utf8') : '');
    const driverName = fromB64(parts[1]);
    const portName = fromB64(parts[2]);
    const paperWidthMm = Number(parts[3] || 0) / 10;
    const paperLengthMm = Number(parts[4] || 0) / 10;
    const paperSizeLabel = fromB64(parts[5]);

    let paperCode = null;
    if (paperWidthMm > 0 && paperLengthMm > 0) {
      if (Math.abs(paperWidthMm - 210) <= 3 && Math.abs(paperLengthMm - 297) <= 3) paperCode = 9; // A4
      else if (Math.abs(paperWidthMm - 215.9) <= 3 && Math.abs(paperLengthMm - 279.4) <= 3) paperCode = 1; // Letter
      else if (Math.abs(paperWidthMm - 215.9) <= 3 && Math.abs(paperLengthMm - 355.6) <= 3) paperCode = 5; // Legal
      else if (Math.abs(paperWidthMm - 297) <= 4 && Math.abs(paperLengthMm - 420) <= 4) paperCode = 8; // A3
      else if (Math.abs(paperWidthMm - 148) <= 3 && Math.abs(paperLengthMm - 210) <= 3) paperCode = 11; // A5
      else if (Math.abs(paperWidthMm - 184.15) <= 4 && Math.abs(paperLengthMm - 266.7) <= 4) paperCode = 7; // Executive
    }
    return { driverName, portName, defaultPaperCode: paperCode, paperSizeLabel };
  } catch {
    return null;
  }
};

const getPrinterRuntimeInfo = async (printerName) => {
  const key = String(printerName || '').toLowerCase();
  const cached = printerMetadataCache.get(key) || {};
  const regInfo = await readPrinterRegistryInfo(printerName);

  let driverName = regInfo.driverName || cached.driverName || '';
  let portName = regInfo.portName || cached.portName || '';
  let effectivePaperCode = regInfo.effectivePaperCode ?? cached.defaultPaperCode ?? null;
  let userPaperCode = regInfo.userPaperCode ?? null;

  // Rare fallback: per-user UWP/network printer missing both HKLM reg and startup cache
  if ((!driverName && !portName && !cached.driverName && !cached.portName) || (effectivePaperCode == null && isWindows7OrOlder())) {
    const wmi = await queryPrinterWmiFallback(printerName);
    if (wmi) {
      driverName = driverName || wmi.driverName || '';
      portName = portName || wmi.portName || '';
      if (effectivePaperCode == null) effectivePaperCode = wmi.defaultPaperCode;
    }
  }

  const virtualFlag =
    Boolean(cached.isVirtual && isPhysicalPort(portName) === false) ||
    isVirtualPrinter(printerName, driverName, portName);

  const info = {
    name: printerName,
    driverName,
    portName,
    isVirtual: virtualFlag,
    supportsColor: typeof cached.supportsColor === 'boolean' ? cached.supportsColor : undefined,
    defaultPaperCode: regInfo.defaultPaperCode ?? cached.defaultPaperCode ?? null,
    userPaperCode,
    effectivePaperCode,
    updatedAt: Date.now()
  };
  printerMetadataCache.set(key, info);
  return info;
};

/**
 * Ensures Windows printer driver's paper size matches dimInfo BEFORE choosing engine.
 * - Avoids running Set-PrintConfiguration when GDI DEVMODE already matches (0 ms overhead).
 * - Detects Windows 7 (no Set-PrintConfiguration) or Access Denied (Microsoft Print To PDF)
 *   or user DEVMODE override mismatches upfront so caller routes directly to SumatraPDF once.
 */
const ensurePrinterPaperSize = async (printerName, dimInfo, runtimeInfo) => {
  const targetCode = dimInfo?.windowsCode;
  if (!targetCode || !dimInfo?.isPdfToPrinterStandardSize) {
    return { applied: false, paperMatchesTarget: false, reason: 'extended-or-custom-size' };
  }

  const key = String(printerName || '').toLowerCase();
  const currentCode = runtimeInfo?.effectivePaperCode ?? null;

  // Fast path: GDI DEVMODE already matches target paper code!
  if (currentCode === targetCode) {
    return { applied: true, paperMatchesTarget: true, reason: 'driver-already-matches' };
  }

  // Windows 7 / Server 2008 R2 does not have PrintManagement (Set-PrintConfiguration)
  if (isWindows7OrOlder()) {
    return {
      applied: false,
      paperMatchesTarget: false,
      reason: `win7-driver-paper-mismatch (current=${currentCode ?? 'unknown'}, target=${targetCode})`
    };
  }

  // Known restricted driver (e.g. Microsoft Print To PDF denying Set-PrintConfiguration)
  if (canSetPrintConfigCache.get(key) === false) {
    return {
      applied: false,
      paperMatchesTarget: false,
      reason: 'driver-previously-denied-paper-config'
    };
  }

  try {
    const escapedPrinter = String(printerName).replace(/'/g, "''");
    const psCommand = `powershell.exe -NoProfile -ExecutionPolicy Bypass -Command "$ErrorActionPreference='Stop'; if (-not (Get-Command Set-PrintConfiguration -ErrorAction SilentlyContinue)) { throw 'MISSING_CMDLET' }; Set-PrintConfiguration -PrinterName '${escapedPrinter}' -PaperSize ${targetCode} -ErrorAction Stop"`;
    await execPromise(psCommand, { timeout: 15000 });
    canSetPrintConfigCache.set(key, true);

    // Re-read HKLM/HKCU DevMode to verify user DevModePerUser doesn't still pin a conflicting size!
    const afterReg = await readPrinterRegistryInfo(printerName);
    if (afterReg.userPaperCode != null && afterReg.userPaperCode !== targetCode) {
      console.warn(`⚠️ User DevModePerUser on ${printerName} remains ${afterReg.userPaperCode} (wanted ${targetCode}); routing via per-job DEVMODE`);
      return {
        applied: false,
        paperMatchesTarget: false,
        reason: `user-devmode-override (${afterReg.userPaperCode} != ${targetCode})`
      };
    }

    console.log(`✅ Printer paper size set: ${dimInfo.key} (${targetCode}) on ${printerName}`);
    return { applied: true, paperMatchesTarget: true, reason: 'set-print-configuration-ok' };
  } catch (error) {
    const msg = String(error?.message || '');
    if (/Access was denied|PermissionDenied|MISSING_CMDLET|not recognized/i.test(msg)) {
      canSetPrintConfigCache.set(key, false);
    }
    console.warn(`⚠️ Set-PrintConfiguration failed on ${printerName}: ${msg}`);
    return {
      applied: false,
      paperMatchesTarget: false,
      reason: msg
    };
  }
};

// Keep backwards compatibility if called directly elsewhere
const setPrinterPaperSize = async (printerName, paperSize) => {
  const dimInfo = getPaperDimensionsInPoints(paperSize);
  const runtimeInfo = await getPrinterRuntimeInfo(printerName);
  return await ensurePrinterPaperSize(printerName, dimInfo, runtimeInfo);
};

// ============================================================================
// PRINT BINARIES: PDFtoPrinter.exe (Vector) + SumatraPDF.exe (DEVMODE Helper)
// ============================================================================

const printWithPDFtoPrinter = async (filePath, printerName, options = {}, isDev = true) => {
  const {
    copies = 1,
    paperSize = 'A4',
    colorMode = 'Color',
    nupOrientation = 'portrait',
    skipPaperConfig = false,
    isVirtual
  } = options;

  const pdfToPrinterPath = getPDFtoPrinterPath(isDev);
  if (!fs.existsSync(pdfToPrinterPath)) {
    throw new Error(`PDFtoPrinter.exe not found at: ${pdfToPrinterPath}`);
  }

  let virtualPrinter = typeof isVirtual === 'boolean' ? isVirtual : null;
  if (virtualPrinter === null) {
    const runtimeInfo = await getPrinterRuntimeInfo(printerName);
    virtualPrinter = runtimeInfo.isVirtual;
    if (!skipPaperConfig) {
      await ensurePrinterPaperSize(printerName, getPaperDimensionsInPoints(paperSize), runtimeInfo);
    }
  } else if (!skipPaperConfig) {
    await setPrinterPaperSize(printerName, paperSize);
  }

  console.log('🖨️ Using PDFtoPrinter.exe for vector-preserving print...');
  console.log('📄 Settings:', { paperSize, colorMode, copies, nupOrientation, virtualPrinter });

  const lock = acquirePrintLock();
  await lock.waitForTurn;

  try {
    const MAX_RETRIES = virtualPrinter ? 1 : 3;
    const timeoutMs = virtualPrinter ? 300000 : 120000;
    let lastError;
    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        await runPrintBinary(pdfToPrinterPath, [filePath, printerName], timeoutMs);
        lastError = null;
        break;
      } catch (execError) {
        lastError = execError;
        // Exit code 11 = "PDFtoPrinter is already at work" (only retry on non-timeout physical printers)
        if (!virtualPrinter && !execError.timedOut && execError.code === 11 && attempt < MAX_RETRIES) {
          const delay = attempt * 1500;
          console.warn(`⚠️ PDFtoPrinter busy (attempt ${attempt}/${MAX_RETRIES}), clearing stale instance and retrying in ${delay / 1000}s...`);
          await killStalePDFtoPrinter();
          await new Promise(resolve => setTimeout(resolve, delay));
        } else {
          throw execError;
        }
      }
    }
    if (lastError) throw lastError;

    console.log('✅ PDFtoPrinter print job sent successfully');

    return {
      success: true,
      engine: 'PDFtoPrinter',
      command: `"${pdfToPrinterPath}" "${filePath}" "${printerName}"`,
      message: `Print job sent to ${printerName} via PDFtoPrinter (Vector): ${copies} copies, ${paperSize}, ${colorMode}`
    };
  } catch (error) {
    console.error('❌ PDFtoPrinter printing failed:', error.message);
    throw error;
  } finally {
    lock.release();
  }
};

const printWithSumatra = async (filePath, printerName, options = {}, isDev = true) => {
  const lock = acquirePrinterLock(printerName);
  await lock.waitForTurn;

  try {
    const {
      paperSize = 'A4',
      copies = 1,
      colorMode = 'BW',
      printType = 'Single',
      nupOrientation = 'portrait',
      hasPreAppliedMargins = false,
      isVirtual
    } = options;

    const sumatraPath = getSumatraPath(isDev);
    if (!fs.existsSync(sumatraPath)) {
      throw new Error(`SumatraPDF not found at: ${sumatraPath}. Please place SumatraPDF.exe in extraResources folder.`);
    }

    const virtualPrinter = typeof isVirtual === 'boolean'
      ? isVirtual
      : (await getPrinterRuntimeInfo(printerName)).isVirtual;

    const dimInfo = getPaperDimensionsInPoints(paperSize);
    const settingsParts = [];
    settingsParts.push(`${Math.max(1, Number(copies) || 1)}x`);
    if (dimInfo.sumatraPaperArg) {
      settingsParts.push(`paper=${dimInfo.sumatraPaperArg}`);
    }
    settingsParts.push(hasPreAppliedMargins ? 'noscale' : 'shrink');
    settingsParts.push(String(colorMode).toLowerCase().includes('color') ? 'color' : 'monochrome');
    settingsParts.push(String(printType).toLowerCase() === 'double' ? 'duplexlong' : 'simplex');
    if (nupOrientation === 'landscape') {
      settingsParts.push('landscape');
    }

    const printSettings = settingsParts.join(',');
    const args = ['-print-to', printerName, '-print-settings', printSettings, '-silent', filePath];
    const timeoutMs = virtualPrinter ? 300000 : 120000;

    console.log('🖨️ Executing SumatraPDF command (per-printer parallel):', `"${sumatraPath}" ${args.join(' ')}`);

    await runPrintBinary(sumatraPath, args, timeoutMs);

    console.log('✅ SumatraPDF print job sent successfully');

    return {
      success: true,
      engine: 'SumatraPDF',
      command: `"${sumatraPath}" -print-to "${printerName}" -print-settings "${printSettings}" -silent "${filePath}"`,
      message: `Print job sent to ${printerName} via SumatraPDF: ${dimInfo.key}, ${copies} copies, ${colorMode}, ${printType}`
    };
  } catch (error) {
    console.error('❌ SumatraPDF printing failed:', error);
    throw error;
  } finally {
    lock.release();
  }
};

// ============================================================================
// MAIN NATIVE PRINT PIPELINE
// 1. Resolve virtual status & driver paper compatibility quickly (cached/reg).
// 2. Compile & inspect PDF ONCE inside background worker FIFO queue (0 UI lag).
// 3. Submit cleanly via ONE engine (PDFtoPrinter vector OR SumatraPDF DEVMODE)
//    with ZERO double printing.
// ============================================================================
const printPdfNatively = async (filePath, printerName, options = {}, isDev = true) => {
  let compiledTempPath = null;
  activePrintCount += 1;
  const cleanupTemp = () => {
    if (compiledTempPath && compiledTempPath !== filePath && fs.existsSync(compiledTempPath)) {
      const targetToRemove = compiledTempPath;
      setTimeout(() => {
        try {
          if (fs.existsSync(targetToRemove)) fs.unlinkSync(targetToRemove);
        } catch {}
      }, 15000);
    }
  };

  try {
    const {
      paperSize = 'A4',
      copies = 1,
      colorMode = 'BW',
      printType = 'Single',
      nupPages = 1,
      nupOrientation = 'portrait',
      orderMark = null,
      margin = undefined,
      selectedPages = null,
      preferEngine = null,
      allowRawFallback = false
    } = options;

    const normalizedPaperSize = normalizePaperSizeKey(paperSize);
    const dimInfo = getPaperDimensionsInPoints(normalizedPaperSize);
    const isDoubleSided = String(printType).toLowerCase() === 'double';
    const copyCount = Math.max(1, Number(copies) || 1);

    const hasPdfToPrinter = isPDFtoPrinterAvailable(isDev);
    const hasSumatra = isSumatraAvailable(isDev);

    if (!hasPdfToPrinter && !hasSumatra) {
      throw new Error('No print engine found. Please add PDFtoPrinter.exe or SumatraPDF.exe to extraResources/');
    }

    // Step 1: Detect virtual printer (by Port/Driver/Name) & confirm paper size before compiling
    const runtimeInfo = await getPrinterRuntimeInfo(printerName);
    const virtualPrinter = runtimeInfo.isVirtual;
    const paperCheck = await ensurePrinterPaperSize(printerName, dimInfo, runtimeInfo);
    const needsSumatraForPaperChange = !paperCheck.paperMatchesTarget;

    console.log('🖨️ Native Print Engine - Starting print job:', {
      filePath,
      printerName,
      paperSize: normalizedPaperSize,
      copies: copyCount,
      colorMode,
      printType,
      nupPages,
      nupOrientation,
      margin,
      virtualPrinter,
      driverName: runtimeInfo.driverName,
      portName: runtimeInfo.portName,
      paperCheck
    });

    // Step 2: Single-read + single-pass compile in background worker queue
    const compileResult = await pdfWorkerClient.compilePrintPdf(filePath, {
      paperSize: normalizedPaperSize,
      nupPages,
      nupOrientation,
      colorMode,
      orderMark,
      copies: copyCount,
      margin,
      selectedPages,
      customPaperSizes: getCustomPaperSizes(),
      routingContext: {
        hasSumatra,
        hasPdfToPrinter,
        isVirtual: virtualPrinter,
        isDoubleSided,
        supportsColor: runtimeInfo.supportsColor,
        isPdfToPrinterStandardSize: dimInfo.isPdfToPrinterStandardSize,
        preferEngine,
        needsSumatraForPaperChange
      }
    });

    if (!compileResult?.success && !allowRawFallback) {
      const err = new Error(
        compileResult?.error || 'PDF preparation failed — halted before printing so wrong margins/crops are never printed.'
      );
      err.allowManualOverride = true;
      throw err;
    }

    const printFilePath = compileResult?.success && compileResult.outputPath ? compileResult.outputPath : filePath;
    compiledTempPath = printFilePath !== filePath ? printFilePath : null;
    const remainingCopies = (compileResult?.success && compileResult.preDuplicated) ? 1 : copyCount;
    const useSumatraPrimary = Boolean(compileResult?.routing?.useSumatraPrimary);
    const hasPreAppliedMargins = Boolean(compileResult?.metadata?.compiledWithMargins);
    const targetSheetOrientation = dimInfo.width > dimInfo.height ? 'landscape' : 'portrait';

    // When printing multiple copies with SEPARATE_SLIP, dispatch ONE single-sided cover slip first
    if (compileResult?.printSeparateSlipOnce && orderMark) {
      let slipTempPath = null;
      try {
        const slipBytes = await createStandaloneSlipPdfBytes(orderMark, normalizedPaperSize);
        slipTempPath = path.join(TEMP_DIR, `slip_${Date.now()}_${crypto.randomUUID().slice(0, 8)}.pdf`);
        await fs.promises.writeFile(slipTempPath, slipBytes);
        if (hasSumatra) {
          await printWithSumatra(slipTempPath, printerName, {
            copies: 1,
            paperSize: normalizedPaperSize,
            colorMode: 'BW',
            printType: 'Single',
            nupOrientation: targetSheetOrientation,
            hasPreAppliedMargins: false,
            isVirtual: virtualPrinter
          }, isDev);
        } else if (hasPdfToPrinter) {
          await printWithPDFtoPrinter(slipTempPath, printerName, {
            copies: 1,
            paperSize: normalizedPaperSize,
            colorMode: 'BW',
            nupOrientation: targetSheetOrientation,
            skipPaperConfig: true,
            isVirtual: virtualPrinter
          }, isDev);
        }
      } finally {
        if (slipTempPath && fs.existsSync(slipTempPath)) {
          const rmPath = slipTempPath;
          setTimeout(() => { try { if (fs.existsSync(rmPath)) fs.unlinkSync(rmPath); } catch {} }, 15000);
        }
      }
    }

    if (compileResult?.metadata) {
      console.log(
        `📐 PDF inspected (1-read worker): ${compileResult.metadata.sourcePageCount}p, ` +
        `${compileResult.metadata.detectedLandscape ? 'LANDSCAPE' : 'PORTRAIT'}, ` +
        `${(compileResult.metadata.rawFileSize / 1024 / 1024).toFixed(2)} MB`
      );
    }

    // If virtual printer receives multi-copy without pre-duplication and Sumatra is available,
    // use Sumatra's native ${copies}x in a SINGLE dialog instead of looping Save As dialogs.
    const routeVirtualMultiCopyToSumatra = virtualPrinter && remainingCopies > 1 && hasSumatra;
    const shouldUseSumatra = useSumatraPrimary || routeVirtualMultiCopyToSumatra;

    if (shouldUseSumatra && hasSumatra) {
      const reason = isDoubleSided
        ? 'Duplex'
        : !dimInfo.isPdfToPrinterStandardSize
          ? 'Extended/Custom Size'
          : needsSumatraForPaperChange
            ? 'Paper Size Switch (DEVMODE)'
            : 'Multi-copy / Prefer Sumatra';
      console.log(`🚀 Using SumatraPDF upfront (${reason})...`);
      try {
        await printWithSumatra(printFilePath, printerName, {
          copies: remainingCopies,
          paperSize: normalizedPaperSize,
          colorMode,
          printType,
          nupOrientation: targetSheetOrientation,
          hasPreAppliedMargins,
          isVirtual: virtualPrinter
        }, isDev);

        cleanupTemp();
        return {
          success: true,
          engine: 'SumatraPDF',
          message: `Print job sent to ${printerName} via SumatraPDF: ${copyCount} copies, ${dimInfo.key}, ${printType}, ${colorMode}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      } catch (sumatraError) {
        // Never double-print on virtual printers or after a process timeout (spooler may have job)
        if (!hasPdfToPrinter || virtualPrinter || sumatraError.timedOut) {
          throw sumatraError;
        }
        console.warn('⚠️ SumatraPDF failed before spooling, falling back to PDFtoPrinter:', sumatraError.message);
      }
    }

    if (hasPdfToPrinter) {
      console.log('🚀 Using PDFtoPrinter (Vector)...');
      try {
        const dispatchLoops = virtualPrinter ? 1 : remainingCopies;
        for (let copyIdx = 0; copyIdx < dispatchLoops; copyIdx++) {
          await printWithPDFtoPrinter(printFilePath, printerName, {
            copies: copyCount,
            paperSize: normalizedPaperSize,
            colorMode,
            nupOrientation: targetSheetOrientation,
            skipPaperConfig: true,
            isVirtual: virtualPrinter
          }, isDev);
        }

        cleanupTemp();
        return {
          success: true,
          engine: 'PDFtoPrinter',
          message: `Print job sent to ${printerName} via PDFtoPrinter (Vector): ${copyCount} copies${remainingCopies === 1 && copyCount > 1 ? ' (pre-duplicated)' : ''}, ${dimInfo.key}, ${colorMode}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      } catch (pdfToPrinterError) {
        // NEVER trigger a second print engine on virtual printers or after a timeout!
        if (!hasSumatra || virtualPrinter || pdfToPrinterError.timedOut) {
          throw pdfToPrinterError;
        }
        console.warn('⚠️ PDFtoPrinter failed cleanly before spooling, falling back once to SumatraPDF:', pdfToPrinterError.message);
        await printWithSumatra(printFilePath, printerName, {
          copies: remainingCopies,
          paperSize: normalizedPaperSize,
          colorMode,
          printType,
          nupOrientation: targetSheetOrientation,
          hasPreAppliedMargins,
          isVirtual: virtualPrinter
        }, isDev);

        cleanupTemp();
        return {
          success: true,
          engine: 'SumatraPDF',
          message: `Print job sent to ${printerName} via SumatraPDF (Fallback): ${copyCount} copies, ${dimInfo.key}`,
          paperSize: dimInfo.key,
          copies: copyCount,
          colorMode
        };
      }
    }

    throw new Error('No working print engine found.');
  } catch (error) {
    cleanupTemp();
    console.error('❌ Native Print Engine failed:', error);
    return {
      success: false,
      error: error.message,
      isAntivirusBlocked: Boolean(error?.isAntivirusBlocked),
      allowManualOverride: Boolean(error?.allowManualOverride),
      message: `Print failed: ${error.message}`
    };
  } finally {
    activePrintCount = Math.max(0, activePrintCount - 1);
  }
};

const cleanupTempFiles = () => {
  try {
    if (fs.existsSync(TEMP_DIR)) {
      const files = fs.readdirSync(TEMP_DIR);
      const now = Date.now();
      const maxAge = 60 * 60 * 1000;
      let cleanedCount = 0;

      for (const file of files) {
        const filePath = path.join(TEMP_DIR, file);
        const stats = fs.statSync(filePath);
        if (now - stats.mtime.getTime() > maxAge) {
          fs.unlinkSync(filePath);
          cleanedCount++;
        }
      }

      console.log(`🧹 Cleaned up ${cleanedCount} old temp files`);
      return { success: true, cleanedCount };
    }
    return { success: true, cleanedCount: 0 };
  } catch (error) {
    console.error('❌ Cleanup failed:', error);
    return { success: false, error: error.message };
  }
};

module.exports = {
  printPdfNatively,
  processPdf,
  createNupLayout,
  resizePdfToPaperSize,
  isSumatraAvailable,
  getSumatraPath,
  cleanupTempFiles,
  PAPER_SIZES,
  resolveMarginFactor,
  getPDFtoPrinterPath,
  isPDFtoPrinterAvailable,
  printWithPDFtoPrinter,
  setPrinterMetadataCache,
  getPrinterRuntimeInfo,
  isVirtualPrinter,
  getActivePrintCount,
  compilePrintPdf
};
