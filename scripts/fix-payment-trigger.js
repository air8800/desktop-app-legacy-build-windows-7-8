const fs = require('fs');

let code = fs.readFileSync('src/pages/Dashboard.tsx', 'utf8');

const oldLine = `const currentSettings = JSON.stringify(wj.settings || {});`;
const newLine = `const currentSettings = JSON.stringify({ s: wj.settings || {}, c: wj.filesCount, p: wj.totalPages });`;

code = code.replace(oldLine, newLine);

fs.writeFileSync('src/pages/Dashboard.tsx', code);
console.log('Fixed Dashboard payment trigger for appended files.');
