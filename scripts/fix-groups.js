const fs = require('fs');

let botCode = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const oldHandleMessage = `    async handleMessage(msg) {
        const sender = msg.key.remoteJid;

        // ===== DEBUG: Dump everything to find where the real phone number is =====
        console.log('[WA-DEBUG] ========== INCOMING MESSAGE ==========');`;

const newHandleMessage = `    async handleMessage(msg) {
        const sender = msg.key.remoteJid;
        
        // CRITICAL: NEVER reply to Group Chats
        if (sender && sender.endsWith('@g.us')) {
            console.log('[WA] Ignoring message from group chat:', sender);
            return;
        }

        // ===== DEBUG: Dump everything to find where the real phone number is =====
        console.log('[WA-DEBUG] ========== INCOMING MESSAGE ==========');`;

botCode = botCode.replace(oldHandleMessage, newHandleMessage);

fs.writeFileSync('electron/whatsappBot.js', botCode);
console.log('Fixed groups in whatsappBot.js');
