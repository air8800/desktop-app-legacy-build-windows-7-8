const fs = require('fs');

// 1. Update whatsappBot.js
let botCode = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const typingMethod = `    async sendMessageWithTyping(jid, message) {
        if (!this.sock) return;
        try {
            await this.sock.sendPresenceUpdate('composing', jid);
            await new Promise(r => setTimeout(r, 800)); // 800ms natural delay
            await this.sock.sendPresenceUpdate('paused', jid);
            return await this.sock.sendMessage(jid, message);
        } catch (e) {
            console.error('[WA] Error in sendMessageWithTyping:', e);
            return await this.sock.sendMessage(jid, message).catch(err => console.error(err));
        }
    }

    async sendNextPoll(sender, jobId) {`;

botCode = botCode.replace('    async sendNextPoll(sender, jobId) {', typingMethod);

// Replace all this.sock.sendMessage(sender, ...) with this.sendMessageWithTyping(sender, ...)
// but not in sendMessageWithTyping itself!
botCode = botCode.replace(/this\.sock\.sendMessage\(batch\.senderJid,/g, 'this.sendMessageWithTyping(batch.senderJid,');
botCode = botCode.replace(/this\.sock\.sendMessage\(sender,/g, 'this.sendMessageWithTyping(sender,');

fs.writeFileSync('electron/whatsappBot.js', botCode);
console.log('Updated whatsappBot.js');

// 2. Update main.js IPC handler
let mainCode = fs.readFileSync('electron/main.js', 'utf8');

const newIpcHandler = `ipcMain.handle('send-wa-message', async (event, jid, text) => {
  if (waBot && waBot.sock) {
    try {
      await waBot.sock.sendPresenceUpdate('composing', jid);
      await new Promise(r => setTimeout(r, 800));
      await waBot.sock.sendPresenceUpdate('paused', jid);
      await waBot.sock.sendMessage(jid, { text });
      return true;
    } catch (error) {
      console.error('Failed to send WA message via typing:', error);
      try {
          await waBot.sock.sendMessage(jid, { text });
          return true;
      } catch(e) {}
      return false;
    }
  }
  return false;
});`;

mainCode = mainCode.replace(/ipcMain\.handle\('send-wa-message', async \(event, jid, text\) => \{[\s\S]*?return false;\n\}\);/, newIpcHandler);
fs.writeFileSync('electron/main.js', mainCode);
console.log('Updated main.js');
