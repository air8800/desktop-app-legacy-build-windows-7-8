const fs = require('fs');
let code = fs.readFileSync('electron/main.js', 'utf8');

if (!code.includes('send-wa-message')) {
    code += `\n
ipcMain.handle('send-wa-message', async (event, jid, text) => {
    console.log('[MAIN IPC] Sending WA Message to:', jid);
    try {
        if (waBot) {
            await waBot.sendMessageWithTyping(jid, { text });
            return true;
        }
        return false;
    } catch (err) {
        console.error('Error sending WA message via IPC', err);
        return false;
    }
});\n`;
    fs.writeFileSync('electron/main.js', code);
    console.log('Added send-wa-message IPC to main.js');
} else {
    console.log('send-wa-message already exists');
}
