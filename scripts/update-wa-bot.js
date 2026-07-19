const fs = require('fs');
let code = fs.readFileSync('electron/whatsappBot.js', 'utf8');

const processVoteReplacement = `    async processVote(job, sender, selectedOption, pollCreationMsg) {
        if (!job.lang) job.lang = 'en_mr';

        if (selectedOption.includes('हिंदी')) {
            job.lang = 'hi';
            this.saveJobs();
            return this.sendNextPoll(sender, job.id);
        }
        
        if (selectedOption.includes('Switch to English') || selectedOption.includes('हिंदी में बदलें')) {
            job.lang = selectedOption.includes('Switch to English') ? 'en_mr' : 'hi';
            this.saveJobs();
            return this.sendNextPoll(sender, job.id);
        }

        if (job.status === 'PAID') {
            await this.sock.sendMessage(sender, { text: "Sorry, this order has already been paid for and sent to the printer. Settings cannot be changed." });
            return;
        }

        if (selectedOption.includes('Start again') || selectedOption.includes('पुन्हा सुरू करा') || selectedOption.includes('फिर से शुरू करें')) {
            this.jobs.delete(job.id);
            this.saveJobs();
            this.broadcastJobs();
            await this.sock.sendMessage(sender, { text: "Order Cancelled. Please send ONLY the files that need the same settings, finish the order, and then send the next file." });
            return;
        }

        if (selectedOption.includes('Add more files') || selectedOption.includes('आणखी फाईल्स जोडा') || selectedOption.includes('और फ़ाइलें जोड़ें')) {
            job.status = 'WAITING_FILES';
            this.saveJobs();
            this.broadcastJobs();
            await this.sock.sendMessage(sender, { text: "Waiting... Please send your additional files now." });
            
            // Auto-resume if no files sent in 2 mins
            setTimeout(() => {
                const checkJob = this.jobs.get(job.id);
                if (checkJob && checkJob.status === 'WAITING_FILES') {
                    checkJob.status = 'CONFIGURING';
                    this.saveJobs();
                    this.sendNextPoll(sender, checkJob.id);
                }
            }, 120000);
            return;
        }

        const standardValue = mapOptionToStandard(selectedOption);
        
        // Infer poll step from the option chosen so edits work universally
        let updatedPoll = false;
        if (standardValue === 'Color' || standardValue === 'B&W') {
            job.settings.color = standardValue;
            if (job.pollStep <= 0) job.pollStep = 1;
            updatedPoll = true;
        } else if (standardValue === 'Normal' || standardValue === 'Booklet' || standardValue === 'Micro') {
            if (standardValue === 'Normal') job.settings.pages_per_sheet = 1;
            if (standardValue === 'Booklet') job.settings.pages_per_sheet = 2;
            if (job.pollStep <= 1) job.pollStep = standardValue === 'Micro' ? 1.5 : 2;
            updatedPoll = true;
        } else if (standardValue === 4 || standardValue === 6 || standardValue === 9) {
            job.settings.pages_per_sheet = parseInt(standardValue) || 4;
            if (job.pollStep <= 1.5) job.pollStep = 2;
            updatedPoll = true;
        } else if (standardValue === 'Single Sided' || standardValue === 'Double Sided') {
            job.settings.sides = standardValue;
            if (job.pollStep <= 2) job.pollStep = 3;
            updatedPoll = true;
        } else if (['A4', 'A3', 'Legal', 'Letter'].includes(standardValue)) {
            job.settings.size = standardValue;
            if (job.pollStep <= 3) job.pollStep = 5;
            updatedPoll = true;
        } else if (standardValue === 'Yes' || standardValue === 'No') {
            job.settings.needsEdit = standardValue === 'Yes';
            job.status = 'READY';
            job.pollStep = 5;
            updatedPoll = true;
        }

        if (updatedPoll) {
            this.saveJobs();
            this.broadcastJobs();
            
            if (job.status === 'READY') {
                if (job.settings.needsEdit) {
                    const d = DICT[job.lang] || DICT['en_mr'];
                    const magicLink = \`https://printget.in/shop/\${this.shopConfig.shopId || ''}?wa_job_id=\${job.id}\`;
                    await this.sock.sendMessage(sender, { text: d.magicLink.replace('{link}', magicLink) });
                }
                // The Dashboard will handle generating the payment link on state change.
                return;
            }
            this.sendNextPoll(sender, job.id);
        }
    }`;

