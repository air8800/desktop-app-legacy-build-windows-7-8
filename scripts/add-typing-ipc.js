const fs = require('fs');
let mainCode = fs.readFileSync('electron/main.js', 'utf8');

const oldIpc = `  ipcMain.handle('send-wa-message', async (event, jid, text) => {
      try {
          if (typeof whatsappBot !== "undefined" && whatsappBot && whatsappBot.sock) {
              await whatsappBot.sock.sendMessage(jid, { text });
              return true;
          }
          return false;
      } catch (e) {
          console.error('Error sending WA message via IPC', e);
          return false;
      }
  });`;

const newIpc = `  ipcMain.handle('send-wa-message', async (event, jid, text) => {
      try {
          if (typeof whatsappBot !== 'undefined' && whatsappBot && whatsappBot.sock) {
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

mainCode = mainCode.replace(oldIpc, newIpc);
fs.writeFileSync('electron/main.js', mainCode);
console.log('Added typing delay to IPC');
