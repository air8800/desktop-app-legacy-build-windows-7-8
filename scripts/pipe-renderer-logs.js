const fs = require('fs');
let code = fs.readFileSync('electron/main.js', 'utf8');

const target = `  mainWindow.loadURL(url);`;
const replacement = `  mainWindow.loadURL(url);
  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
      console.log('[RENDERER]', message);
  });`;

if (!code.includes('console-message')) {
    code = code.replace(target, replacement);
    fs.writeFileSync('electron/main.js', code);
    console.log('Added renderer console logging');
} else {
    console.log('Renderer console logging already exists');
}
