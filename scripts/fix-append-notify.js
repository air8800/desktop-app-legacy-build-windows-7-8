const fs = require('fs');
let code = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const oldLogic = `                    if (job.status === 'WAITING_FILES') {
                        job.status = 'CONFIGURING';
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendNextPoll(batch.senderJid, job.id); // Resume polls
                    } else {
                        this.saveJobs();
                        this.broadcastJobs();
                    }`;

const newLogic = `                    if (job.status === 'WAITING_FILES') {
                        job.status = 'CONFIGURING';
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendNextPoll(batch.senderJid, job.id); // Resume polls
                    } else if (job.status === 'CONFIGURING') {
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendMessageWithTyping(batch.senderJid, { text: "✅ File appended successfully! Please continue answering the polls above." });
                    } else if (job.status === 'READY') {
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendMessageWithTyping(batch.senderJid, { text: "✅ Extra file appended successfully! Generating updated payment link..." });
                    } else {
                        this.saveJobs();
                        this.broadcastJobs();
                    }`;

code = code.replace(oldLogic, newLogic);
fs.writeFileSync('electron/whatsappBot.js', code);
console.log('Fixed append notifications');
