const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `const msg = \`✅ Calculation Complete: Rs \${calculatedCost.toFixed(2)}\\n\\n📄 Your Order Summary:\\n- Files: \${filesCount}\\n- Pages: \${totalPages * copies}\\n- Settings: \${colorMode}, \${layoutText}, \${sides}, \${paperSize}\\n\\n⚠️ Note: You can still change your print settings by editing your votes on the polls above. Any changes made will automatically generate a new payment link.\\nTo cancel this order entirely, select Option 4 in the 1st poll.\\n\\nTo start printing instantly, tap here to pay securely:\\n\${redirectUrl}\`;`;

const replacement = `const msg = \`✅ Calculation Complete: Rs \${calculatedCost.toFixed(2)}\\n\\n📄 Your Order Summary:\\n- Files: \${filesCount}\\n- Pages: \${totalPages * copies}\\n- Settings: \${colorMode}, \${layoutText}, \${sides}, \${paperSize}\\n\\n⚠️ Note: You can still change your print settings by editing your votes on the polls above. Any changes made will automatically generate a new payment link.\\nTo cancel this order entirely, select Option 4 in the 1st poll.\\n\\nTo start printing instantly, tap here to pay securely:\\n\${redirectUrl}\`;
                  
                  // WRITE TO DISK FOR DEBUGGING
                  try {
                      const logLine = \`[DASHBOARD-DEBUG] WA MESSAGE SEND RESULT for job \${wj.id}, isReady: \${isReadyForPayment}, cost: \${calculatedCost}, sbId: \${sbId}\\n\`;
                      window.electron?.writeLog \`\${logLine}\`; // We'll add this to preload if needed
                  } catch(e) {}
                  console.log('[DASHBOARD-DEBUG] ABOUT TO SEND WA MESSAGE:', wj.senderJid, 'msg:', msg);
`;

if (code.includes(target)) {
    console.log('Target found');
} else {
    console.log('Target not found');
}
