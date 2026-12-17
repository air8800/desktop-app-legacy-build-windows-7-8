const fs = require('fs');

const DEFAULT_LARGE_PDF_THRESHOLD = 25 * 1024 * 1024; // 25 MB
const SCAN_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB bounded chunk
const SCAN_OVERLAP_BYTES = 4096;

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Finds the most recent (last-written) dictionary body for a given PDF object ID
 * by scanning backwards in bounded 2 MB chunks from the end of the file.
 */
async function findLatestPdfObjectBody(fh, fileSize, objNum, genNum) {
  const headerRe = new RegExp(`(?:^|[\\r\\n\\x00\\s])${escapeRegex(objNum)}\\s+${escapeRegex(genNum)}\\s+obj\\b`, 'g');
  let chunkEnd = fileSize;
  let rightOverlap = '';

  while (chunkEnd > 0) {
    const chunkStart = Math.max(0, chunkEnd - SCAN_CHUNK_BYTES);
    const readLen = chunkEnd - chunkStart;
    const buf = Buffer.allocUnsafe(readLen);
    const { bytesRead } = await fh.read(buf, 0, readLen, chunkStart);
    if (bytesRead <= 0) break;

    const currentStr = buf.subarray(0, bytesRead).toString('latin1');
    const windowStr = currentStr + rightOverlap;

    headerRe.lastIndex = 0;
    let lastMatch = null;
    let m;
    while ((m = headerRe.exec(windowStr)) !== null) {
      // Ignore matches that sit solely inside the overlap already checked in the previous iteration
      if (m.index < currentStr.length) {
        lastMatch = m;
      }
    }

    if (lastMatch) {
      const bodyStart = lastMatch.index + lastMatch[0].length;
      let tail = windowStr.slice(bodyStart, Math.min(windowStr.length, bodyStart + 16384));
      if (!tail.includes('endobj') && chunkEnd < fileSize) {
        const extraLen = Math.min(16384, fileSize - (chunkStart + bodyStart));
        if (extraLen > 0) {
          const extraBuf = Buffer.allocUnsafe(extraLen);
          const extraRead = await fh.read(extraBuf, 0, extraLen, chunkStart + bodyStart);
          tail = extraBuf.subarray(0, extraRead.bytesRead).toString('latin1');
        }
      }
      const endIdx = tail.indexOf('endobj');
      return endIdx >= 0 ? tail.slice(0, endIdx) : tail;
    }

    if (chunkStart === 0) break;
    rightOverlap = currentStr.slice(0, Math.min(SCAN_OVERLAP_BYTES, currentStr.length));
    chunkEnd = chunkStart;
  }

  return null;
}

/**
 * Extracts exact PDF page count from the PDF Catalog -> root Pages node (/Count)
 * using bounded chunk reads so huge incremental PDFs never double-count revisions.
 */
async function readRootPagesCountBounded(filePath, fileSize) {
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const headerBuf = Buffer.allocUnsafe(Math.min(1024, fileSize));
    const headerRead = await fh.read(headerBuf, 0, headerBuf.length, 0);
    const headerStr = headerBuf.subarray(0, headerRead.bytesRead).toString('latin1');
    if (!headerStr.includes('%PDF-')) {
      throw new Error('File is not a valid PDF');
    }

    const tailLen = Math.min(fileSize, 512 * 1024);
    const tailBuf = Buffer.allocUnsafe(tailLen);
    const tailRead = await fh.read(tailBuf, 0, tailLen, fileSize - tailLen);
    const tailStr = tailBuf.subarray(0, tailRead.bytesRead).toString('latin1');

    // Reject encrypted/password-protected trailers immediately on huge PDFs
    if (/\/Encrypt\s+\d+\s+\d+\s+R\b|\/Encrypt\s*<</.test(tailStr)) {
      const encErr = new Error('PDF_ENCRYPTED: This PDF is password-protected or locked.');
      encErr.code = 'PDF_ENCRYPTED';
      throw encErr;
    }

    // Incremental updates append newer trailers at the end, so pick the LAST /Root reference
    const rootRe = /\/Root\s+(\d+)\s+(\d+)\s+R\b/g;
    let rootMatch = null;
    let m;
    while ((m = rootRe.exec(tailStr)) !== null) {
      rootMatch = m;
    }
    if (!rootMatch) return 0;

    const catalogBody = await findLatestPdfObjectBody(fh, fileSize, rootMatch[1], rootMatch[2]);
    if (!catalogBody) return 0;

    const pagesRef = catalogBody.match(/\/Pages\s+(\d+)\s+(\d+)\s+R\b/);
    if (!pagesRef) return 0;

    const pagesBody = await findLatestPdfObjectBody(fh, fileSize, pagesRef[1], pagesRef[2]);
    if (!pagesBody) return 0;

    const countMatch = pagesBody.match(/\/Count\s+(\d+)\b/);
    if (!countMatch) return 0;

    const count = parseInt(countMatch[1], 10);
    return Number.isFinite(count) && count > 0 ? count : 0;
  } finally {
    await fh.close().catch(() => {});
  }
}

async function loadUnlockedPdfDoc(bytes) {
  const { PDFDocument } = require('pdf-lib');
  try {
    return await PDFDocument.load(bytes);
  } catch (err) {
    const msg = String(err?.message || '').toLowerCase();
    if (msg.includes('encrypt') || msg.includes('password')) {
      const encErr = new Error('PDF_ENCRYPTED: This PDF is password-protected or locked.');
      encErr.code = 'PDF_ENCRYPTED';
      throw encErr;
    }
    throw err;
  }
}

/**
 * Counts pages in a PDF safely without exhausting RAM or double-counting
 * incremental revisions on huge files (>25 MB). Strictly rejects password-locked PDFs.
 */
async function countPdfPagesFast(filePath, { reportedPagesHint = 0, largeThresholdBytes = DEFAULT_LARGE_PDF_THRESHOLD } = {}) {
  const stat = await fs.promises.stat(filePath);
  const statSize = stat.size || 0;

  if (statSize <= largeThresholdBytes) {
    const bytes = await fs.promises.readFile(filePath);
    const doc = await loadUnlockedPdfDoc(bytes);
    return doc.getPageCount();
  }

  const catalogCount = await readRootPagesCountBounded(filePath, statSize);
  if (catalogCount > 0) {
    return catalogCount;
  }

  // Prefer verified client-provided page metadata over blind regex guesses when /ObjStm compresses the catalog
  if (reportedPagesHint > 0) {
    return reportedPagesHint;
  }

  const bytes = await fs.promises.readFile(filePath);
  const doc = await loadUnlockedPdfDoc(bytes);
  return doc.getPageCount();
}

async function inspectPdfFast(filePath, options = {}) {
  try {
    const pageCount = await countPdfPagesFast(filePath, options);
    return { pageCount, isEncrypted: false, error: null };
  } catch (err) {
    const isEncrypted = err?.code === 'PDF_ENCRYPTED' || /encrypt|password/i.test(String(err?.message || ''));
    return {
      pageCount: 0,
      isEncrypted,
      error: isEncrypted ? 'This PDF is password-protected or locked.' : (err?.message || 'Failed to read PDF')
    };
  }
}

module.exports = {
  countPdfPagesFast,
  inspectPdfFast,
  readRootPagesCountBounded
};
