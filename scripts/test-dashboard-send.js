const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `await window.electron.sendWaMessage(wj.senderJid, msg).catch(console.error);`;
const replacement = `console.log('[DASHBOARD-DEBUG] ABOUT TO SEND WA MESSAGE:', wj.senderJid);
                  const result = await window.electron.sendWaMessage(wj.senderJid, msg).catch((e: any) => {
                      console.error('[DASHBOARD-DEBUG] FAILED TO SEND WA MESSAGE:', e);
                      return false;
                  });
                  console.log('[DASHBOARD-DEBUG] WA MESSAGE SEND RESULT:', result);`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Added debug logs to sendWaMessage');
} else {
    console.log('Could not find target');
}
