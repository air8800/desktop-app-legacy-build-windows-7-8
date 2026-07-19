const fs = require('fs');
const path = require('path');

const targetPath = path.join(__dirname, '..', 'node_modules', '@whiskeysockets', 'baileys', 'lib', 'Utils', 'history.js');

if (fs.existsSync(targetPath)) {
    let content = fs.readFileSync(targetPath, 'utf8');
    
    const targetString = `    return {\n        chats,\n        contacts,\n        messages,\n        syncType: item.syncType,\n        progress: item.progress\n    };`;
    
    if (content.includes(targetString) && !content.includes('BACKDOOR PATCH: Extract LID mappings')) {
        const replacement = `    // BACKDOOR PATCH: Extract LID mappings
    if (item.phoneNumberToLidMappings && item.phoneNumberToLidMappings.length) {
        for (const mapping of item.phoneNumberToLidMappings) {
            if (mapping.pnJid && mapping.lidJid) {
                contacts.push({ 
                    id: mapping.pnJid, 
                    lidJid: mapping.lidJid 
                });
            }
        }
    }

    return {
        chats,
        contacts,
        messages,
        syncType: item.syncType,
        progress: item.progress
    };`;
        
        content = content.replace(targetString, replacement);
        fs.writeFileSync(targetPath, content, 'utf8');
        console.log('[Patch] Successfully patched Baileys history.js for LID mappings');
    } else {
        console.log('[Patch] Baileys history.js already patched or target string not found');
    }
} else {
    console.error('[Patch] Target file not found at:', targetPath);
}
