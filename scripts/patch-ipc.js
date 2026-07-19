const fs = require('fs');
let mainCode = fs.readFileSync('electron/main.js', 'utf8');

const newIpc = `ipcMain.handle('send-wa-message', async (event, jid, text) => {
    console.log('[MAIN IPC] Sending WA Message to:', jid);
    try {
        if (whatsappBot && whatsappBot.sock) {
            await whatsappBot.sock.sendPresenceUpdate('composing', jid);
            await new Promise(r => setTimeout(r, 800));
            await whatsappBot.sock.sendPresenceUpdate('paused', jid);
            await whatsappBot.sock.sendMessage(jid, { text });
            return true;
        }
        return false;
    } catch (e) {
        console.error('Error sending WA message via IPC', e);
        return false;
    }
});`;

mainCode = mainCode.replace(/ipcMain\.handle\('send-wa-message'[\s\S]*?return false;\n\s*\}\n\s*\);\n/, newIpc + '\n');
fs.writeFileSync('electron/main.js', mainCode);
console.log('Patched main.js');
