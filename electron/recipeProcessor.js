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
    PDFArray,
    PDFOperator,
    PDFContentStream,
    asPDFNumber
} = require('pdf-lib');
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const https = require('https');
const http = require('http');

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
 * Apply transformations directly to the page using CTM (Current Transformation Matrix)
 * This modifies the existing content stream.
 */
function applyPageTransforms(page, recipePage, doc) {
    const transforms = recipePage.transforms || {};
    const mediaBox = page.getMediaBox();
    const origW = mediaBox.width;
    const origH = mediaBox.height;
    const pageX = mediaBox.x;
    const pageY = mediaBox.y;

    const rotation = transforms.rotation || 0;
    const scale = (transforms.scale || 100) / 100;
    const offsetX = transforms.offsetX || 0;
    const offsetY = transforms.offsetY || 0;
    const crop = transforms.crop;
    const fitCropToPage = recipePage.fitCropToPage !== false;

    console.log(`📄 Applying Transforms (In-Place) to Page ${recipePage.pageNumber}:`, {
        rotation, scale, offsetX, offsetY, crop, fitCropToPage
    });

    // Calculate Matrix
    const matrix = calculateTransformMatrix(rotation, scale, crop, origW, origH, origW, origH, pageX, pageY, offsetX, offsetY, fitCropToPage);

    const ops = [];

    // 1. CTM Injection (cm)
    console.log(`  🔄 Injecting Matrix: [${matrix.join(', ')}]`);
    ops.push(PDFOperator.of('cm', matrix.map(n => PDFNumber.of(n))));

    // 2. Clipping Path (for Crop)
    if (crop) {
        // Crop Rect in ORIGINAL coordinates
        const cropX = crop.x * origW;
        const cropY = (1 - crop.y - crop.height) * origH; // Flip Y? Usually yes.
        const cropW = crop.width * origW;
        const cropH = crop.height * origH;

        console.log(`  ✂️ Injecting Clip: x=${cropX.toFixed(1)}, y=${cropY.toFixed(1)}, w=${cropW.toFixed(1)}, h=${cropH.toFixed(1)}`);

        ops.push(PDFOperator.of('re', [
            asPDFNumber(cropX), asPDFNumber(cropY), asPDFNumber(cropW), asPDFNumber(cropH)
        ]));
        ops.push(PDFOperator.of('W')); // Clip
        ops.push(PDFOperator.of('n')); // End path (no stroke/fill)
    }

    // Prepend operators to the page content stream
    const contentStream = PDFContentStream.of(doc.context.obj({}), ops);
    const streamRef = doc.context.register(contentStream);
    const pageNode = page.node;
    const contents = pageNode.Contents();

    if (!contents) {
        pageNode.set(PDFName.of('Contents'), streamRef);
    } else if (contents instanceof PDFArray) {
        contents.insert(0, streamRef);
    } else {
        const newContents = doc.context.obj([streamRef, contents]);
        pageNode.set(PDFName.of('Contents'), newContents);
    }
}

async function processPdfWithRecipe(pdfBytes, recipe) {
    try {
        console.log('🔄 Processing PDF (Direct Mode - No Normalization)...');

        if (typeof recipe === 'string') {
            try { recipe = JSON.parse(recipe); } catch (e) { }
        }

        const doc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
        const pageCount = doc.getPageCount();

        // Process only pages with edits
        if (recipe && recipe.pages) {
            for (const recipePage of recipe.pages) {
                if (!recipePage.hasEdits) continue;

                const idx = recipePage.pageNumber - 1;
                if (idx >= 0 && idx < pageCount) {
                    const page = doc.getPage(idx);
                    applyPageTransforms(page, recipePage, doc);
                }
            }
        }

        // Apply transformations if there are any settings (global or overrides)
        const checkTransform = (setting, defaultValue) => {
            if (!setting) return false;
            if (typeof setting === 'object' && 'global' in setting) {
                if (setting.global !== defaultValue) return true;
                if (setting.overrides && Object.keys(setting.overrides).length > 0) return true;
                return false;
            }
            return setting !== defaultValue;
        };

        const hasTransformations = recipe && (
            checkTransform(recipe.contentScale, 1.0) ||
            checkTransform(recipe.contentRotation, 0) ||
            checkTransform(recipe.contentOffsetX, 0) ||
            checkTransform(recipe.contentOffsetY, 0) ||
            checkTransform(recipe.contentCrop, null)
        );

        if (hasTransformations) {
            console.log('🔄 Applying recipe transformations');

            const currentPages = doc.getPages();
            for (let i = 0; i < currentPages.length; i++) {
                const pageNum = i + 1;
                const page = currentPages[i];
                
                const getPageSetting = (setting, defaultValue) => {
                    if (!setting) return defaultValue;
                    if (typeof setting === 'object' && 'global' in setting) {
                        return setting.overrides && setting.overrides[pageNum] !== undefined 
                            ? setting.overrides[pageNum] 
                            : setting.global;
                    }
                    return setting;
                };

                const recipePage = {
                    pageNumber: pageNum,
                    fitCropToPage: true,
                    transforms: {
                        rotation: getPageSetting(recipe.contentRotation, 0),
                        scale: getPageSetting(recipe.contentScale, 1.0) * 100,
                        offsetX: getPageSetting(recipe.contentOffsetX, 0),
                        offsetY: getPageSetting(recipe.contentOffsetY, 0),
                        crop: getPageSetting(recipe.contentCrop, null)
                    }
                };
                applyPageTransforms(page, recipePage, doc);
                if (i % 8 === 7) {
                    await new Promise((resolve) => setImmediate(resolve));
                }
            }
        }

        // Remove excluded pages or keep only selectedPages (must remove from highest index to lowest)
        const pagesToRemoveSet = new Set();
        if (recipe && recipe.excludedPages && Array.isArray(recipe.excludedPages)) {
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

        if (pagesToRemoveSet.size > 0 && pagesToRemoveSet.size < pageCount) {
            const pagesToRemove = Array.from(pagesToRemoveSet).sort((a, b) => b - a);
            for (const idx of pagesToRemove) {
                doc.removePage(idx);
            }
        }

        const resultBytes = await doc.save({ useObjectStreams: pdfBytes.length <= 5 * 1024 * 1024 });
        console.log(`✅ Processed PDF size (compressed): ${(resultBytes.length / 1024).toFixed(1)}KB`);
        return resultBytes;

    } catch (e) {
        console.error('❌ Processing failed:', e);
        return pdfBytes;
    }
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
