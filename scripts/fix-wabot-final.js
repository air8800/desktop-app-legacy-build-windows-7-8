const fs = require('fs');
let code = fs.readFileSync('electron/main.js', 'utf8');
code = code.replace(/if\s*\(\s*waBot\s*&&\s*waBot\.sock\s*\)/g, 'if (typeof whatsappBot !== "undefined" && whatsappBot && whatsappBot.sock)');
code = code.replace(/await\s+waBot\.sock\.sendMessage/g, 'await whatsappBot.sock.sendMessage');
fs.writeFileSync('electron/main.js', code);
console.log('Successfully fixed waBot to whatsappBot!');
