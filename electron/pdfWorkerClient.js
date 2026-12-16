const path = require('path');

let electronUtilityProcess = null;
try {
  const electron = require('electron');
  if (electron && electron.utilityProcess) {
    electronUtilityProcess = electron.utilityProcess;
  }
} catch {
  electronUtilityProcess = null;
}

class PdfWorkerClient {
  constructor() {
    this.worker = null;
    this.mode = null; // 'utility' | 'thread'
    this.nextId = 1;
    this.pending = new Map();
    this.queue = Promise.resolve();
  }

  _rejectAllPending(reason) {
    for (const [, entry] of this.pending) {
      entry.reject(new Error(reason));
    }
    this.pending.clear();
  }

  _ensureWorker() {
    if (this.worker) return this.worker;

    const workerPath = path.join(__dirname, 'pdfWorker.js');

    if (electronUtilityProcess && typeof electronUtilityProcess.fork === 'function') {
      const child = electronUtilityProcess.fork(workerPath, [], {
        serviceName: 'PrintGet PDF Compiler'
      });
      child.on('message', (msg) => {
        if (!msg || !msg.id) return;
        const entry = this.pending.get(msg.id);
        if (!entry) return;
        this.pending.delete(msg.id);
        if (msg.success) entry.resolve(msg.result);
        else entry.reject(new Error(msg.error || 'PDF worker error'));
      });
      child.on('exit', (code) => {
        if (this.worker === child) {
          this.worker = null;
          this.mode = null;
          this._rejectAllPending(`PDF worker exited unexpectedly (code=${code})`);
        }
      });
      this.worker = child;
      this.mode = 'utility';
      return child;
    }

    // Fallback for standalone Node.js (uses worker_threads)
    const { Worker } = require('worker_threads');
    const thread = new Worker(workerPath);
    thread.on('message', (msg) => {
      if (!msg || !msg.id) return;
      const entry = this.pending.get(msg.id);
      if (!entry) return;
      this.pending.delete(msg.id);
      if (msg.success) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error || 'PDF thread error'));
    });
    thread.on('error', (err) => {
      if (this.worker === thread) {
        this.worker = null;
        this.mode = null;
        this._rejectAllPending(err?.message || 'PDF thread failed');
      }
    });
    thread.on('exit', (code) => {
      if (this.worker === thread) {
        this.worker = null;
        this.mode = null;
        this._rejectAllPending(`PDF thread exited unexpectedly (code=${code})`);
      }
    });
    this.worker = thread;
    this.mode = 'thread';
    return thread;
  }

  /**
   * Serializes heavy PDF compiles FIFO off the Main Process UI thread so older
   * Windows 7/8 PCs never thrash memory compiling 4 large PDFs simultaneously.
   */
  runTask(task, payload, fallbackFn) {
    const execQueued = async () => {
      try {
        const w = this._ensureWorker();
        const id = this.nextId++;
        return await new Promise((resolve, reject) => {
          this.pending.set(id, { resolve, reject });
          w.postMessage({ id, task, payload });
        });
      } catch (workerErr) {
        console.warn(`⚠️ [PdfWorker] Falling back to in-process execution for ${task}:`, workerErr.message);
        return await fallbackFn();
      }
    };

    const run = this.queue.then(execQueued, execQueued);
    this.queue = run.catch(() => {});
    return run;
  }

  compilePrintPdf(inputPath, options = {}) {
    return this.runTask(
      'compilePrintPdf',
      { inputPath, options },
      async () => {
        const { compilePrintPdf } = require('./pdfCompiler');
        return await compilePrintPdf(inputPath, options);
      }
    );
  }

  processRecipePdf(pdfSource, recipe) {
    return this.runTask(
      'processRecipePdf',
      { pdfSource, recipe },
      async () => {
        const { processRemotePdfWithRecipe } = require('./recipeProcessor');
        return await processRemotePdfWithRecipe(pdfSource, recipe);
      }
    );
  }

  shutdown() {
    if (!this.worker) return;
    try {
      if (this.mode === 'utility' && typeof this.worker.kill === 'function') {
        this.worker.kill();
      } else if (this.mode === 'thread' && typeof this.worker.terminate === 'function') {
        void this.worker.terminate();
      }
    } catch {
      // ignore shutdown error
    } finally {
      this.worker = null;
      this.mode = null;
      this._rejectAllPending('PDF worker shut down');
    }
  }
}

module.exports = new PdfWorkerClient();