const checkAndFinalizeBatchReplacement = `    async checkAndFinalizeBatch(batch) {
        const allDone = batch.files.every(f => f.status === 'ready' || f.status === 'error');
        if (!allDone) return;

        if (this.pendingBatches.get(batch.senderJid) === batch) {
            this.pendingBatches.delete(batch.senderJid);
        }

        const validFiles = batch.files.filter(f => f.status === 'ready' && f.buffer);
        if (validFiles.length === 0) {
            await this.sock.sendMessage(batch.senderJid, { text: '❌ Failed to process your uploaded files. Please try again.' });
            return;
        }

        try {
            const { PDFDocument } = require('pdf-lib');
            
            if (batch.targetJobId) {
                const job = this.jobs.get(batch.targetJobId);
                if (job) {
                    // Append to existing job
                    let targetPdf;
                    if (fs.existsSync(job.filePath)) {
                        const existingBytes = fs.readFileSync(job.filePath);
                        targetPdf = await PDFDocument.load(existingBytes, { ignoreEncryption: true });
                    } else {
                        targetPdf = await PDFDocument.create();
                    }
                    
                    for (const file of validFiles) {
                        try {
                            const srcDoc = await PDFDocument.load(file.buffer);
                            const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                            copiedPages.forEach(p => targetPdf.addPage(p));
                        } catch (e) {
                            console.error('[WA] Failed to merge file into active batch PDF:', e);
                        }
                    }
                    
                    const finalBuffer = await targetPdf.save();
                    fs.writeFileSync(job.filePath, finalBuffer);
                    job.totalPages = targetPdf.getPageCount();
                    job.filesCount = (job.filesCount || 1) + validFiles.length;
                    
                    if (job.status === 'WAITING_FILES') {
                        job.status = 'CONFIGURING';
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendNextPoll(batch.senderJid, job.id); // Resume polls
                    } else {
                        this.saveJobs();
                        this.broadcastJobs();
                    }
                    console.log(\`[WA] Appended \${validFiles.length} files to job \${job.id}\`);
                    return;
                }
            }

            // Create new job
            let finalBuffer;
            let finalFileName = validFiles[0].originalFileName.replace(/\\.[^.]+$/, '.pdf');
            
            if (validFiles.length === 1) {
                finalBuffer = validFiles[0].buffer;
            } else {
                finalFileName = \`\${validFiles.length}_Files_Merged.pdf\`;
                const mergedPdf = await PDFDocument.create();
                
                for (const file of validFiles) {
                    try {
                        const srcDoc = await PDFDocument.load(file.buffer);
                        const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                        copiedPages.forEach(p => mergedPdf.addPage(p));
                    } catch (e) {
                        console.error('[WA] Failed to merge a file into batch PDF:', e);
                    }
                }
                finalBuffer = await mergedPdf.save();
            }
            
            const jobId = require('crypto').randomUUID();
            const filePath = require('path').join(this.tempDir, \`\${jobId}_\${finalFileName}\`);
            fs.writeFileSync(filePath, finalBuffer);
            
            let totalPages = 1;
            try {
                const srcDoc = await PDFDocument.load(finalBuffer, { ignoreEncryption: true });
                totalPages = srcDoc.getPageCount();
            } catch(e) {}
            
            const job = {
                id: jobId,
                sender: batch.senderName,
                phoneNumber: batch.phoneNumber,
                senderJid: batch.senderJid,
                dpUrl: null,
                fileName: finalFileName,
                filePath,
                status: 'CONFIGURING',
                pollStep: 0,
                settings: {},
                totalPages,
                filesCount: validFiles.length,
                timestamp: Date.now()
            };
            
            this.jobs.set(jobId, job);
            this.saveJobs();
            this.broadcastJobs();
            
            try {
                job.dpUrl = await this.sock.profilePictureUrl(batch.senderJid, 'image');
                this.broadcastJobs();
            } catch(e) {}

            this.sendNextPoll(batch.senderJid, jobId);
            
        } catch (err) {
            console.error('[WA] Failed to finalize batch merge:', err);
            await this.sock.sendMessage(batch.senderJid, { text: '❌ Failed to combine your files. Please try sending them one by one.' });
        }
    }`;

const sendNextPollReplacement = `    async sendNextPoll(sender, jobId) {
        const job = this.jobs.get(jobId);
        if (!job) return;
        
        if (!job.lang) job.lang = 'en_mr';
        const d = DICT[job.lang] || DICT['en_mr'];

        try {
            if (job.pollStep === 0) {
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.colorPoll.q, values: d.colorPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 1) {
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.layoutPoll.q, values: d.layoutPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 1.5) {
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.microPoll.q, values: d.microPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 2) {
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.sidesPoll.q, values: d.sidesPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 3) {
                let sizes = ['A4', 'A3', 'Legal', 'Letter'];
                if (this.shopConfig && this.shopConfig.printers && this.shopConfig.printers.length > 0) {
                    const supported = new Set();
                    this.shopConfig.printers.forEach(p => (p.supported_paper_sizes || []).forEach(s => supported.add(s)));
                    if (supported.size > 0) {
                        sizes = Array.from(supported);
                    }
                }
                sizes = sizes.slice(0, 5); // WhatsApp poll limit is 12
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.sizePoll.q, values: sizes, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 5) {
                const qText = d.editPoll.q.replace('{files}', job.filesCount || 1).replace('{pages}', job.totalPages || 1);
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: qText, values: d.editPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            }
        } catch (err) {
            console.error('[WA-DEBUG] Error sending poll:', err);
        }
    }`;

const regexCheckAndFinalize = /async checkAndFinalizeBatch\(batch\)\s*{[\s\S]*?async processVote/m;
code = code.replace(regexCheckAndFinalize, checkAndFinalizeBatchReplacement + "\n\n    async processVote");

const regexProcessVote = /async processVote\(job, sender, selectedOption, pollCreationMsg\)\s*{[\s\S]*?async sendNextPoll/m;
if (!regexProcessVote.test(code)) {
    const regexOld = /async processVote\(job, sender, selectedOption\)\s*{[\s\S]*?async sendNextPoll/m;
    code = code.replace(regexOld, processVoteReplacement + "\n\n    async sendNextPoll");
} else {
    code = code.replace(regexProcessVote, processVoteReplacement + "\n\n    async sendNextPoll");
}

const regexSendNextPoll = /async sendNextPoll\(sender, jobId\)\s*{[\s\S]*?async clearJobs/m;
code = code.replace(regexSendNextPoll, sendNextPollReplacement + "\n\n    async clearJobs");

fs.writeFileSync('electron/whatsappBot.js', code);
console.log('Successfully updated whatsappBot.js');
