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

const recvPath = path.join(__dirname, '..', 'node_modules', '@whiskeysockets', 'baileys', 'lib', 'Socket', 'messages-recv.js');
if (fs.existsSync(recvPath)) {
    let recv = fs.readFileSync(recvPath, 'utf8');
    const recvNeedle = `            case 'link_code_companion_reg':
                const linkCodeCompanionReg = (0, WABinary_1.getBinaryNodeChild)(node, 'link_code_companion_reg');
                const ref = toRequiredBuffer((0, WABinary_1.getBinaryNodeChildBuffer)(linkCodeCompanionReg, 'link_code_pairing_ref'));`;
    const recvPatch = `            case 'link_code_companion_reg':
                const linkCodeCompanionReg = (0, WABinary_1.getBinaryNodeChild)(node, 'link_code_companion_reg');
                // The server sends an early notice with no stage. Only primary_hello carries the phone keys.
                if (!linkCodeCompanionReg || linkCodeCompanionReg.attrs.stage !== 'primary_hello') {
                    break;
                }
                const ref = toRequiredBuffer((0, WABinary_1.getBinaryNodeChildBuffer)(linkCodeCompanionReg, 'link_code_pairing_ref'));`;
    if (recv.includes(recvNeedle)) {
        recv = recv.replace(recvNeedle, recvPatch);
        fs.writeFileSync(recvPath, recv, 'utf8');
        console.log('[Patch] Patched Baileys messages-recv.js pairing stage check');
    } else if (recv.includes("linkCodeCompanionReg.attrs.stage !== 'primary_hello'")) {
        console.log('[Patch] Baileys messages-recv.js pairing stage check already present');
    } else {
        console.error('[Patch] messages-recv.js pairing handler did not match');
    }
}
