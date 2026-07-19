const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `const result = await window.electron.sendWaMessage(wj.senderJid, msg).catch((e: any) => {
                      console.error('[DASHBOARD-DEBUG] FAILED TO SEND WA MESSAGE:', e);
                      return false;
                  });`;

const replacement = `const result = await window.electron.sendWaMessage(wj.senderJid, msg).catch((e: any) => {
                      console.error('[DASHBOARD-DEBUG] FAILED TO SEND WA MESSAGE:', e);
                      try { window.electron.sendWaMessage(wj.senderJid, '[DEBUG] sendWaMessage failed: ' + String(e)).catch(()=>{}) } catch(err){}
                      return false;
                  });`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Successfully patched Dashboard.tsx to send result error to WA');
} else {
    console.log('Could not find target in Dashboard.tsx');
}
