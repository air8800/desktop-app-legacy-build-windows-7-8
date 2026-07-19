const fs = require('fs');
let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const target = `const processWaJobs = (newJobs: any[]) => {`;
const replacement = `const processWaJobs = (newJobs: any[]) => {
    console.log('[DASHBOARD-DEBUG] processWaJobs called with', newJobs?.length, 'jobs');`;

if (code.includes(target)) {
    code = code.replace(target, replacement);
    fs.writeFileSync('src/pages/Dashboard.tsx', code);
    console.log('Patched');
} else {
    console.log('Not found');
}
