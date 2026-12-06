const fs = require('fs');
const path = require('path');
const os = require('os');

const appName = "PrintGet Shop Manager"; // We saw this from test_queries.js
const userDataPath = path.join(os.homedir(), 'AppData', 'Roaming', appName);
const authDir = path.join(userDataPath, 'whatsapp-auth');

console.log('Checking auth dir:', authDir);

if (fs.existsSync(authDir)) {
    console.log('Deleting auth dir to reset session...');
    fs.rmSync(authDir, { recursive: true, force: true });
    console.log('Deleted successfully.');
} else {
    console.log('Auth dir not found. No old session to delete.');
}
