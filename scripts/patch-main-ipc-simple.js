const fs = require('fs');
let code = fs.readFileSync('electron/main.js', 'utf8');

const target = `await whatsappBot.sock.sendMessage(jid, { text });`;
const replacement = `await whatsappBot.sendMessageWithTyping(jid, { text });`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('electron/main.js', code);
    console.log('Successfully patched send-wa-message to use sendMessageWithTyping');
} else {
    console.log('Could not find target block in main.js');
}
