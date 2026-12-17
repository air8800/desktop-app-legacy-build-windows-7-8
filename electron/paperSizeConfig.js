// Paper Size Configuration and Detection System
// This file contains all paper size definitions and printer configurations

const PAPER_SIZES = {
  // ISO A Series (Most common worldwide)
  'A3': {
    name: 'A3',
    width: 297,
    height: 420,
    unit: 'mm',
    windowsName: 'A3',
    macosName: 'iso-a3',
    linuxName: 'A3',
    printerCode: 'DMPAPER_A3',
    description: '297 × 420 mm',
    orientation: 'portrait'
  },
  'A4': {
    name: 'A4',
    width: 210,
    height: 297,
    unit: 'mm',
    windowsName: 'A4',
    macosName: 'iso-a4',
    linuxName: 'A4',
    printerCode: 'DMPAPER_A4',
    description: '210 × 297 mm',
    orientation: 'portrait'
  },
  'A5': {
    name: 'A5',
    width: 148,
    height: 210,
    unit: 'mm',
    windowsName: 'A5',
    macosName: 'iso-a5',
    linuxName: 'A5',
    printerCode: 'DMPAPER_A5',
    description: '148 × 210 mm',
    orientation: 'portrait'
  },
  
  // North American & Extra Standard Sizes
  'A2': {
    name: 'A2',
    width: 420,
    height: 594,
    unit: 'mm',
    windowsName: 'A2',
    macosName: 'iso-a2',
    linuxName: 'A2',
    printerCode: 'DMPAPER_A2',
    windowsCode: 66,
    description: '420 × 594 mm',
    orientation: 'portrait'
  },
  'A6': {
    name: 'A6',
    width: 105,
    height: 148,
    unit: 'mm',
    windowsName: 'A6',
    macosName: 'iso-a6',
    linuxName: 'A6',
    printerCode: 'DMPAPER_A6',
    windowsCode: 70,
    description: '105 × 148 mm',
    orientation: 'portrait'
  },
  'B4': {
    name: 'B4',
    width: 257,
    height: 364,
    unit: 'mm',
    windowsName: 'B4',
    macosName: 'jis-b4',
    linuxName: 'B4',
    printerCode: 'DMPAPER_B4',
    windowsCode: 12,
    description: '257 × 364 mm',
    orientation: 'portrait'
  },
  'B5': {
    name: 'B5',
    width: 182,
    height: 257,
    unit: 'mm',
    windowsName: 'B5',
    macosName: 'jis-b5',
    linuxName: 'B5',
    printerCode: 'DMPAPER_B5',
    windowsCode: 13,
    description: '182 × 257 mm',
    orientation: 'portrait'
  },
  'Letter': {
    name: 'Letter',
    width: 8.5,
    height: 11,
    unit: 'in',
    windowsName: 'Letter',
    macosName: 'na-letter',
    linuxName: 'Letter',
    printerCode: 'DMPAPER_LETTER',
    windowsCode: 1,
    description: '8.5 × 11 inches',
    orientation: 'portrait'
  },
  'Legal': {
    name: 'Legal',
    width: 8.5,
    height: 14,
    unit: 'in',
    windowsName: 'Legal',
    macosName: 'na-legal',
    linuxName: 'Legal',
    printerCode: 'DMPAPER_LEGAL',
    windowsCode: 5,
    description: '8.5 × 14 inches',
    orientation: 'portrait'
  },
  'Executive': {
    name: 'Executive',
    width: 7.25,
    height: 10.5,
    unit: 'in',
    windowsName: 'Executive',
    macosName: 'na-executive',
    linuxName: 'Executive',
    printerCode: 'DMPAPER_EXECUTIVE',
    windowsCode: 7,
    description: '7.25 × 10.5 inches',
    orientation: 'portrait'
  },
  'Statement': {
    name: 'Statement',
    width: 5.5,
    height: 8.5,
    unit: 'in',
    windowsName: 'Statement',
    macosName: 'na-statement',
    linuxName: 'Statement',
    printerCode: 'DMPAPER_STATEMENT',
    windowsCode: 6,
    description: '5.5 × 8.5 inches',
    orientation: 'portrait'
  },
  'Tabloid': {
    name: 'Tabloid',
    width: 11,
    height: 17,
    unit: 'in',
    windowsName: 'Tabloid',
    macosName: 'na-ledger',
    linuxName: 'Tabloid',
    printerCode: 'DMPAPER_TABLOID',
    windowsCode: 3,
    description: '11 × 17 inches',
    orientation: 'portrait'
  }
};

const PAPER_SIZE_ALIASES = {
  isoa0: 'A0',
  a0: 'A0',
  isoa1: 'A1',
  a1: 'A1',
  isoa2: 'A2',
  a2: 'A2',
  isoa3: 'A3',
  a3: 'A3',
  isoa4: 'A4',
  isoa4rotated: 'A4',
  a4: 'A4',
  isoa5: 'A5',
  isoa5rotated: 'A5',
  a5: 'A5',
  isoa6: 'A6',
  a6: 'A6',
  jisb4: 'B4',
  b4: 'B4',
  jisb5: 'B5',
  b5: 'B5',
  northamericaletter: 'Letter',
  letter: 'Letter',
  northamericalegal: 'Legal',
  legal: 'Legal',
  northamericaexecutive: 'Executive',
  executive: 'Executive',
  northamericastatement: 'Statement',
  statement: 'Statement',
  northamericatabloid: 'Tabloid',
  tabloid: 'Tabloid',
};

const PDFTOPRINTER_STANDARD_WINDOWS_CODES = {
  Letter: 1,
  Legal: 5,
  Executive: 7,
  A3: 8,
  A4: 9,
  A5: 11,
};

