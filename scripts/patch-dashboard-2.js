const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `unsubscribeWhatsapp = window.electron.onWhatsappJobs((data: any) => {`;
const replacement = `unsubscribeWhatsapp = window.electron.onWhatsappJobs((data: any) => {
        console.log('[DASHBOARD-DEBUG] Received whatsapp-jobs-update IPC!');`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Patched');
} else {
    console.log('Not found');
}
