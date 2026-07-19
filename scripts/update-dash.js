const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

// Replace paymentSentRef Set to Map
code = code.replace(/const paymentSentRef = useRef<Set<string>>\(new Set\(\)\);/, 'const paymentSentRef = useRef<Map<string, string>>(new Map());');

// Replace the condition
const oldCondition = `if (isReadyForPayment && !paymentSentRef.current.has(wj.id)) {
          paymentSentRef.current.add(wj.id);`;

const newCondition = `const currentSettings = JSON.stringify(wj.settings || {});
        if (isReadyForPayment && paymentSentRef.current.get(wj.id) !== currentSettings) {
          paymentSentRef.current.set(wj.id, currentSettings);`;

code = code.replace(oldCondition, newCondition);

// Replace the message block
const oldMsgBlock = `                  const redirectUrl = \`https://printget.in/api/wa-pay?jobId=\${wj.id}\`;
                  const msg = \`✅ Calculation Complete: Rs \${calculatedCost.toFixed(2)}\\n\\nTo start printing instantly, please tap here to pay securely:\\n\${redirectUrl}\`;`;

const newMsgBlock = `                  const redirectUrl = \`https://printget.in/api/wa-pay?jobId=\${wj.id}&t=\${Date.now()}\`;
                  const filesCount = wj.filesCount || 1;
                  const layoutText = wj.settings?.pages_per_sheet > 1 ? wj.settings.pages_per_sheet + ' Pages/Sheet' : 'Normal';
                  const msg = \`✅ Calculation Complete: Rs \${calculatedCost.toFixed(2)}\\n\\n📄 Your Order Summary:\\n- Files: \${filesCount}\\n- Pages: \${totalPages * copies}\\n- Settings: \${colorMode}, \${layoutText}, \${sides}, \${paperSize}\\n\\n⚠️ Note: You can still change your print settings by editing your votes on the polls above. Any changes made will automatically generate a new payment link.\\nTo cancel this order entirely, select Option 4 in the 1st poll.\\n\\nTo start printing instantly, tap here to pay securely:\\n\${redirectUrl}\`;`;

code = code.replace(oldMsgBlock, newMsgBlock);

fs.writeFileSync('src/pages/Dashboard.tsx', code);
console.log('Successfully updated Dashboard.tsx');
