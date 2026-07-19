const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `} catch (e) {
              console.error('[PhonePe] Payment cost calculation error in Dashboard:', e);
            }`;

const replacement = `} catch (e: any) {
              console.error('[PhonePe] Payment cost calculation error in Dashboard:', e);
              if (window.electron?.sendWaMessage && wj.senderJid) {
                  window.electron.sendWaMessage(wj.senderJid, \`[DEBUG] Calculation Error Caught: \${e.message || String(e)}\`).catch(() => {});
              }
            }`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Successfully patched Dashboard.tsx to send error to WA');
} else {
    console.log('Could not find target in Dashboard.tsx');
}
