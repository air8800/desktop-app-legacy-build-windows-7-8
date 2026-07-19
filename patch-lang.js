const fs = require('fs');
const path = require('path');

const targetFile = path.join(__dirname, 'electron', 'whatsappBot.js');
let content = fs.readFileSync(targetFile, 'utf8');

// 1. Inject DICT and Helper before class WhatsAppBot
const dictCode = `
const DICT = {
  'en_mr': {
    colorPoll: { q: "Color or B&W? (तुम्हाला कलर प्रिंट हवी आहे की ब्लॅक अँड व्हाईट?)", opts: ["Color (कलर)", "B&W (ब्लॅक अँड व्हाईट)", "🗣️ हिंदी में बदलें"] },
    layoutPoll: { q: "Select Print Layout (कोणत्या लेआउट मध्ये प्रिंट हवी आहे?)", opts: ["Normal (नॉर्मल)", "📖 Booklet (बुकलेट)", "Micro (मायक्रो)"] },
    microPoll: { q: "How many pages on one sheet? (एका पानावर किती पेजेस प्रिंट करायचे आहेत?)", opts: ["4 Pages (4 पेजेस)", "6 Pages (6 पेजेस)", "9 Pages (9 पेजेस)"] },
    sidesPoll: { q: "Single or Double Sided? (एका साईडने प्रिंट करायची की दोन्ही साईडने?)", opts: ["Single Side (सिंगल साईड)", "Double Side (डबल साईड)"] },
    sizePoll: { q: "Select Print Size (कोणत्या साईझची प्रिंट हवी आहे?)" },
    copiesMsg: "How many copies do you want? Please type a number. (किती कॉपीज हव्या आहेत? कृपया नंबर टाईप करा)",
    editPoll: { q: "Do you need any editing in the file before printing? (प्रिंट करण्यापूर्वी फाईल मध्ये काही एडिटिंग करायचे आहे का?)", opts: ["Yes (हो)", "No (नाही)"] },
    queuedMsg: "✅ Job is queued for printing! (तुमची प्रिंट क्यू मध्ये आहे!)",
    invalidNumber: "Please type a valid number for copies. (कृपया नंबर योग्य टाईप करा)",
    magicLink: "Please click the link below to configure your print settings and crop your document:\\n\\n🔗 {link}\\n\\n_Note: You will be asked to re-select this file to edit it locally without uploading._",
    editNote: "✅ Note added! The shop owner has been notified that this file needs editing. They will adjust it for you before printing."
  },
  'hi': {
    colorPoll: { q: "आपको कलर प्रिंट चाहिए या ब्लैक एंड वाइट?", opts: ["कलर", "ब्लैक एंड वाइट"] },
    layoutPoll: { q: "आपको किस लेआउट में प्रिंट चाहिए?", opts: ["नॉर्मल", "📖 बुकलेट", "माइक्रो"] },
    microPoll: { q: "एक शीट पर कितने पेजेस चाहिए?", opts: ["4 पेजेस", "6 पेजेस", "9 पेजेस"] },
    sidesPoll: { q: "सिंगल साइड प्रिंट करना है या डबल साइड?", opts: ["सिंगल साइड", "डबल साइड"] },
    sizePoll: { q: "आपको कौन सा साइज चाहिए?" },
    copiesMsg: "आपको कितनी कॉपी चाहिए? (कृपया नंबर टाइप करें)",
    editPoll: { q: "क्या आपको प्रिंट से पहले फाइल में कोई एडिटिंग करवानी है?", opts: ["हाँ (Yes)", "नहीं (No)"] },
    queuedMsg: "✅ आपकी प्रिंट कतार (queue) में है!",
    invalidNumber: "कृपया नंबर सही टाइप करें।",
    magicLink: "अपनी फ़ाइल एडिट करने के लिए कृपया नीचे दिए गए लिंक पर क्लिक करें:\\n\\n🔗 {link}",
    editNote: "✅ नोट जोड़ दिया गया है! दुकानदार को सूचित कर दिया गया है। प्रिंट करने से पहले वे इसे एडजस्ट कर लेंगे।"
  }
};

function mapOptionToStandard(opt) {
    if (!opt) return opt;
    if (opt.includes('Color') || opt.includes('कलर')) return 'Color';
    if (opt.includes('B&W') || opt.includes('ब्लैक एंड वाइट') || opt.includes('ब्लॅक अँड व्हाईट')) return 'B&W';
    if (opt.includes('Normal') || opt.includes('नॉर्मल')) return 'Normal';
    if (opt.includes('Booklet') || opt.includes('बुकलेट')) return 'Booklet';
    if (opt.includes('Micro') || opt.includes('माइक्रो') || opt.includes('मायक्रो')) return 'Micro';
    if (opt.includes('4')) return 4;
    if (opt.includes('6')) return 6;
    if (opt.includes('9')) return 9;
    if (opt.includes('Single') || opt.includes('सिंगल साइड') || opt.includes('सिंगल साईड')) return 'Single Sided';
    if (opt.includes('Double') || opt.includes('डबल साइड') || opt.includes('डबल साईड')) return 'Double Sided';
    if (opt.includes('Yes') || opt.includes('हाँ') || opt.includes('हो')) return 'Yes';
    if (opt.includes('No') || opt.includes('नहीं') || opt.includes('नाही')) return 'No';
    return opt;
}
`;

