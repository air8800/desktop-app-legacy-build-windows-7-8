/**
 * Recipe-based PDF Processor
 * Applies crop, rotation, and scale transformations from recipe using pdf-lib
 * Uses direct CTM injection (Metadata) to avoid embedding/re-rasterization.
 * NO NORMALIZATION - Original page sizes are preserved.
 */

const {
    PDFDocument,
    degrees,
    PDFName,
    PDFNumber,
    PDFOperator,
    pushGraphicsState,
    popGraphicsState,
    asPDFNumber
} = require('pdf-lib');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');

const TEMP_DIR = path.join(os.tmpdir(), 'xerox-processed-pdfs');

if (!fs.existsSync(TEMP_DIR)) {
    fs.mkdirSync(TEMP_DIR, { recursive: true });
}

// Paper sizes (Reference only, not used for normalization)
const PAPER_SIZES = {
    'A3': { width: 841.89, height: 1190.55 },
    'A4': { width: 595.28, height: 841.89 },
    'Letter': { width: 612, height: 792 },
    'Legal': { width: 612, height: 1008 }
};

function getPaperSize(size) {
    return PAPER_SIZES[size] || PAPER_SIZES['A4'];
}

/**
 * Calculate transformation matrix for rotation/scale/centering
 */
function calculateTransformMatrix(rotation, scale, crop, origW, origH, pageW, pageH, pageX = 0, pageY = 0, offsetX = 0, offsetY = 0, fitCropToPage = true) {
    // 1. Center of content (User Crop or Full Image)
    let cx = origW / 2;
    let cy = origH / 2;

    if (crop) {
        cx = crop.x * origW + (crop.width * origW) / 2;
        cy = (1 - crop.y - crop.height) * origH + (crop.height * origH) / 2;
    }

    // 2. Determine scale factor
    const rad = -rotation * (Math.PI / 180);
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);

    // Bounding box of rotated content
    const contentW = crop ? crop.width * origW : origW;
    const contentH = crop ? crop.height * origH : origH;

    const isSwapped = (rotation === 90 || rotation === 270);
    const rotatedW = isSwapped ? contentH : contentW;
    const rotatedH = isSwapped ? contentW : contentH;

    // Auto-scale cropped region to fill target page when fitCropToPage is enabled (matches Preview WYSIWYG),
    // or shrink to fit if rotated content exceeds page dimensions.
    let fitScale = 1.0;
    if (crop && fitCropToPage && rotatedW > 0 && rotatedH > 0) {
        fitScale = Math.min(pageW / rotatedW, pageH / rotatedH);
    } else if (rotatedW > pageW || rotatedH > pageH) {
        fitScale = Math.min(pageW / rotatedW, pageH / rotatedH);
    }

    // Total Scale
    const finalScale = fitScale * scale;

    // 3. Matrix
    const a = finalScale * cos;
    const b = finalScale * sin;
    const c = finalScale * -sin;
    const d = finalScale * cos;

    // Target Center
    const tx = pageX + pageW / 2;
    const ty = pageY + pageH / 2;

    // Apply offset (UI offsetY down-positive maps to inverted PDF Y axis)
    const e = tx - (a * cx + c * cy) + offsetX;
    const f = ty - (b * cx + d * cy) - offsetY;

    const fmt = (n) => Number(n.toFixed(4));
    return [fmt(a), fmt(b), fmt(c), fmt(d), fmt(e), fmt(f)];
}

/**
 * Renders an edited page into outputDoc via an isolated vector Form XObject so:
 * - Non-zero CropBox / MediaBox (x, y) origins & bounds are honored accurately
 * - Intrinsic page /Rotate (90, 180, 270) is normalized cleanly into UI upright space
 * - CTM stacking never leaks into/out of unbalanced source content streams
 */