const normalizePaperSizeKey = (rawSize) => {
  const raw = String(rawSize || '').trim();
  if (!raw) return 'A4';
  if (PAPER_SIZES[raw]) return raw;
  const compact = raw.toLowerCase().replace(/[\s_-]+/g, '');
  if (PAPER_SIZE_ALIASES[compact]) {
    return PAPER_SIZE_ALIASES[compact];
  }
  const caseMatch = Object.keys(PAPER_SIZES).find((k) => k.toLowerCase() === raw.toLowerCase());
  return caseMatch || raw;
};

const getPaperDimensionsInPoints = (paperSize) => {
  const normalized = normalizePaperSizeKey(paperSize);
  const entry = PAPER_SIZES[normalized] || PAPER_SIZES['A4'];
  const unit = entry.unit === 'in' ? 'in' : 'mm';
  const ptPerUnit = unit === 'in' ? 72 : 72 / 25.4;
  const widthPt = Number((Number(entry.width) * ptPerUnit).toFixed(2));
  const heightPt = Number((Number(entry.height) * ptPerUnit).toFixed(2));
  const widthMm = Math.round(unit === 'mm' ? Number(entry.width) : Number(entry.width) * 25.4);
  const heightMm = Math.round(unit === 'mm' ? Number(entry.height) : Number(entry.height) * 25.4);
  const isCustom = Boolean(entry.isCustom) || !PAPER_SIZES[normalized];
  const standardWinCode = PDFTOPRINTER_STANDARD_WINDOWS_CODES[normalized] || null;
  const sumatraPaperArg = entry.isCustom
    ? (entry.windowsName || entry.name || normalized)
    : (entry.windowsName || normalized);

  return {
    key: PAPER_SIZES[normalized] ? normalized : 'A4',
    requestedKey: paperSize,
    width: widthPt,
    height: heightPt,
    widthMm,
    heightMm,
    unit,
    isCustom,
    windowsName: entry.windowsName || normalized,
    windowsCode: standardWinCode || entry.windowsCode || null,
    isPdfToPrinterStandardSize: Boolean(standardWinCode) && !entry.isCustom,
    sumatraPaperArg,
  };
};

// Get paper size configuration for specific platform
const getPaperSizeForPlatform = (paperSize, platform = process.platform) => {
  const normalized = normalizePaperSizeKey(paperSize);
  const config = PAPER_SIZES[normalized];
  if (!config) {
    console.warn(`Unknown paper size: ${paperSize}, defaulting to A4`);
    return PAPER_SIZES['A4'];
  }

  return {
    ...config,
    platformName: platform === 'win32' ? config.windowsName :
                  platform === 'darwin' ? config.macosName :
                  config.linuxName
  };
};

// Generate printer-specific paper size arguments
const getPaperSizeArgs = (paperSize, platform = process.platform) => {
  const config = getPaperSizeForPlatform(paperSize, platform);
  
  switch (platform) {
    case 'win32':
      return {
        paperSize: config.windowsName,
        width: config.width,
        height: config.height,
        unit: config.unit,
        printerCode: config.printerCode
      };
    
    case 'darwin':
      return {
        paperSize: config.macosName,
        mediaSize: `${config.width}x${config.height}${config.unit}`,
        width: config.width,
        height: config.height,
        unit: config.unit
      };
    
    default: // Linux
      return {
        paperSize: config.linuxName,
        pageSize: `${config.width}x${config.height}${config.unit}`,
        width: config.width,
        height: config.height,
        unit: config.unit
      };
  }
};

// Validate if paper size is supported
const isSupportedPaperSize = (paperSize) => {
  const normalized = normalizePaperSizeKey(paperSize);
  return Object.keys(PAPER_SIZES).includes(normalized);
};

// Get all available paper sizes
const getAvailablePaperSizes = () => {
  return Object.keys(PAPER_SIZES).map(key => ({
    key,
    ...PAPER_SIZES[key]
  }));
};

// Convert paper size to printer-friendly format
const formatPaperSizeForPrinter = (paperSize, printerName, platform = process.platform) => {
  const config = getPaperSizeForPlatform(paperSize, platform);
  
  console.log(`📏 Formatting paper size for printer:`, {
    paperSize,
    printerName,
    platform,
    config
  });

  return config;
};

// Add a custom paper size dynamically (never overwrite built-in standard definitions)
const addCustomPaperSize = (customSize) => {
  if (!customSize || !customSize.key) return;
  const key = normalizePaperSizeKey(customSize.key);
  const existing = PAPER_SIZES[key];
  if (existing && !existing.isCustom) {
    return;
  }
  const width = Number(customSize.width);
  const height = Number(customSize.height);
  if (!Number.isFinite(width) || width <= 0 || !Number.isFinite(height) || height <= 0) {
    return;
  }
  PAPER_SIZES[key] = {
    ...customSize,
    key,
    width,
    height,
    unit: customSize.unit === 'in' ? 'in' : 'mm',
    windowsName: customSize.windowsName || customSize.name || customSize.key,
    macosName: customSize.macosName || `custom-${customSize.key}`,
    linuxName: customSize.linuxName || customSize.name || customSize.key,
    printerCode: customSize.printerCode || '',
    isCustom: true
  };
};

const getCustomPaperSizes = () => {
  return Object.values(PAPER_SIZES).filter((entry) => Boolean(entry && entry.isCustom));
};

module.exports = {
  PAPER_SIZES,
  normalizePaperSizeKey,
  getPaperDimensionsInPoints,
  getPaperSizeForPlatform,
  getPaperSizeArgs,
  isSupportedPaperSize,
  getAvailablePaperSizes,
  formatPaperSizeForPrinter,
  addCustomPaperSize,
  getCustomPaperSizes
};