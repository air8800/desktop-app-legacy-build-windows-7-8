const fs = require('fs');
let code = fs.readFileSync('electron/main.js', 'utf8');

const target = `  ipcMain.handle('send-wa-message', async (event, jid, text) => {
      try {
          if (typeof whatsappBot !== "undefined" && whatsappBot && whatsappBot.sock) {
              await whatsappBot.sock.sendMessage(jid, { text });
              return true;
          }
          return false;
      } catch (e) {`;

const replacement = `  ipcMain.handle('send-wa-message', async (event, jid, text) => {
      try {
          if (typeof whatsappBot !== "undefined" && whatsappBot && whatsappBot.sock) {
              await whatsappBot.sendMessageWithTyping(jid, { text });
              return true;
          }
          return false;
      } catch (e) {`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('electron/main.js', code);
    console.log('Successfully patched send-wa-message to use sendMessageWithTyping');
} else {
    console.log('Could not find target block in main.js');
}
