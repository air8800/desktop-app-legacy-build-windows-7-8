const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, getAggregateVotesInPollMessage } = require('@whiskeysockets/baileys');
const pino = require('pino');
const path = require('path');
const fs = require('fs');
const os = require('os');
const qrcode = require('qrcode');

const DICT = {
  'en_mr': {
    colorPoll: { q: "Note: Send ONLY the files you want to print with the SAME settings.\nTo start again, choose Option 4.\n\nColor or B&W? (कलर की ब्लॅक अँड व्हाईट?)", opts: ["Color (कलर)", "B&W (ब्लॅक अँड व्हाईट)", "🗣️ हिंदी में बदलें", "Start again (पुन्हा सुरू करा)"] },
    layoutPoll: { q: "Select Print Layout (कोणत्या लेआउट मध्ये प्रिंट हवी आहे?)", opts: ["Normal (नॉर्मल)", "📖 Booklet (बुकलेट)", "Micro (मायक्रो)"] },
    microPoll: { q: "How many pages on one sheet? (एका पानावर किती पेजेस प्रिंट करायचे आहेत?)", opts: ["4 Pages (4 पेजेस)", "6 Pages (6 पेजेस)", "9 Pages (9 पेजेस)"] },
    sidesPoll: { q: "Single or Double Sided? (एका साईडने प्रिंट करायची की दोन्ही साईडने?)", opts: ["Single Side (सिंगल साईड)", "Double Side (डबल साईड)"] },
    sizePoll: { q: "Select Print Size (कोणत्या साईझची प्रिंट हवी आहे?)" },
    copiesMsg: "How many copies do you want? Please type a number. (किती कॉपीज हव्या आहेत? कृपया नंबर टाईप करा)",
    editPoll: { q: "📁 Total Received: {files} File(s)\n📄 Total Pages: {pages}\n*(If some files are missing due to slow internet, or if you want to add more, choose Option 3)*\n\nDo you need any editing in the file before printing? (फाईल मध्ये एडिटिंग करायचे आहे का?)", opts: ["Yes (हो)", "No (नाही)", "➕ Add more files (आणखी फाईल्स जोडा)"] },
    queuedMsg: "✅ Document Received! (तुमची फाईल मिळाली आहे!)\n\nTo start printing immediately, please verify your order and pay securely here:\n🔗 {link}\n\n_(Regular account holders can ignore this link, your print will start automatically)_",
    invalidNumber: "Please type a valid number for copies. (कृपया नंबर योग्य टाईप करा)",
    magicLink: "📝 We need a few more details to complete your order.\nPlease click this secure link to select your printing options:\n{link}\n\n_Note: This link will expire in 15 minutes._",
    appendPoll: { 
      q: "You have a pending order with these print settings: {settings}. Do you want to add this new file to your current order with these exact same settings? (तुमची एक ऑर्डर पेंडिंग आहे. तुम्हाला ही नवीन फाईल त्याच सेटिंग्जसह प्रिंट करायची आहे का?)", 
      opts: ["Yes, add them (Tap when all uploaded)", "No, treat as separate order"] 
    }
  },
  'hi': {
    colorPoll: { q: "ध्यान दें: केवल वे फ़ाइलें भेजें जिन्हें आप एक ही सेटिंग के साथ प्रिंट करना चाहते हैं।\nफिर से शुरू करने के लिए, विकल्प 4 चुनें।\n\nआपको कलर प्रिंट चाहिए या ब्लैक एंड वाइट?", opts: ["कलर", "ब्लैक एंड वाइट", "🗣️ Switch to English", "Start again (फिर से शुरू करें)"] },
    layoutPoll: { q: "आपको किस लेआउट में प्रिंट चाहिए?", opts: ["नॉर्मल", "📖 बुकलेट", "माइक्रो"] },
    microPoll: { q: "एक शीट पर कितने पेजेस चाहिए?", opts: ["4 पेजेस", "6 पेजेस", "9 पेजेस"] },
    sidesPoll: { q: "सिंगल साइड प्रिंट करना है या डबल साइड?", opts: ["सिंगल साइड", "डबल साइड"] },
    sizePoll: { q: "आपको कौन सा साइज चाहिए?" },
    copiesMsg: "आपको कितनी कॉपी चाहिए? (कृपया नंबर टाइप करें)",
    editPoll: { q: "📁 कुल प्राप्त: {files} फ़ाइलें\n📄 कुल पेजेस: {pages}\n*(यदि धीमे इंटरनेट के कारण कुछ फ़ाइलें गायब हैं, या यदि आप और जोड़ना चाहते हैं, तो विकल्प 3 चुनें)*\n\nक्या आपको प्रिंट से पहले फाइल में कोई एडिटिंग करवानी है?", opts: ["हाँ (Yes)", "नहीं (No)", "➕ Add more files (और फ़ाइलें जोड़ें)"] },
    queuedMsg: "✅ डॉक्यूमेंट प्राप्त हुआ!\n\nतुरंत प्रिंट शुरू करने के लिए कृपया अपना ऑर्डर वेरीफाई करें और यहां सुरक्षित रूप से भुगतान करें:\n🔗 {link}\n\n_(रेगुलर अकाउंट होल्डर्स इस लिंक को इग्नोर कर सकते हैं, आपका प्रिंट अपने आप शुरू हो जाएगा)_",
    invalidNumber: "कृपया नंबर सही टाइप करें।",
    magicLink: "📝 अपना ऑर्डर पूरा करने के लिए हमें कुछ और जानकारी चाहिए।\nकृपया अपने प्रिंटिंग ऑप्शंस चुनने के लिए इस सुरक्षित लिंक पर क्लिक करें:\n{link}\n\n_Note: यह लिंक 15 मिनट में एक्सपायर हो जाएगा।_",
    appendPoll: { 
      q: "You have a pending order with these print settings: {settings}. Do you want to add this new file to your current order with these exact same settings? (आपका एक पेंडिंग ऑर्डर है। क्या आप इस नई फ़ाइल को उसी सेटिंग्स के साथ प्रिंट करना चाहते हैं?)", 
      opts: ["Yes, add them (Tap when all uploaded)", "No, treat as separate order"] 
    }
  }
};

