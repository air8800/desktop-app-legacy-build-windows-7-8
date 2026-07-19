const fs = require('fs');
let code = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const oldLogic = `                    } else if (job.status === 'CONFIGURING') {
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendMessageWithTyping(batch.senderJid, { text: "✅ File appended successfully! Please continue answering the polls above." });
                    } else if (job.status === 'READY') {`;

const newLogic = `                    } else if (job.status === 'CONFIGURING') {
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendMessageWithTyping(batch.senderJid, { text: "✅ File appended successfully! Please select an option below to continue:" });
                        setTimeout(() => {
                            this.sendNextPoll(batch.senderJid, job.id);
                        }, 500);
                    } else if (job.status === 'READY') {`;

code = code.replace(oldLogic, newLogic);
fs.writeFileSync('electron/whatsappBot.js', code);
console.log('Fixed CONFIGURING append to resend poll');
