const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `const isReadyForPayment = wj.status === 'READY' && !wj.settings?.needsEdit;`;
const replacement = `const isReadyForPayment = wj.status === 'READY' && !wj.settings?.needsEdit;
        try { window.electron?.sendWaMessage(wj.senderJid, \`[DEBUG] processWaJobs step 1: isReady=\${isReadyForPayment}, sbId=\${sbId}\`).catch(()=>{}); } catch(e){}
`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Patched step 1');
} else {
    console.log('Not found step 1');
}

const target2 = `const { data: configs } = await getCostConfigs(currentShopId);`;
const replacement2 = `try { window.electron?.sendWaMessage(wj.senderJid, \`[DEBUG] processWaJobs step 2: Fetching configs...\`).catch(()=>{}); } catch(e){}
const { data: configs } = await getCostConfigs(currentShopId);`;

if (code.includes(target2)) {
    code = code.replace(target2, replacement2);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Patched step 2');
} else {
    console.log('Not found step 2');
}
