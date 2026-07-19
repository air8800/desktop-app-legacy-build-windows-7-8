const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const oldLogic = `      const sbId = waToSupabaseIdMapRef.current.get(wj.id);
      if (sbId) {`;

const newLogic = `      const sbId = waToSupabaseIdMapRef.current.get(wj.id);
      console.log(\`[DASHBOARD-DEBUG] Job \${wj.id} (Status: \${wj.status}) -> sbId: \${sbId}\`);
      if (sbId) {`;

const oldLogic2 = `        if (isReadyForPayment && paymentSentRef.current.get(wj.id) !== currentSettings) {`;

const newLogic2 = `        console.log(\`[DASHBOARD-DEBUG] Job \${wj.id} isReadyForPayment: \${isReadyForPayment}, currentSettings: \${currentSettings}, previous: \${paymentSentRef.current.get(wj.id)}\`);
        if (isReadyForPayment && paymentSentRef.current.get(wj.id) !== currentSettings) {`;

code = code.replace(oldLogic, newLogic);
code = code.replace(oldLogic2, newLogic2);
fs.writeFileSync('src/pages/Dashboard.tsx', code);
console.log('Added debug logs to Dashboard.tsx');