if (!content.includes('const DICT = {')) {
    content = content.replace('class WhatsAppBot {', dictCode + '\\nclass WhatsAppBot {');
}

// 2. Replace duplicated logic with processVote method logic
const duplicatedBlock1Regex = /if\s*\(job\.pollStep\s*===\s*0\)\s*\{[\s\S]*?this\.sendNextPoll\(sender,\s*job\.id\);\s*\}/g;

const replacementBlock = `
this.processVote(job, sender, selectedOption).catch(e => console.error(e));
`;

content = content.replace(duplicatedBlock1Regex, replacementBlock);

// 3. Inject processVote and modified sendNextPoll
const processVoteCode = `
    async processVote(job, sender, selectedOption) {
        if (!job.lang) job.lang = 'en_mr';

        if (selectedOption.includes('हिंदी')) {
            job.lang = 'hi';
            this.saveJobs();
            return this.sendNextPoll(sender, job.id);
        }

        const standardValue = mapOptionToStandard(selectedOption);

        if (job.pollStep === 0) {
            job.settings.color = standardValue;
            job.pollStep = 1;
        } else if (job.pollStep === 1) {
            if (standardValue === 'Normal') {
                job.settings.pages_per_sheet = 1;
                job.pollStep = 2;
            } else if (standardValue === 'Booklet') {
                job.settings.pages_per_sheet = 2;
                job.pollStep = 2;
            } else if (standardValue === 'Micro') {
                job.pollStep = 1.5;
            }
        } else if (job.pollStep === 1.5) {
            job.settings.pages_per_sheet = parseInt(standardValue) || 4;
            job.pollStep = 2;
        } else if (job.pollStep === 2) {
            job.settings.sides = standardValue;
            job.pollStep = 3;
        } else if (job.pollStep === 3) {
            job.settings.size = standardValue;
            job.pollStep = 4;
        } else if (job.pollStep === 5) { // Was 4 previously
            job.settings.needsEdit = standardValue === 'Yes';
            job.status = 'READY';
            this.saveJobs();
            this.broadcastJobs();
            const d = DICT[job.lang] || DICT['en_mr'];
            if (job.settings.needsEdit) {
                // If they need edits, they get the magic link unless we just want to notify
                const magicLink = \`https://printget.in/shop/\${this.shopConfig.shopId || ''}?wa_job_id=\${job.id}\`;
                await this.sock.sendMessage(sender, { text: d.magicLink.replace('{link}', magicLink) });
            } else {
                await this.sock.sendMessage(sender, { text: d.queuedMsg });
            }
            return;
        }

        this.saveJobs();
        this.broadcastJobs();
        this.sendNextPoll(sender, job.id);
    }

    async sendNextPoll(sender, jobId) {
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
                if (this.shopConfig.printers.length > 0) {
                    const supported = new Set();
                    this.shopConfig.printers.forEach(p => (p.supported_paper_sizes || []).forEach(s => supported.add(s)));
                    if (supported.size > 0) sizes = Array.from(supported);
                }
                if (sizes.length === 1) {
                    job.settings.size = sizes[0];
                    job.pollStep = 4;
                    return this.sendNextPoll(sender, jobId);
                }
                sizes = sizes.slice(0, 12);
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.sizePoll.q, values: sizes, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 4) {
                await this.sock.sendMessage(sender, { text: d.copiesMsg });
            } else if (job.pollStep === 5) {
                const sentMsg = await this.sock.sendMessage(sender, { poll: { name: d.editPoll.q, values: d.editPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            }
        } catch (e) {
            console.error('[WA] Failed to send poll:', e);
        }
    }
`;

// Replace sendNextPoll
const sendNextPollRegex = /async sendNextPoll\(sender, jobId\) \{[\s\S]*?\}\s*async disconnect/g;
if (content.match(sendNextPollRegex)) {
    content = content.replace(sendNextPollRegex, processVoteCode + '\\n    async disconnect');
}

// Fix text response for copies (Step 3 -> Step 4)
const copiesLogicRegex = /if\s*\(job\s*&&\s*job\.pollStep\s*===\s*3\)\s*\{\s*const\s*copies[\s\S]*?job\.pollStep\s*=\s*4;[\s\S]*?this\.sendNextPoll\(sender,\s*job\.id\);\s*\}\s*else\s*\{\s*await\s*this\.sock\.sendMessage\(sender,\s*\{\s*text:\s*'Please type a valid number for copies\.'\s*\}\);\s*\}\s*\}/g;
content = content.replace(copiesLogicRegex, \`if (job && job.pollStep === 4) {
                const copies = parseInt(text);
                const d = DICT[job.lang || 'en_mr'];
                if (!isNaN(copies) && copies > 0) {
                    job.settings.copies = copies;
                    job.pollStep = 5;
                    this.broadcastJobs();
                    this.sendNextPoll(sender, job.id);
                } else {
                    await this.sock.sendMessage(sender, { text: d.invalidNumber });
                }
            }\`);

fs.writeFileSync(targetFile, content);
console.log('Successfully patched whatsappBot.js');
