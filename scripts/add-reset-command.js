const fs = require('fs');
let code = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const oldLogic = `            if (!isImage && !isDocument) {
                if (msg.message?.conversation || msg.message?.extendedTextMessage?.text) {
                    const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text;`;

const newLogic = `            if (!isImage && !isDocument) {
                if (msg.message?.conversation || msg.message?.extendedTextMessage?.text) {
                    const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text;
                    
                    if (text && (text.toLowerCase() === 'reset' || text.toLowerCase() === 'cancel')) {
                        const allSenderJobs = Array.from(this.jobs.values()).filter(j => (j.senderJid === sender || sender.includes(j.senderJid.split('@')[0])));
                        const activeJob = allSenderJobs.find(j => j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY');
                        if (activeJob) {
                            this.jobs.delete(activeJob.id);
                            this.saveJobs();
                            this.broadcastJobs();
                            this.sendMessageWithTyping(sender, { text: "✅ Your pending order has been cancelled. Please send a new PDF or Image to start a fresh order." });
                            console.log(\`[WA] Cancelled job \${activeJob.id} via user reset command\`);
                            return;
                        }
                    }`;

code = code.replace(oldLogic, newLogic);
fs.writeFileSync('electron/whatsappBot.js', code);
console.log('Added Reset command');
