const { compilePrintPdf } = require('./pdfCompiler');
const { processRemotePdfWithRecipe } = require('./recipeProcessor');
const { addCustomPaperSize } = require('./paperSizeConfig');

let port = null;
if (process.parentPort) {
  port = process.parentPort;
} else {
  try {
    const { parentPort } = require('worker_threads');
    port = parentPort || null;
  } catch {
    port = null;
  }
}

const sendReply = (payload) => {
  if (!port) return;
  if (typeof port.postMessage === 'function') {
    port.postMessage(payload);
  }
};

const handleRequest = async (msg) => {
  const { id, task, payload } = msg || {};
  if (!id) return;

  try {
    let result;
    if (task === 'compilePrintPdf') {
      if (Array.isArray(payload?.options?.customPaperSizes)) {
        payload.options.customPaperSizes.forEach(addCustomPaperSize);
      }
      result = await compilePrintPdf(payload.inputPath, payload.options || {});
    } else if (task === 'processRecipePdf') {
      result = await processRemotePdfWithRecipe(payload.pdfSource, payload.recipe);
    } else {
      throw new Error(`Unknown PDF worker task: ${task}`);
    }
    sendReply({ id, success: true, result });
  } catch (error) {
    sendReply({
      id,
      success: false,
      error: error && error.message ? error.message : String(error)
    });
  }
};

if (port) {
  port.on('message', (event) => {
    const data = event && event.data !== undefined ? event.data : event;
    void handleRequest(data);
  });
}
