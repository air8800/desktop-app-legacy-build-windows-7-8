/**
 * Download Manager for PDF files
 * Handles background downloading with progress tracking, pause/resume, and cleanup
 */

const fs = require('fs');
const path = require('path');
const os = require('os');
const fetch = require('node-fetch');

class DownloadManager {
    constructor() {
        this.downloads = new Map(); // jobId -> download info
        this.downloadedFiles = new Map(); // jobId -> file info
        this.tempDir = path.join(os.tmpdir(), 'xerox-print-jobs');
        this.stateFile = path.join(this.tempDir, 'download-state.json');
        this.mainWindow = null;
        this.ensureTempDir();
        this.loadState();
    }

    setMainWindow(win) {
        this.mainWindow = win;
    }

    ensureTempDir() {
        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }
    }

    loadState() {
        try {
            if (fs.existsSync(this.stateFile)) {
                const data = fs.readFileSync(this.stateFile, 'utf8');
                const state = JSON.parse(data);

                // Restore downloaded files map
                if (state.downloadedFiles) {
                    for (const [jobId, info] of Object.entries(state.downloadedFiles)) {
                        // Only add if file still exists
                        if (fs.existsSync(info.filePath)) {
                            this.downloadedFiles.set(jobId, info);
                        }
                    }
                }
                console.log(`📦 [DownloadManager] Restored ${this.downloadedFiles.size} downloaded files from state`);
            }
        } catch (error) {
            console.error('Failed to load download state:', error);
        }
    }

    saveState() {
        try {
            const state = {
                downloadedFiles: Object.fromEntries(this.downloadedFiles)
            };
            fs.writeFileSync(this.stateFile, JSON.stringify(state, null, 2));
        } catch (error) {
            console.error('Failed to save download state:', error);
        }
    }

    /**
     * Get local file path if already downloaded
     * @param {string} jobId - Job ID to check
     * @returns {string|null} File path or null if not downloaded
     */
    getDownloadedPath(jobId) {
        const info = this.downloadedFiles.get(jobId);
        if (info && fs.existsSync(info.filePath)) {
            return info.filePath;
        }
        return null;
    }

    /**
     * Start downloading a file for a job
     */
    async startDownload(jobId, fileUrl, filename) {
        // Check if already downloading or downloaded
        if (this.downloads.has(jobId)) {
            const existing = this.downloads.get(jobId);
            if (existing.status === 'paused') {
                return this.resumeDownload(jobId);
            }
            return { success: false, error: 'Already downloading' };
        }

        if (this.downloadedFiles.has(jobId)) {
            const existing = this.downloadedFiles.get(jobId);
            if (fs.existsSync(existing.filePath)) {
                return { success: true, filePath: existing.filePath, cached: true };
            }
            this.downloadedFiles.delete(jobId);
        }

        // Create unique filename
        const timestamp = Date.now();
        const ext = path.extname(filename);
        const base = path.basename(filename, ext).replace(/[^a-zA-Z0-9]/g, '_').substring(0, 50);
        const uniqueFilename = `${base}_${timestamp}${ext}`;
        const filePath = path.join(this.tempDir, uniqueFilename);

        // Initialize download tracking
        const downloadInfo = {
            jobId,
            filename,
            fileUrl,
            filePath,
            status: 'downloading',
            progress: 0,
            loaded: 0,
            total: 0,
            speed: 0,
            startedAt: Date.now(),
            controller: null,
            error: null
        };

        this.downloads.set(jobId, downloadInfo);
        this.emitUpdate();

        try {
            await this._performDownload(downloadInfo);
            return { success: true, filePath };
        } catch (error) {
            downloadInfo.status = 'error';
            downloadInfo.error = error.message;
            this.emitUpdate();
            return { success: false, error: error.message };
        }
    }

    async _performDownload(info, resumeFrom = 0) {
        const partialPath = info.partialPath || (info.filePath + '.partial');
        info.partialPath = partialPath;
        let writeStream = null;

        try {
            console.log('📥 Starting download:', info.filename, resumeFrom > 0 ? `(resuming from ${resumeFrom})` : '');

            const abortController = typeof AbortController !== 'undefined' ? new AbortController() : null;
            info.controller = abortController;

            // Use Range header if resuming
            const headers = {};
            if (resumeFrom > 0) {
                headers['Range'] = `bytes=${resumeFrom}-`;
            }

            const fetchOpts = { headers };
            if (abortController) fetchOpts.signal = abortController.signal;

            const response = await fetch(info.fileUrl, fetchOpts);

            if (!response.ok) {
                throw new Error(`HTTP ${response.status}`);
            }

            // If server ignored Range (200 instead of 206), restart file from 0 cleanly instead of corrupting
            const isResumedAppend = resumeFrom > 0 && response.status === 206;
            const effectiveStart = isResumedAppend ? resumeFrom : 0;

            const contentLength = parseInt(response.headers.get('content-length') || '0', 10);
            const total = isResumedAppend ? effectiveStart + contentLength : contentLength;
            info.total = total;

            writeStream = fs.createWriteStream(partialPath, { flags: isResumedAppend ? 'a' : 'w' });
            let loaded = effectiveStart;
            let lastLoaded = effectiveStart;
            let lastTime = Date.now();

            for await (const chunk of response.body) {
                if (info.status === 'cancelled') {
                    throw new Error('Cancelled');
                }
                if (info.status === 'paused') {
                    await new Promise((resolve) => writeStream.end(resolve));
                    writeStream = null;
                    info.partialSize = loaded;
                    console.log('⏸️ Paused download:', info.filename, 'at', loaded, 'bytes');
                    return;
                }

                if (!writeStream.write(chunk)) {
                    await new Promise((resolve) => writeStream.once('drain', resolve));
                }
                loaded += chunk.length;
                info.loaded = loaded;
                info.progress = total > 0 ? Math.round((loaded / total) * 100) : 0;

                const now = Date.now();
                const timeDiff = (now - lastTime) / 1000;
                if (timeDiff >= 0.5) {
                    info.speed = Math.round((loaded - lastLoaded) / timeDiff);
                    lastLoaded = loaded;
                    lastTime = now;
                }

                this.emitUpdate();
            }

            await new Promise((resolve, reject) => {
                writeStream.on('error', reject);
                writeStream.end(resolve);
            });
            writeStream = null;

            if (fs.existsSync(info.filePath)) {
                fs.unlinkSync(info.filePath);
            }
            fs.renameSync(partialPath, info.filePath);

            info.status = 'completed';
            info.progress = 100;
            info.controller = null;

            this.downloadedFiles.set(info.jobId, {
                jobId: info.jobId,
                filename: info.filename,
                filePath: info.filePath,
                fileUrl: info.fileUrl,
                size: loaded,
                downloadedAt: Date.now(),
                printed: false
            });

            this.downloads.delete(info.jobId);
            this.saveState();
            this.emitUpdate();
            console.log('✅ Download complete:', info.filename);
        } catch (error) {
            if (writeStream) {
                try { writeStream.destroy(); } catch {}
            }
            info.controller = null;
            if (info.status === 'paused') {
                info.partialSize = fs.existsSync(partialPath) ? fs.statSync(partialPath).size : (info.partialSize || 0);
                console.log('⏸️ Download stream paused cleanly:', info.filename, 'at', info.partialSize);
                return;
            }
            console.error('❌ Download failed:', info.filename, error.message);
            throw error;
        }
    }

    pauseDownload(jobId) {
        const info = this.downloads.get(jobId);
        if (info && info.status === 'downloading') {
            info.status = 'paused';
            if (info.controller) {
                try { info.controller.abort(); } catch {}
            }
            this.emitUpdate();
            return { success: true };
        }
        return { success: false, error: 'Not downloading' };
    }

    resumeDownload(jobId) {
        const info = this.downloads.get(jobId);
        if (info && info.status === 'paused') {
            info.status = 'downloading';
            this.emitUpdate();

            const resumeFrom = info.partialPath && fs.existsSync(info.partialPath)
                ? fs.statSync(info.partialPath).size
                : (info.partialSize || 0);

            this._performDownload(info, resumeFrom).then(() => {
                console.log('✅ Resume completed:', info.filename);
            }).catch(error => {
                info.status = 'error';
                info.error = error.message;
                this.emitUpdate();
            });

            return { success: true };
        }
        return { success: false, error: 'Not paused' };
    }

    cancelDownload(jobId) {
        const info = this.downloads.get(jobId);
        if (info) {
            info.status = 'cancelled';
            if (info.controller) {
                try { info.controller.abort(); } catch {}
            }
            try {
                if (fs.existsSync(info.filePath)) fs.unlinkSync(info.filePath);
                if (info.partialPath && fs.existsSync(info.partialPath)) fs.unlinkSync(info.partialPath);
            } catch (e) { }
            this.downloads.delete(jobId);
            this.emitUpdate();
            return { success: true };
        }
        return { success: false, error: 'Not found' };
    }

    deleteDownloadedFile(jobId) {
        const info = this.downloadedFiles.get(jobId);
        if (info) {
            try {
                if (fs.existsSync(info.filePath)) {
                    fs.unlinkSync(info.filePath);
                }
            } catch (e) { }
            this.downloadedFiles.delete(jobId);
            this.saveState();
            this.emitUpdate();
            return { success: true };
        }
        return { success: false, error: 'Not found' };
    }

    markAsPrinted(jobId) {
        const info = this.downloadedFiles.get(jobId);
        if (info) {
            info.printed = true;
            info.printedAt = Date.now();
            this.emitUpdate();
            return { success: true };
        }
        return { success: false };
    }

    getFilePath(jobId) {
        const downloaded = this.downloadedFiles.get(jobId);
        if (downloaded && fs.existsSync(downloaded.filePath)) {
            return downloaded.filePath;
        }
        return null;
    }

    isDownloaded(jobId) {
        const downloaded = this.downloadedFiles.get(jobId);
        return downloaded && fs.existsSync(downloaded.filePath);
    }

    getActiveDownloads() {
        return Array.from(this.downloads.values());
    }

    getDownloadedFiles() {
        return Array.from(this.downloadedFiles.values()).filter(f => fs.existsSync(f.filePath));
    }

    getStatus() {
        return {
            downloading: this.getActiveDownloads(),
            downloaded: this.getDownloadedFiles()
        };
    }

    emitUpdate() {
        if (this.mainWindow && !this.mainWindow.isDestroyed()) {
            this.mainWindow.webContents.send('download-update', this.getStatus());
        }
    }

    // Smart cleanup: delete printed files older than 1 hour
    cleanupPrintedFiles(maxAgeMs = 60 * 60 * 1000) {
        const now = Date.now();
        let count = 0;

        for (const [jobId, info] of this.downloadedFiles) {
            if (info.printed && info.printedAt && (now - info.printedAt) > maxAgeMs) {
                try {
                    if (fs.existsSync(info.filePath)) {
                        fs.unlinkSync(info.filePath);
                    }
                } catch (e) { }
                this.downloadedFiles.delete(jobId);
                count++;
            }
        }

        this.saveState();
        this.emitUpdate();
        return count;
    }
}

module.exports = new DownloadManager();