function mapOptionToStandard(opt) {
    if (!opt) return opt;
    if (opt.includes('Color') || opt.includes('कलर')) return 'Color';
    if (opt.includes('B&W') || opt.includes('ब्लैक एंड वाइट') || opt.includes('ब्लॅक अँड व्हाईट')) return 'B&W';
    if (opt.includes('Normal') || opt.includes('नॉर्मल')) return 'Normal';
    if (opt.includes('Booklet') || opt.includes('बुकलेट')) return 'Booklet';
    if (opt.includes('Micro') || opt.includes('माइक्रो') || opt.includes('मायक्रो')) return 'Micro';
    if (opt.includes('4 Pages') || opt.includes('4 पेजेस') || opt === '4') return 4;
    if (opt.includes('6 Pages') || opt.includes('6 पेजेस') || opt === '6') return 6;
    if (opt.includes('9 Pages') || opt.includes('9 पेजेस') || opt === '9') return 9;
    if (opt.includes('Single') || opt.includes('सिंगल साइड') || opt.includes('सिंगल साईड')) return 'Single Sided';
    if (opt.includes('Double') || opt.includes('डबल साइड') || opt.includes('डबल साईड')) return 'Double Sided';
    if (opt.includes('Yes') || opt.includes('हाँ') || opt.includes('हो')) return 'Yes';
    if (opt.includes('No') || opt.includes('नहीं') || opt.includes('नाही')) return 'No';
    return opt;
}

class WhatsAppBot {
    constructor(userDataPath, sendEventToRenderer) {
        this.userDataPath = userDataPath;
        this.sendEventToRenderer = sendEventToRenderer;
        this.authDir = path.join(this.userDataPath, 'whatsapp-auth');
        this.tempDir = path.join(os.tmpdir(), 'whatsapp-print-jobs');
        this.sock = null;
        this.status = 'DISCONNECTED';
        this.qrCode = null;
        this.user = null;
        this.lidToPhone = new Map();
        
        // Load persistent LID mapping cache
        this.lidMapPath = path.join(this.userDataPath, 'lid-mapping.json');
        this.loadLidMap();

        this.jobs = new Map();
        this.jobsFilePath = path.join(this.userDataPath, 'wa-jobs.json');
        this.loadJobs();
        
        this.shopConfig = { shopId: '', printers: [], costs: [] };
        this.pollMessages = new Map();
        this.pendingBatches = new Map();
        
        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }
        
