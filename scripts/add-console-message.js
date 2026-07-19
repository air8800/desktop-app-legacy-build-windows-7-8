const fs = require('fs');
let code = fs.readFileSync('electron/main.js', 'utf8');

const target = `mainWindow.loadURL(`;

if (code.includes(target)) {
    const lines = code.split('\n');
    const idx = lines.findIndex(l => l.includes(target));
    
    if (idx !== -1 && !code.includes('console-message')) {
        lines.splice(idx + 1, 0, `  mainWindow.webContents.on('console-message', (event, level, message, line, sourceId) => {
      console.log('[RENDERER]', message);
  });`);
        fs.writeFileSync('electron/main.js', lines.join('\n'));
        console.log('Added console-message listener');
    } else {
        console.log('Already added or not found');
    }
}