async function buildTransformedPageCopy(outputDoc, srcPage, transforms) {
    const cropBox = typeof srcPage.getCropBox === 'function' ? srcPage.getCropBox() : srcPage.getMediaBox();
    const rawX = cropBox.x || 0;
    const rawY = cropBox.y || 0;
    const rawW = Math.max(1, cropBox.width);
    const rawH = Math.max(1, cropBox.height);
    const intrinsicAngle = (((srcPage.getRotation()?.angle || 0) % 360) + 360) % 360;

    const visW = (intrinsicAngle === 90 || intrinsicAngle === 270) ? rawH : rawW;
    const visH = (intrinsicAngle === 90 || intrinsicAngle === 270) ? rawW : rawH;

    const bounds = {
        left: rawX,
        bottom: rawY,
        right: rawX + rawW,
        top: rawY + rawH
    };

    let cleanEmbedded;
    if (intrinsicAngle !== 0) {
        // Normalize intrinsic rotation first so UI crop/rotation/offset map 1:1 in upright screen coordinates
        const normDoc = await PDFDocument.create();
        const [uEmb] = await normDoc.embedPages([srcPage], [bounds]);
        const uPage = normDoc.addPage([visW, visH]);
        if (intrinsicAngle === 90) {
            uPage.drawPage(uEmb, { x: 0, y: visH, width: rawW, height: rawH, rotate: degrees(270) });
        } else if (intrinsicAngle === 180) {
            uPage.drawPage(uEmb, { x: visW, y: visH, width: rawW, height: rawH, rotate: degrees(180) });
        } else if (intrinsicAngle === 270) {
            uPage.drawPage(uEmb, { x: visW, y: 0, width: rawW, height: rawH, rotate: degrees(90) });
        }
        const [reEmb] = await outputDoc.embedPages([uPage]);
        cleanEmbedded = reEmb;
    } else {
        const [directEmb] = await outputDoc.embedPages([srcPage], [bounds]);
        cleanEmbedded = directEmb;
    }

    await cleanEmbedded.embed();

    const rotation = Number(transforms.rotation || 0);
    const scale = Number(transforms.scale !== undefined ? transforms.scale : 100) / 100;
    const offsetX = Number(transforms.offsetX || 0);
    const offsetY = Number(transforms.offsetY || 0);
    const crop = transforms.crop || null;
    const fitCropToPage = transforms.fitCropToPage !== false;

    const matrix = calculateTransformMatrix(
        rotation,
        scale,
        crop,
        visW,
        visH,
        visW,
        visH,
        0,
        0,
        offsetX,
        offsetY,
        fitCropToPage
    );

    const outPage = outputDoc.addPage([visW, visH]);
    const xobjName = outPage.node.newXObject('XPage', cleanEmbedded.ref);
    const ops = [
        pushGraphicsState(),
        PDFOperator.of('cm', matrix.map(n => PDFNumber.of(n)))
    ];

    if (crop) {
        const cropX = crop.x * visW;
        const cropY = (1 - crop.y - crop.height) * visH;
        const cropW = crop.width * visW;
        const cropH = crop.height * visH;
        ops.push(PDFOperator.of('re', [
            asPDFNumber(cropX), asPDFNumber(cropY), asPDFNumber(cropW), asPDFNumber(cropH)
        ]));
        ops.push(PDFOperator.of('W'));
        ops.push(PDFOperator.of('n'));
    }

    ops.push(PDFOperator.of('Do', [xobjName]));
    ops.push(popGraphicsState());
    outPage.pushOperators(...ops);
}

async function processPdfWithRecipe(pdfBytes, recipe) {
    console.log('🔄 Processing PDF (Direct Mode - Vector XObject)...');

    if (typeof recipe === 'string') {
        try { recipe = JSON.parse(recipe); } catch (e) { }
    }

    let doc;
    try {
        doc = await PDFDocument.load(pdfBytes);
    } catch (loadErr) {
        const msg = String(loadErr?.message || '').toLowerCase();
        if (msg.includes('encrypt') || msg.includes('password')) {
            throw new Error('PDF_ENCRYPTED: This PDF is password-protected or locked and cannot be edited.');
        }
        throw loadErr;
    }

    try {
        doc.getForm().flatten();
    } catch {
        // Non-form PDF or flattened cleanly already
    }

    const pageCount = doc.getPageCount();
    const perPageTransformMap = new Map();

    // 1. Collect explicit per-page edits first
    if (recipe && Array.isArray(recipe.pages)) {
        for (const recipePage of recipe.pages) {
            if (!recipePage?.hasEdits) continue;
            const pNum = Number(recipePage.pageNumber);
            if (!Number.isInteger(pNum) || pNum < 1 || pNum > pageCount) continue;
            const t = recipePage.transforms || {};
            perPageTransformMap.set(pNum, {
                rotation: t.rotation || 0,
                scale: t.scale !== undefined ? t.scale : 100,
                offsetX: t.offsetX || 0,
                offsetY: t.offsetY || 0,
                crop: t.crop || null,
                fitCropToPage: recipePage.fitCropToPage !== false
            });
        }
    }

    // 2. Apply legacy/global content* settings ONLY to pages not already handled by recipe.pages
    const checkTransform = (setting, defaultValue) => {
        if (!setting) return false;
        if (typeof setting === 'object' && 'global' in setting) {
            if (setting.global !== defaultValue) return true;
            if (setting.overrides && Object.keys(setting.overrides).length > 0) return true;
            return false;
        }
        return setting !== defaultValue;
    };

    const hasGlobalOrOverrideTransforms = recipe && (
        checkTransform(recipe.contentScale, 1.0) ||
        checkTransform(recipe.contentRotation, 0) ||
        checkTransform(recipe.contentOffsetX, 0) ||
        checkTransform(recipe.contentOffsetY, 0) ||
        checkTransform(recipe.contentCrop, null)
    );

    if (hasGlobalOrOverrideTransforms) {
        const getPageSetting = (setting, defaultValue, pageNum) => {
            if (!setting) return defaultValue;
            if (typeof setting === 'object' && 'global' in setting) {
                return setting.overrides && setting.overrides[pageNum] !== undefined
                    ? setting.overrides[pageNum]
                    : setting.global;
            }
            return setting;
        };

        for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
            if (perPageTransformMap.has(pageNum)) continue; // Avoid double transformation!
            const rotation = getPageSetting(recipe.contentRotation, 0, pageNum);
            const scaleFactor = getPageSetting(recipe.contentScale, 1.0, pageNum);
            const offsetX = getPageSetting(recipe.contentOffsetX, 0, pageNum);
            const offsetY = getPageSetting(recipe.contentOffsetY, 0, pageNum);
            const crop = getPageSetting(recipe.contentCrop, null, pageNum);

            if (rotation || Math.abs(scaleFactor - 1.0) > 0.001 || offsetX || offsetY || crop) {
                perPageTransformMap.set(pageNum, {
                    rotation,
                    scale: scaleFactor * 100,
                    offsetX,
                    offsetY,
                    crop,
                    fitCropToPage: true
                });
            }
        }
    }

    // 3. Determine excluded/selected pages up front
    const pagesToRemoveSet = new Set();
    if (recipe && Array.isArray(recipe.excludedPages)) {
        for (const p of recipe.excludedPages) {
            const idx = Number(p) - 1;
            if (idx >= 0 && idx < pageCount) pagesToRemoveSet.add(idx);
        }
    }
    const rawSelected = recipe?.selectedPages || recipe?.selected_pages;
    if (Array.isArray(rawSelected) && rawSelected.length > 0) {
        const keepSet = new Set(rawSelected.map(Number).filter((p) => Number.isInteger(p) && p >= 1 && p <= pageCount));
        if (keepSet.size > 0) {
            for (let p = 1; p <= pageCount; p++) {
                if (!keepSet.has(p)) pagesToRemoveSet.add(p - 1);
            }
        }
    }

    // Guard against removing every page accidentally
    if (pagesToRemoveSet.size >= pageCount) {
        pagesToRemoveSet.clear();
    }

    // Fast path if zero edits & zero removals
    if (perPageTransformMap.size === 0 && pagesToRemoveSet.size === 0) {
        return pdfBytes;
    }

    const outDoc = await PDFDocument.create();
    const srcPages = doc.getPages();

    for (let idx = 0; idx < pageCount; idx++) {
        if (pagesToRemoveSet.has(idx)) continue;
        const pageNum = idx + 1;
        const transform = perPageTransformMap.get(pageNum);

        if (transform) {
            await buildTransformedPageCopy(outDoc, srcPages[idx], transform);
        } else {
            const [copied] = await outDoc.copyPages(doc, [idx]);
            outDoc.addPage(copied);
        }

        if (idx % 8 === 7) {
            await new Promise((resolve) => setImmediate(resolve));
        }
    }

    const resultBytes = await outDoc.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
    console.log(`✅ Processed PDF size: ${(resultBytes.length / 1024).toFixed(1)}KB`);
    return resultBytes;
}

