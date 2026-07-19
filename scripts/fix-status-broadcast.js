const fs = require('fs');
let code = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const oldLogic = `        // CRITICAL: NEVER reply to Group Chats
        if (sender && sender.endsWith('@g.us')) {
            console.log('[WA] Ignoring message from group chat:', sender);
            return;
        }`;

const newLogic = `        // CRITICAL: NEVER reply to Group Chats
        if (sender && sender.endsWith('@g.us')) {
            console.log('[WA] Ignoring message from group chat:', sender);
            return;
        }
        if (sender === 'status@broadcast') {
            return;
        }`;

code = code.replace(oldLogic, newLogic);
fs.writeFileSync('electron/whatsappBot.js', code);
console.log('Fixed status@broadcast in whatsappBot.js');