        // Job Expiration TTL (30 minutes)
        setInterval(() => {
            let changed = false;
            const now = Date.now();
            for (const [jobId, job] of this.jobs.entries()) {
                if (job.status !== 'PAID' && job.status !== 'PRINTING' && job.status !== 'COMPLETED') {
                    if (now - job.timestamp > 30 * 60 * 1000) {
                        console.log(`[WA] Job ${jobId} expired due to inactivity.`);
                        this.jobs.delete(jobId);
                        changed = true;
                    }
                }
            }
            if (changed) {
                this.saveJobs();
                this.broadcastJobs();
            }
        }, 60000);
    }

    async connect() {
        if (this.status === 'CONNECTED' || this.status === 'CONNECTING') return;
        this.status = 'CONNECTING';
        this.broadcastStatus();

        try {
            const { version } = await fetchLatestBaileysVersion();
            const { state, saveCreds } = await useMultiFileAuthState(this.authDir);

            // Pre-populate LID map from creds
            this.buildLidMapFromCreds();

            this.sock = makeWASocket({
                version,
                auth: state,
                printQRInTerminal: false,
                logger: pino({ level: 'info' }), // change to 'info' for debugging
                getMessage: async (key) => {
                    const msg = this.pollMessages.get(key.id);
                    return msg?.message || undefined;
                }
            });

            this.sock.ev.on('creds.update', saveCreds);

            this.sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
                const phone = jid.split('@')[0].split(':')[0];
                this.lidToPhone.set(lid, phone);
                // Also map common LID variants
                const lidBase = lid.split(':')[0].split('@')[0] + '@lid';
                this.lidToPhone.set(lidBase, phone);
                this.saveLidMap();
                console.log(`[WA] ✅ Phone shared! ${lid} -> +${phone}`);
            });

        this.sock.ev.on('connection.update', async (update) => {
            const { connection, lastDisconnect, qr } = update;

            if (qr) {
                try {
                    this.qrCode = await qrcode.toDataURL(qr);
                    this.broadcastQR();
                } catch (err) {
                    console.error('Error generating QR:', err);
                }
            }

            if (connection === 'close') {
                this.status = 'DISCONNECTED';
                this.qrCode = null;
                const shouldReconnect = (lastDisconnect?.error)?.output?.statusCode !== DisconnectReason.loggedOut;
                
                if (shouldReconnect) {
                    console.error('WhatsApp connection closed due to error:', lastDisconnect?.error, 'reconnecting...');
                    setTimeout(() => {
                        this.connect();
                    }, 2000);
                } else {
                    console.log('WhatsApp logged out. Clearing auth and regenerating QR...');
                    if (this.sock) {
                        this.sock = null;
                    }
                    try {
                        fs.rmSync(this.authDir, { recursive: true, force: true });
                        console.log('Auth folder cleared successfully.');
                    } catch (e) {
                        console.error('Failed to clear auth folder:', e);
                    }
                    this.broadcastStatus();
                    
                    // Automatically reconnect to generate a new QR code
                    setTimeout(() => {
                        this.connect();
                    }, 2000);
                }
            } else if (connection === 'open') {
                console.log('WhatsApp connected successfully!');
                this.status = 'CONNECTED';
                this.qrCode = null;
                this.user = this.sock.user;
                this.broadcastStatus();
            }
        });

        const handleContacts = (contacts) => {
            try {
                let changed = false;
                for (const contact of (contacts || [])) {
                    if (!contact) continue;
                    if (contact.id && contact.phoneNumber) {
                        this.lidToPhone.set(contact.id, String(contact.phoneNumber).replace(/[^0-9]/g, ''));
                        changed = true;
                    }
                    if (contact.lidJid && contact.id && contact.id.includes('@s.whatsapp.net')) {
                        const phone = contact.id.split('@')[0];
                        this.lidToPhone.set(contact.lidJid, phone);
                        changed = true;
                    }
                    if (contact.pnJid && contact.id && contact.id.includes('@lid')) {
                        const phone = contact.pnJid.split('@')[0];
                        this.lidToPhone.set(contact.id, phone);
                        changed = true;
                    }
                }
                if (changed) {
                    this.saveLidMap();
                    console.log(`[WA] LID map updated, ${this.lidToPhone.size} entries saved to disk`);
                }
            } catch (e) {
                console.error('[WA] Error in handleContacts:', e);
            }
        };

        this.sock.ev.on('contacts.upsert', handleContacts);
        this.sock.ev.on('contacts.set', ({ contacts }) => handleContacts(contacts));
        this.sock.ev.on('contacts.update', handleContacts);
        this.sock.ev.on('messaging-history.set', ({ contacts }) => handleContacts(contacts));

        this.sock.ev.on('messages.upsert', async m => {
            if (m.type !== 'notify') return;
            for (const msg of m.messages) {
                if (!msg.message) continue;
                if (msg.key.fromMe) continue;
                await this.handleMessage(msg);
            }
        });

        this.sock.ev.on('messages.update', async (events) => {
            for (const { key, update } of events) {
                if (update.pollUpdates) {
                    console.log(`[WA-DEBUG] Received poll update for msg ID: ${key.id}`);
                    const pollCreationMsg = this.pollMessages.get(key.id);
                    if (pollCreationMsg) {
                        try {
                            const { getAggregateVotesInPollMessage } = require('@whiskeysockets/baileys');
                            const votes = getAggregateVotesInPollMessage({
                                message: pollCreationMsg.message,
                                pollUpdates: update.pollUpdates
                            });
                            console.log('[WA-DEBUG] Decrypted votes via messages.update:', votes);
                            
                            const selectedOption = votes.find(v => v.voters && v.voters.length > 0)?.name;
                            console.log(`[WA-DEBUG] Selected option: ${selectedOption}`);
                            
                            if (selectedOption) {
                                // Extract the sender correctly. The key.remoteJid is the sender for private messages
                                let sender = key.remoteJid;
                                if (key.participant) sender = key.participant; // Group fallback

                                // Since the user might be using LID or Phone JID, we find the job that matches
                                const job = Array.from(this.jobs.values()).find(j => j.status === 'CONFIGURING' && (j.senderJid === sender || sender.includes(j.senderJid.split('@')[0])));
                                
                                if (job) {
                                    await this.processVote(job, sender, selectedOption);
                                } else {
                                    console.log(`[WA-DEBUG] No CONFIGURING job found for sender ${sender}`);
                                }
                            }
                        } catch (err) {
                            console.error('[WA-DEBUG] Error processing poll vote:', err);
                        }
                    } else {
                        console.log(`[WA-DEBUG] Poll creation message not found for ID: ${key.id}`);
                    }
                }
            }
        });
        } catch (error) {
            console.error('Failed to connect WhatsApp:', error);
            fs.writeFileSync(path.join(os.tmpdir(), 'whatsapp-debug.txt'), 'Error: ' + error.message + '\n' + error.stack);
            this.status = 'DISCONNECTED';
            this.broadcastStatus();
        }
    }

    checkStuckJobs() {
        let updatedJobs = false;
        if (this.jobs) {
            for (const job of this.jobs.values()) {
                if ((job.phoneNumber === 'Resolving...' || job.phoneNumber === 'Hidden Number') && job.senderJid) {
                    const resolved = this.lidToPhone.get(job.senderJid) || this.lidToPhone.get(job.senderJid.split('@')[0].split(':')[0] + '@lid');
                    if (resolved) {
                        job.phoneNumber = `+${resolved}`;
                        updatedJobs = true;
                        console.log(`[WA] ✅ Retroactively fixed phone for job ${job.id}: +${resolved}`);
                    }
                }
            }
            if (updatedJobs) this.broadcastJobs();
        }
    }

    saveLidMap() {
        try {
            if (!fs.existsSync(this.userDataPath)) fs.mkdirSync(this.userDataPath, { recursive: true });
            const obj = Object.fromEntries(this.lidToPhone);
            fs.writeFileSync(this.lidMapPath, JSON.stringify(obj, null, 2));
            this.checkStuckJobs();
        } catch(e) {
            console.error('[WA] Failed to save lid map:', e.message);
        }
    }

    loadLidMap() {
        try {
            let loadPath = this.lidMapPath;
            const defaultPath = path.join(__dirname, 'default-lid-mapping.json');

            // If it's a fresh install on a new PC, the AppData mapping won't exist yet
            if (!fs.existsSync(loadPath) && fs.existsSync(defaultPath)) {
                console.log('[WA] New install detected: pre-loading bundled LID mappings');
                // Copy it to AppData so future updates save correctly
                if (!fs.existsSync(this.authDir)) fs.mkdirSync(this.authDir, { recursive: true });
                fs.copyFileSync(defaultPath, loadPath);
            }

            if (fs.existsSync(loadPath)) {
                const data = JSON.parse(fs.readFileSync(loadPath, 'utf8'));
                for (const [k, v] of Object.entries(data)) {
                    this.lidToPhone.set(k, v);
                }
                console.log(`[WA] Loaded ${this.lidToPhone.size} LID mappings from disk`);
            }
        } catch(e) {
            console.error('[WA] Failed to load lid map:', e.message);
        }
    }

    loadJobs() {
        try {
            if (fs.existsSync(this.jobsFilePath)) {
                const data = JSON.parse(fs.readFileSync(this.jobsFilePath, 'utf8'));
                for (const [k, v] of Object.entries(data)) {
                    this.jobs.set(k, v);
                }
                console.log(`[WA] Loaded ${this.jobs.size} WA jobs from disk`);
            }
        } catch(e) {
            console.error('[WA] Failed to load jobs:', e.message);
        }
    }

    saveJobs() {
        try {
            if (!fs.existsSync(this.userDataPath)) fs.mkdirSync(this.userDataPath, { recursive: true });
            
            // Limit completed jobs to 20
            const allJobs = Array.from(this.jobs.entries());
            const completedJobs = allJobs.filter(([id, job]) => job.status === 'COMPLETED' || job.status === 'PRINTED');
            const uncompletedJobs = allJobs.filter(([id, job]) => job.status !== 'COMPLETED' && job.status !== 'PRINTED');
            
            if (completedJobs.length > 20) {
                // Sort by timestamp if available, else just take the last 20 (assuming newest are at the end)
                // We'll just slice the array from the end to get the last 20
                const jobsToKeep = completedJobs.slice(-20);
                const jobsToRemove = completedJobs.slice(0, completedJobs.length - 20);
                
                // Remove old jobs from Map
                for (const [id, job] of jobsToRemove) {
                    // Delete associated file to prevent disk space leaks
                    if (job.filePath && fs.existsSync(job.filePath)) {
                        try {
                            fs.unlinkSync(job.filePath);
                            console.log(`[WA] Cleaned up file for old job: ${job.filePath}`);
                        } catch (err) {
                            console.error(`[WA] Failed to delete old job file: ${job.filePath}`, err);
                        }
                    }
                    this.jobs.delete(id);
                }
            }
            
            const obj = Object.fromEntries(this.jobs);
            fs.writeFileSync(this.jobsFilePath, JSON.stringify(obj, null, 2));
        } catch(e) {
            console.error('[WA] Failed to save jobs:', e.message);
        }
    }

    markJobPrinted(jobId) {
        if (this.jobs.has(jobId)) {
            const job = this.jobs.get(jobId);
            job.status = 'COMPLETED';
            this.saveJobs();
            this.broadcastJobs();
        }
    }

    buildLidMapFromCreds() {
        try {
            const credsPath = path.join(this.authDir, 'creds.json');
            if (!fs.existsSync(credsPath)) return;
            const creds = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
            let changed = false;
            // Own number
            if (creds.me?.id && creds.me?.lid) {
                const phone = creds.me.id.split(':')[0].split('@')[0];
                const lid = creds.me.lid.split(':')[0] + '@lid';
                this.lidToPhone.set(lid, phone);
                this.lidToPhone.set(creds.me.lid, phone);
                changed = true;
                console.log(`[WA] Own LID mapped: ${lid} -> ${phone}`);
            }
            // All session files: session-<LID>.0.json -> the phone is inside the file
            const files = fs.readdirSync(this.authDir);
            for (const f of files) {
                const m = f.match(/^session-(\d+)\.(\d+)\.json$/);
                if (!m) continue;
                try {
                    const sessionData = JSON.parse(fs.readFileSync(path.join(this.authDir, f), 'utf8'));
                    // The LID is the filename number; the real phone is inside registrationId or similar
                    // But more reliably: match session file LID to creds mapping
                    const lidCandidate = m[1] + '@lid';
                    // If the sessionData has a 'registrationId' we can use it
                    // Otherwise just log for debugging
                    if (sessionData.registrationId || sessionData._attributes) {
                        // Can't directly get phone from session, skip
                    }
                } catch(e) {}
            }
            if (changed) this.saveLidMap();
            console.log(`[WA] LID map size after creds load: ${this.lidToPhone.size}`);
        } catch(e) {
            console.error('[WA] Error building LID map:', e.message);
        }
    }

    async handleMessage(msg) {
        const sender = msg.key.remoteJid;
        
        // CRITICAL: NEVER reply to Group Chats
        if (sender && sender.endsWith('@g.us')) {
            console.log('[WA] Ignoring message from group chat:', sender);
            return;
        }
        if (sender === 'status@broadcast') {
            return;
        }

        // ===== DEBUG: Dump everything to find where the real phone number is =====
        console.log('[WA-DEBUG] ========== INCOMING MESSAGE ==========');
        console.log('[WA-DEBUG] sender:', sender);
        console.log('[WA-DEBUG] msg keys:', msg.message ? Object.keys(msg.message) : 'No message object');
        
        // ===== END DEBUG =====
        
        // Handle Document/Image (Unpack DocumentWithCaptionMessage if present)
        const actualDocument = msg.message?.documentMessage || msg.message?.documentWithCaptionMessage?.message?.documentMessage;
        const actualImage = msg.message?.imageMessage;
        const isDocument = !!actualDocument;
        const isImage = !!actualImage;
        
        if (isDocument || isImage) {
            console.log('Received file from', sender);
            try {
                const mediaMsg = isDocument ? actualDocument : actualImage;
                // Patch broken URLs from WhatsApp in older Baileys
                if (mediaMsg.url && mediaMsg.url.includes('@') && !mediaMsg.url.includes('whatsapp.net')) {
                    if (mediaMsg.directPath) {
                        const prefix = mediaMsg.directPath.startsWith('/') ? '' : '/';
                        mediaMsg.url = `https://mmg.whatsapp.net${prefix}${mediaMsg.directPath}`;
                    }
                }

                const originalFileName = (isDocument ? actualDocument.fileName : 'image.jpg') || 'file.pdf';
                const isImgToPdf = isImage || originalFileName.match(/\.(jpe?g|png|webp|gif)$/i);
                const fileName = isImgToPdf ? originalFileName.replace(/\.[^.]+$/, '.pdf') : originalFileName;
                const jobId = require('crypto').randomUUID();
                const filePath = path.join(this.tempDir, `${jobId}_${fileName}`);

                let rawId = sender.split('@')[0].split(':')[0];
                const senderName = msg.pushName || rawId;

                // Priority 1: Check fast LID mapping caches first (synchronous!)
                let phoneNumber = null;
                const altJid = msg.key.remoteJidAlt || msg.key.participantAlt;
                if (altJid && altJid.includes('@s.whatsapp.net')) {
                    const altPhone = altJid.split('@')[0].split(':')[0];
                    phoneNumber = `+${altPhone}`;
                    if (sender.includes('@lid')) {
                        this.lidToPhone.set(sender, altPhone);
                        this.lidToPhone.set(rawId + '@lid', altPhone);
                        this.saveLidMap();
                    }
                } else if (sender.includes('@lid')) {
                    const resolved = this.lidToPhone.get(sender) || this.lidToPhone.get(rawId + '@lid');
                    phoneNumber = resolved ? `+${resolved}` : null;
                } else if (sender.includes('@s.whatsapp.net')) {
                    phoneNumber = `+${rawId}`;
                }

                // Batching Logic - Initialize Batch if needed
                let currentBatch = this.pendingBatches.get(sender);
                
                if (currentBatch && currentBatch.locked) {
                    this.pendingBatches.delete(sender);
                    currentBatch = null;
                }

                if (!currentBatch) {
                    // Ultimate Flow: Check if there is an active job for this sender that can accept new files
                    const allSenderJobs = Array.from(this.jobs.values()).filter(j => (j.senderJid === sender || sender.includes(j.senderJid.split('@')[0])));
                    const activeJob = allSenderJobs.find(j => j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY');
                    
                    this.pendingBatches.set(sender, {
                        files: [],
                        timer: null,
                        senderJid: sender,
                        senderName,
                        phoneNumber: phoneNumber || 'Resolving...',
                        locked: false,
                        targetJobId: activeJob ? activeJob.id : null
                    });
                    currentBatch = this.pendingBatches.get(sender);
                }

                const fileRecord = {
                    msg,
                    isDocument,
                    isImage,
                    originalFileName,
                    buffer: null,
                    status: 'downloading'
                };
                currentBatch.files.push(fileRecord);

                // Reset timer for sliding window
                if (currentBatch.timer) clearTimeout(currentBatch.timer);
                currentBatch.timer = setTimeout(() => {
                    currentBatch.locked = true;
                    this.checkAndFinalizeBatch(currentBatch);
                }, 3000);

                // --- BACKGROUND PROCESSING (Download, Convert, USYNC, DP) ---
                (async () => {
                    try {
                        let buffer = await downloadMediaMessage(msg, 'buffer', { }, { logger: pino({ level: 'silent' }) });

                        if (isImgToPdf) {
                            console.log(`[WA] Converting image to PDF in background...`);
                            const sharp = require('sharp');
                            const { PDFDocument } = require('pdf-lib');
                            const jpegBuffer = await sharp(buffer).jpeg({ quality: 98 }).toBuffer();
                            const pdfDoc = await PDFDocument.create();
                            const pageWidth = 595.28;
                            const pageHeight = 841.89;
                            const embeddedImage = await pdfDoc.embedJpg(jpegBuffer);
                            const imgDims = embeddedImage.scale(1);
                            const scale = Math.min(pageWidth / imgDims.width, pageHeight / imgDims.height) * 0.95;
                            const scaledWidth = imgDims.width * scale;
                            const scaledHeight = imgDims.height * scale;
                            const page = pdfDoc.addPage([pageWidth, pageHeight]);
                            page.drawImage(embeddedImage, { x: (pageWidth - scaledWidth) / 2, y: (pageHeight - scaledHeight) / 2, width: scaledWidth, height: scaledHeight });
                            buffer = await pdfDoc.save();
                        }

                        fileRecord.buffer = buffer;
                        fileRecord.status = 'ready';
                        console.log(`[WA] Download & conversion complete for ${fileName} in batch`);
                        
                        if (currentBatch.locked) {
                            this.checkAndFinalizeBatch(currentBatch);
                        }
                        
                        // Background USYNC if phone is still resolving
                        if ((!phoneNumber || phoneNumber === 'Hidden Number' || phoneNumber === 'Resolving...') && sender.includes('@lid')) {
                            try {
                                const { getBinaryNodeChild, getBinaryNodeChildren } = require('@whiskeysockets/baileys');
                                const result = await this.sock.query({
                                    tag: 'iq',
                                    attrs: { to: '@s.whatsapp.net', type: 'get', xmlns: 'usync' },
                                    content: [
                                        {
                                            tag: 'usync',
                                            attrs: { sid: this.sock.generateMessageTag(), mode: 'query', last: 'true', index: '0', context: 'message' },
                                            content: [
                                                { tag: 'query', attrs: {}, content: [{ tag: 'contact', attrs: {} }, { tag: 'devices', attrs: { version: '2' } }] },
                                                { tag: 'list', attrs: {}, content: [{ tag: 'user', attrs: {}, content: [{ tag: 'contact', attrs: {}, content: sender }] }] }
                                            ]
                                        }
                                    ]
                                });
                                
                                const usyncNode = getBinaryNodeChild(result, 'usync');
                                const listNode = getBinaryNodeChild(usyncNode, 'list');
                                const users = getBinaryNodeChildren(listNode, 'user');
                                if (users && users.length > 0) {
                                    const contactNode = getBinaryNodeChild(users[0], 'contact');
                                    if (contactNode && typeof contactNode.content === 'string') {
                                        const resolved = contactNode.content;
                                        if (resolved && resolved !== sender) {
                                            phoneNumber = resolved.replace('+', '').split('@')[0];
                                            this.lidToPhone.set(sender, phoneNumber);
                                            this.saveLidMap();
                                            currentBatch.phoneNumber = `+${phoneNumber}`;
                                        }
                                    }
                                }
                            } catch (e) {
                                console.error('[WA] USYNC error:', e.message);
                            }
                        }

                        if (!currentBatch.phoneNumber || currentBatch.phoneNumber === 'Resolving...') {
                            currentBatch.phoneNumber = 'Hidden Number';
                        }
                        
                    } catch (err) {
                        console.error('[WA] Error in background processing', err);
                        fs.writeFileSync(path.join(this.tempDir, 'whatsapp-error.log'), err.message + '\n' + err.stack);
                        fileRecord.status = 'error';
                        if (currentBatch.locked) {
                            this.checkAndFinalizeBatch(currentBatch);
                        }
                    }
                })();

            } catch (err) {
                console.error('Error downloading file', err);
                fs.writeFileSync(path.join(this.tempDir, 'whatsapp-error.log'), err.message + '\n' + (err.stack||'') + '\n' + JSON.stringify(err, null, 2));
            }
        }

        const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text;
        if (text) {
            if (text.toLowerCase() === 'reset' || text.toLowerCase() === 'cancel') {
                const allSenderJobs = Array.from(this.jobs.values()).filter(j => (j.senderJid === sender || sender.includes(j.senderJid.split('@')[0])));
                const activeJob = allSenderJobs.find(j => j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY');
                if (activeJob) {
                    this.jobs.delete(activeJob.id);
                    this.saveJobs();
                    this.broadcastJobs();
                    this.sendMessageWithTyping(sender, { text: "✅ Your pending order has been cancelled. Please send a new PDF or Image to start a fresh order." });
                    console.log(`[WA] Cancelled job ${activeJob.id} via user reset command`);
                    return;
                }
            }
            const allConfiguring = Array.from(this.jobs.values()).filter(j => j.senderJid === sender && j.status === 'CONFIGURING');
            const job = allConfiguring.length > 0 ? allConfiguring[allConfiguring.length - 1] : null;
            if (job && job.pollStep === 4) {
                const copies = parseInt(text);
                if (!isNaN(copies) && copies > 0) {
                    job.settings.copies = copies;
                    job.pollStep = 5;
                    this.broadcastJobs();
                    this.sendNextPoll(sender, job.id);
                } else {
                    const d = DICT[job.lang || 'en_mr'] || DICT['en_mr'];
                    await this.sendMessageWithTyping(sender, { text: d.invalidNumber });
                }
            }
        }

        // Handle Poll Updates Manually (to bypass Baileys LID decryption bug)
        if (msg.message?.pollUpdateMessage) {
            console.log('[WA-DEBUG] Received pollUpdateMessage, attempting manual robust decryption');
            const pollUpdate = msg.message.pollUpdateMessage;
            const creationId = pollUpdate.pollCreationMessageKey?.id;
            const pollCreationMsg = this.pollMessages.get(creationId);
            
            if (pollCreationMsg) {
                try {
                    const { decryptPollVote, getAggregateVotesInPollMessage } = require('@whiskeysockets/baileys');
                    const pollEncKey = pollCreationMsg.message?.messageContextInfo?.messageSecret;
                    
                    if (!pollEncKey) {
                        console.log('[WA-DEBUG] No pollEncKey found in original message!');
                        return;
                    }

                    // The bot is the creator
                    const meId = this.sock.user.id.split(':')[0] + '@s.whatsapp.net';
                    
                    // Generate all possible voter JIDs to try (LID, phone, combinations)
                    const possibleVoterJids = [
                        msg.key.remoteJid,
                        msg.key.participant,
                        msg.key.remoteJidAlt,
                        msg.key.participantAlt,
                        sender
                    ].filter(Boolean).flatMap(j => {
                        const rawPhone = j.split(':')[0].split('@')[0];
                        return [
                            `${rawPhone}@s.whatsapp.net`,
                            `${rawPhone}@lid`,
                            j.split(':')[0]
                        ];
                    });

                    // Remove duplicates
                    const uniqueJids = [...new Set(possibleVoterJids)];
                    
                    const meRaw = this.sock.user.id.split(':')[0].split('@')[0];
                    const possibleCreatorJids = [
                        `${meRaw}@s.whatsapp.net`,
                        `${meRaw}@lid`,
                        this.sock.user.id.split(':')[0]
                    ];
                    if (this.sock.authState?.creds?.me?.lid) {
                        possibleCreatorJids.push(this.sock.authState.creds.me.lid);
                        possibleCreatorJids.push(this.sock.authState.creds.me.lid.split(':')[0] + '@lid');
                    }
                    if (this.sock.user?.lid) {
                        possibleCreatorJids.push(this.sock.user.lid);
                        possibleCreatorJids.push(this.sock.user.lid.split(':')[0] + '@lid');
                    }
                    
                    const uniqueCreatorJids = [...new Set(possibleCreatorJids)].filter(Boolean);

                    console.log(`[WA-DEBUG] Trying decryption with Voter JIDs:`, uniqueJids, `and Creator JIDs:`, uniqueCreatorJids);

                    let decryptedVoteMsg = null;
                    for (let cj of uniqueCreatorJids) {
                        for (let vj of uniqueJids) {
                            try {
                                decryptedVoteMsg = decryptPollVote(pollUpdate.vote, {
                                    pollEncKey,
                                    pollCreatorJid: cj,
                                    pollMsgId: creationId,
                                    voterJid: vj,
                                });
                                console.log(`[WA-DEBUG] ✅ Decrypted successfully using voterJid: ${vj} and creatorJid: ${cj}`);
                                break;
                            } catch(e) {}
                        }
                        if (decryptedVoteMsg) break;
                    }

                    if (decryptedVoteMsg) {
                        const fakeUpdate = {
                            pollUpdateMessageKey: msg.key,
                            vote: decryptedVoteMsg
                        };
                        const votes = getAggregateVotesInPollMessage({
                            message: pollCreationMsg.message,
                            pollUpdates: [fakeUpdate]
                        }, meId); // passed meId so it normalizes

                        const selectedOption = votes.find(v => v.voters && v.voters.length > 0)?.name;
                        console.log(`[WA-DEBUG] Selected option: ${selectedOption}`);
                        
                        if (selectedOption) {
                            const allConfiguring = Array.from(this.jobs.values()).filter(j => (j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY') && (j.senderJid === sender || sender.includes(j.senderJid.split('@')[0])));
                            const job = allConfiguring.length > 0 ? allConfiguring[allConfiguring.length - 1] : null;
                            if (job) {
                                await this.processVote(job, sender, selectedOption, pollCreationMsg);
                            }
                        }
                    } else {
                        console.log(`[WA-DEBUG] ❌ Failed to decrypt poll vote with all attempted JIDs.`);
                    }
                } catch (err) {
                    console.error('[WA-DEBUG] Error processing poll vote:', err);
                }
            } else {
                console.log(`[WA-DEBUG] Poll creation message not found for ID: ${creationId}`);
            }
        }
    }

        async checkAndFinalizeBatch(batch) {
        const allDone = batch.files.every(f => f.status === 'ready' || f.status === 'error');
        if (!allDone) return;

        if (this.pendingBatches.get(batch.senderJid) === batch) {
            this.pendingBatches.delete(batch.senderJid);
        }

        const validFiles = batch.files.filter(f => f.status === 'ready' && f.buffer);
        if (validFiles.length === 0) {
            await this.sendMessageWithTyping(batch.senderJid, { text: '❌ Failed to process your uploaded files. Please try again.' });
            return;
        }

        try {
            const { PDFDocument } = require('pdf-lib');
            
            if (batch.targetJobId) {
                const job = this.jobs.get(batch.targetJobId);
                if (job) {
                    if (job.status === 'READY' || job.status === 'APPEND_CONFIRMATION') {
                        let targetPdf;
                        job.pendingAppendPath = job.pendingAppendPath || require('path').join(this.tempDir, `pending_${job.id}.pdf`);
                        if (fs.existsSync(job.pendingAppendPath)) {
                            const existingBytes = fs.readFileSync(job.pendingAppendPath);
                            targetPdf = await PDFDocument.load(existingBytes, { ignoreEncryption: true });
                        } else {
                            targetPdf = await PDFDocument.create();
                        }
                        
                        let additionalPages = 0;
                        for (const file of validFiles) {
                            try {
                                const srcDoc = await PDFDocument.load(file.buffer);
                                const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                                copiedPages.forEach(p => targetPdf.addPage(p));
                                additionalPages += srcDoc.getPageCount();
                            } catch (e) {
                                console.error('[WA] Failed to merge file into pending batch PDF:', e);
                            }
                        }
                        
                        const finalBuffer = await targetPdf.save();
                        fs.writeFileSync(job.pendingAppendPath, finalBuffer);
                        job.pendingFilesCount = (job.pendingFilesCount || 0) + validFiles.length;
                        job.pendingPagesCount = (job.pendingPagesCount || 0) + additionalPages;
                        
                        job.status = 'APPEND_CONFIRMATION';
                        this.saveJobs();
                        this.broadcastJobs();
                        
                        const d = DICT[job.lang || 'en_mr'] || DICT['en_mr'];
                        let settingsStr = '';
                        if (job.settings) {
                            settingsStr = `${job.settings.copies || 1} Copies, ${job.settings.color || 'Color'}, ${job.settings.pages_per_sheet > 1 ? job.settings.pages_per_sheet + ' Pages/Sheet' : 'Normal'}, ${job.settings.sides || 'Single Sided'}, ${job.settings.size || 'A4'}`;
                        }
                        const pollQ = d.appendPoll.q.replace('{settings}', settingsStr);
                        await this.sendMessageWithTyping(batch.senderJid, {
                            poll: {
                                name: pollQ,
                                values: d.appendPoll.opts,
                                selectableCount: 1
                            }
                        });
                        return;
                    }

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
                    } else if (job.status === 'CONFIGURING') {
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendMessageWithTyping(batch.senderJid, { text: "✅ File appended successfully! Please select an option below to continue:" });
                        setTimeout(() => {
                            this.sendNextPoll(batch.senderJid, job.id);
                        }, 500);
                    } else {
                        this.saveJobs();
                        this.broadcastJobs();
                    }
                    console.log(`[WA] Appended ${validFiles.length} files to job ${job.id}`);
                    return;
                }
            }

            // Create new job
            let finalBuffer;
            let finalFileName = validFiles[0].originalFileName.replace(/\.[^.]+$/, '.pdf');
            
            if (validFiles.length === 1) {
                finalBuffer = validFiles[0].buffer;
            } else {
                finalFileName = `${validFiles.length}_Files_Merged.pdf`;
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
            const filePath = require('path').join(this.tempDir, `${jobId}_${finalFileName}`);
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
            await this.sendMessageWithTyping(batch.senderJid, { text: '❌ Failed to combine your files. Please try sending them one by one.' });
        }
    }

        async processVote(job, sender, selectedOption, pollCreationMsg) {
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
            await this.sendMessageWithTyping(sender, { text: "Sorry, this order has already been paid for and sent to the printer. Settings cannot be changed." });
            return;
        }

        if (job.status === 'APPEND_CONFIRMATION') {
            if (selectedOption.includes('Yes') || selectedOption.includes('हाँ') || selectedOption.includes('हो')) {
                try {
                    const { PDFDocument } = require('pdf-lib');
                    let targetPdf;
                    if (fs.existsSync(job.filePath)) {
                        const existingBytes = fs.readFileSync(job.filePath);
                        targetPdf = await PDFDocument.load(existingBytes, { ignoreEncryption: true });
                    } else {
                        targetPdf = await PDFDocument.create();
                    }
                    
                    if (job.pendingAppendPath && fs.existsSync(job.pendingAppendPath)) {
                        const existingPendingBytes = fs.readFileSync(job.pendingAppendPath);
                        const srcDoc = await PDFDocument.load(existingPendingBytes, { ignoreEncryption: true });
                        const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                        copiedPages.forEach(p => targetPdf.addPage(p));
                        
                        try { fs.unlinkSync(job.pendingAppendPath); } catch(e) {}
                        delete job.pendingAppendPath;
                    }
                    
                    const finalBuffer = await targetPdf.save();
                    fs.writeFileSync(job.filePath, finalBuffer);
                    
                    job.totalPages = (job.totalPages || 0) + (job.pendingPagesCount || 0);
                    job.filesCount = (job.filesCount || 1) + (job.pendingFilesCount || 0);
                    
                    delete job.pendingPagesCount;
                    delete job.pendingFilesCount;
                    
                    job.status = 'READY';
                    this.saveJobs();
                    this.broadcastJobs();
                    
                    await this.sendMessageWithTyping(sender, { text: "✅ Extra file(s) added successfully! Generating updated payment link..." });
                } catch (err) {
                    console.error('[WA] Failed to process APPEND_CONFIRMATION yes vote:', err);
                    await this.sendMessageWithTyping(sender, { text: "❌ Error adding file. Please try again later." });
                }
            } else {
                if (job.pendingAppendPath && fs.existsSync(job.pendingAppendPath)) {
                    try { fs.unlinkSync(job.pendingAppendPath); } catch(e) {}
                }
                delete job.pendingAppendPath;
                delete job.pendingPagesCount;
                delete job.pendingFilesCount;
                
                job.status = 'READY';
                this.saveJobs();
                this.broadcastJobs();
                
                const msgText = job.lang === 'hi' 
                    ? "कृपया पहले अपने पिछले ऑर्डर का भुगतान पूरा करें। भुगतान हो जाने के बाद, आप इस फ़ाइल को नए ऑर्डर के लिए फिर से अपलोड कर सकते हैं।"
                    : "Please complete the payment for your previous order first. Once paid, you can upload this file again for a new order.";
                
                await this.sendMessageWithTyping(sender, { text: msgText });
            }
            return;
        }

        if (selectedOption.includes('Start again') || selectedOption.includes('पुन्हा सुरू करा') || selectedOption.includes('फिर से शुरू करें')) {
            this.jobs.delete(job.id);
            this.saveJobs();
            this.broadcastJobs();
            await this.sendMessageWithTyping(sender, { text: "Order Cancelled. Please send ONLY the files that need the same settings, finish the order, and then send the next file." });
            return;
        }

        if (selectedOption.includes('Add more files') || selectedOption.includes('आणखी फाईल्स जोडा') || selectedOption.includes('और फ़ाइलें जोड़ें')) {
            job.status = 'WAITING_FILES';
            this.saveJobs();
            this.broadcastJobs();
            await this.sendMessageWithTyping(sender, { text: "Waiting... Please send your additional files now." });
            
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
            if (job.pollStep <= 3) job.pollStep = 4;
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
                    const magicLink = `https://printget.in/shop/${this.shopConfig.shopId || ''}?wa_job_id=${job.id}`;
                    await this.sendMessageWithTyping(sender, { text: d.magicLink.replace('{link}', magicLink) });
                }
                // The Dashboard will handle generating the payment link on state change.
                return;
            }
            this.sendNextPoll(sender, job.id);
        }
    }

    async sendMessageWithTyping(jid, message) {
        if (!this.sock) return;
        try {
            await this.sock.sendPresenceUpdate('composing', jid);
            await new Promise(r => setTimeout(r, 800)); // 800ms natural delay
            await this.sock.sendPresenceUpdate('paused', jid);
            return await this.sock.sendMessage(jid, message);
        } catch (e) {
            console.error('[WA] Error in sendMessageWithTyping:', e);
            return await this.sock.sendMessage(jid, message).catch(err => console.error(err));
        }
    }

    async sendNextPoll(sender, jobId) {
        const job = this.jobs.get(jobId);
        if (!job) return;
        
        if (!job.lang) job.lang = 'en_mr';
        const d = DICT[job.lang] || DICT['en_mr'];

        try {
            if (job.pollStep === 0) {
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: { name: d.colorPoll.q, values: d.colorPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 1) {
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: { name: d.layoutPoll.q, values: d.layoutPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 1.5) {
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: { name: d.microPoll.q, values: d.microPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 2) {
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: { name: d.sidesPoll.q, values: d.sidesPoll.opts, selectableCount: 1 } });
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
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: { name: d.sizePoll.q, values: sizes, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            } else if (job.pollStep === 4) {
                await this.sendMessageWithTyping(sender, { text: d.copiesMsg });
            } else if (job.pollStep === 5) {
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: { name: d.editPoll.q, values: d.editPoll.opts, selectableCount: 1 } });
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            }
        } catch (e) {
            console.error('[WA] Failed to send poll:', e);
        }
    }

    async disconnect() {
        if (this.sock) {
            this.sock.end(undefined);
            this.sock = null;
        }
        // clear auth folder
        try {
            fs.rmSync(this.authDir, { recursive: true, force: true });
        } catch(e) {}
        
        this.status = 'DISCONNECTED';
        this.qrCode = null;
        this.user = null;
        this.jobs.clear();
        this.broadcastStatus();
        this.broadcastJobs();
    }

    getStatus() {
        return {
            status: this.status,
            qrCode: this.qrCode,
            user: this.user?.id ? this.user.id.split(':')[0] : null
        };
    }

    getJobs() {
        return Array.from(this.jobs.values());
    }

    clearJobs() {
        this.jobs.clear();
        this.saveJobs();
        this.broadcastJobs();
    }

    async sendTextMessage(phoneNumber, text) {
        if (this.status !== 'CONNECTED' || !this.sock) {
            console.error('[WA] Cannot send message: Not connected');
            return { success: false, error: 'WhatsApp not connected' };
        }
        
        try {
            // Strip any leading + or spaces just in case
            const cleanPhone = phoneNumber.toString().replace(/[^0-9]/g, '');
            const jid = `${cleanPhone}@s.whatsapp.net`;
            
            await this.sock.sendMessage(jid, { text });
            console.log(`[WA] Successfully sent manual message to ${cleanPhone}`);
            return { success: true };
        } catch (error) {
            console.error(`[WA] Failed to send text message to ${phoneNumber}:`, error);
            return { success: false, error: error.message };
        }
    }

    broadcastStatus() {
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-status-update', this.getStatus());
        }
    }
    
    broadcastQR() {
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-qr-update', this.qrCode);
        }
    }

    broadcastJobs() {
        this.saveJobs();
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-jobs-update', this.getJobs());
        }
    }
}

module.exports = WhatsAppBot;