async function processRemotePdfWithRecipe(pdfSource, recipe) {
    try {
        let resolvedSource = pdfSource;
        if (typeof resolvedSource === 'string' && resolvedSource.startsWith('local-pdf:')) {
            try {
                const parsed = new URL(resolvedSource);
                const innerPath = parsed.searchParams.get('path');
                if (innerPath) resolvedSource = innerPath;
            } catch {}
        }

        let pdfBytes;
        const isLocalFile = typeof resolvedSource === 'string' && (resolvedSource.match(/^[A-Za-z]:[\\/]/) || resolvedSource.startsWith('/'));

        if (!isLocalFile) throw new Error('Recipe processor only accepts local file paths.');
        if (!fs.existsSync(resolvedSource)) throw new Error(`Local file not found: ${resolvedSource}`);

        console.log('📁 [RECIPE] Processing local file:', resolvedSource);
        pdfBytes = await fs.promises.readFile(resolvedSource);

        if (typeof recipe === 'string') {
            try { recipe = JSON.parse(recipe); } catch (e) { }
        }

        const processedBytes = await processPdfWithRecipe(pdfBytes, recipe);

        const timestamp = Date.now();
        const outputPath = path.join(TEMP_DIR, `processed_${timestamp}_${crypto.randomUUID().slice(0, 8)}.pdf`);
        await fs.promises.writeFile(outputPath, processedBytes);

        return { success: true, processedPath: outputPath, processed: true, originalSize: pdfBytes.length };

    } catch (error) {
        console.error('❌ Remote PDF processing failed:', error);
        return { success: false, error: error.message };
    }
}

function cleanupProcessedPdfs() {
    try {
        if (!fs.existsSync(TEMP_DIR)) return;
        const files = fs.readdirSync(TEMP_DIR);
        const now = Date.now();
        const maxAge = 60 * 60 * 1000;
        for (const file of files) {
            const filePath = path.join(TEMP_DIR, file);
            if (now - fs.statSync(filePath).mtime.getTime() > maxAge) fs.unlinkSync(filePath);
        }
    } catch (error) { console.error('⚠️ Cleanup error:', error); }
}

module.exports = {
    processPdfWithRecipe,
    processRemotePdfWithRecipe,
    cleanupProcessedPdfs,
    getPaperSize,
    PAPER_SIZES
};
