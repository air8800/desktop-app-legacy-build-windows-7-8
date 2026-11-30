const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, getAggregateVotesInPollMessage, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');
const path = require('path');
const fs = require('fs');
const os = require('os');
const qrcode = require('qrcode');

const { createClient } = require('@supabase/supabase-js');
const supabaseUrl = 'https://nnqqdlrarfdjmyjsxxrw.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXFkbHJhcmZkam15anN4eHJ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDcwMDI2MDQsImV4cCI6MjA2MjU3ODYwNH0.5E4Mbxtl4VlsKk71o6usEfwGjpHAaE9QAegL9LYYsWw';
const supabase = createClient(supabaseUrl, supabaseKey);

const ABORTED_IDLE_MS = 45 * 60 * 1000;          // Expire abandoned CONFIGURING/WAITING_FILES/APPEND_CONFIRMATION after 45m of inactivity
const UNPRINTED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // Expire unprinted READY/PAID jobs after 30 days
const PRINTED_GRACE_MS = 30 * 60 * 1000;         // Keep recently printed PDFs for at least 30m (spooler + quick reprints)
const PRINTED_MAX_AGE_MS = 24 * 60 * 60 * 1000;  // Delete printed PDFs older than 24h
const MAX_PRINTED_JOBS_KEEP = 20;                // Keep at most 20 recent printed jobs
const MAX_PRINTED_STORAGE_BYTES = 500 * 1024 * 1024; // 500 MB cap for completed WhatsApp PDFs
const ORPHAN_STAGING_AGE_MS = 15 * 60 * 1000;    // Clean stale staging/pending chunks after 15m
const ORPHAN_FILE_AGE_MS = 30 * 60 * 1000;       // Clean unreferenced leftover files in whatsapp-files after 30m
const MAX_ERROR_LOG_BYTES = 256 * 1024;          // Trim whatsapp-error.log if > 256 KB

const DICT = {
  'en_mr': {
    quickCopiesMsg: "📄 File received — {pages} pages\n\n✅ Default print settings:\n• Paper Size: A4\n• Color: Black & White\n• Print Type: Single Sided\n• Layout: Normal (1 page per sheet)\n\nHow many copies do you want?\nPlease type a number 👇\n\n(किती कॉपीज हव्या आहेत?)",
    confirmPoll: {
      q: "📋 Order Summary\n\nFiles: {files}\nPages: {pages}\nCopies: {copies}\n\nPaper Size: {size}\nColor: {color}\nPrint Type: {sides}{layout}\n\nTotal Cost: Rs {cost}\n\nSelect an option below:\n\n(खालीलपैकी एक पर्याय निवडा:)",
      opts: [
        "✅ Send to Print",
        "✅ Send to Print & Edit (Crop/Size)",
        "Change Print Settings",
        "Add More Documents"
      ]
    },
    colorPoll: { q: "Note: Send ONLY the files that need the SAME print settings.\nTo start over, choose Option 5.\n\nColor or Black & White?\n\n(कृपया प्रिंटचा रंग निवडा)", opts: ["Color", "B&W", "Add more files", "Switch to Hindi", "Start again"] },
    layoutPoll: { q: "Select the print layout:\n\n(कोणता लेआउट हवा आहे?)", opts: ["Normal", "Booklet (2 pages/sheet)", "Micro (4/6/9 pages/sheet)"] },
    microPoll: { q: "How many pages per sheet?\n\n(एका शीटवर किती पेजेस?)", opts: ["4 Pages per sheet", "6 Pages per sheet", "9 Pages per sheet"] },
    sidesPoll: { q: "Single sided or double sided?\n\n(एका साईडने की दोन्ही साईडने?)", opts: ["Single Sided", "Double Sided"] },
    sizePoll: { q: "Select the paper size:\n\n(कागदाचा साईझ निवडा)", opts: ["A4", "A3", "Legal"] },
    copiesMsg: "How many copies do you want?\nPlease type a number 👇\n\n(किती कॉपीज हव्या आहेत?)",
    editPoll: { q: "📁 Files received: {files}  ·  Total pages: {pages}\n\n*If any files are missing, tap Option 3 to add them.*\n\nDo you need any edits before printing?\n\n(फाईलमध्ये एडिटिंग करायचे आहे का?)", opts: ["Yes, I need edits", "No, print as is", "Add more files"] },
    queuedMsg: "✅ Order received!\n\nVerify and pay securely here:\n🔗 {link}\n\n_(Regular customers — your print will start automatically)_",
    invalidNumber: "Please type a valid number.",
    magicLink: "We need a few more details to complete your order.\nClick this secure link to select your print options:\n{link}\n\n_This link expires in 15 minutes._",
    appendPoll: { 
      q: "You have a pending order with these settings: {settings}\n\nAdd this new file to your current order?", 
      opts: ["Yes, add to this order", "No, start a new order"] 
    }
  },
  'hi': {
    quickCopiesMsg: "📄 फ़ाइल मिल गई — {pages} पेज\n\n✅ डिफ़ॉल्ट प्रिंट सेटिंग:\n• पेपर साइज: A4\n• रंग: ब्लैक एंड वाइट\n• प्रिंट टाइप: सिंगल साइड\n• लेआउट: नॉर्मल\n\nआपको कितनी कॉपी चाहिए?\nनंबर टाइप करें 👇",
    confirmPoll: {
      q: "📋 ऑर्डर समरी\n\nफाइलें: {files}\nपेज: {pages}\nकॉपी: {copies}\n\nपेपर साइज: {size}\nरंग: {color}\nप्रिंट टाइप: {sides}{layout}\n\nकुल लागत: Rs {cost}\n\nएक विकल्प चुनें:",
      opts: [
        "✅ प्रिंट के लिए भेजें",
        "✅ प्रिंट के लिए भेजें व बदलाव करें (Crop/Size)",
        "प्रिंट सेटिंग बदलें",
        "और फाइलें जोड़ें"
      ]
    },
    colorPoll: { q: "सिर्फ वही फ़ाइलें भेजें जिन्हें एक ही सेटिंग से प्रिंट करना है।\nफिर से शुरू करने के लिए विकल्प 5 चुनें।\n\nकलर चाहिए या ब्लैक एंड वाइट?", opts: ["कलर", "ब्लैक एंड वाइट", "और फ़ाइलें जोड़ें", "Switch to English", "फिर से शुरू करें"] },
    layoutPoll: { q: "प्रिंट लेआउट चुनें:", opts: ["नॉर्मल", "बुकलेट (2 पेज/शीट)", "माइक्रो (4/6/9 पेज/शीट)"] },
    microPoll: { q: "एक शीट पर कितने पेज चाहिए?", opts: ["4 पेज", "6 पेज", "9 पेज"] },
    sidesPoll: { q: "सिंगल साइड या डबल साइड?", opts: ["सिंगल साइड", "डबल साइड"] },
    sizePoll: { q: "पेपर साइज चुनें:" },
    copiesMsg: "आपको कितनी कॉपी चाहिए?\nनंबर टाइप करें 👇",
    editPoll: { q: "📁 फाइलें मिलीं: {files}  ·  पेज: {pages}\n\nप्रिंट से पहले कोई बदलाव चाहिए?", opts: ["हाँ, बदलाव चाहिए", "नहीं, ऐसे ही प्रिंट करें", "और फ़ाइलें जोड़ें"] },
    queuedMsg: "✅ ऑर्डर मिल गया!\n\nयहाँ सुरक्षित पेमेंट करें:\n🔗 {link}\n\n_(रेगुलर ग्राहक — आपका प्रिंट अपने आप शुरू होगा)_",
    invalidNumber: "कृपया सही नंबर टाइप करें।",
    magicLink: "ऑर्डर पूरा करने के लिए इस लिंक पर क्लिक करें:\n{link}\n\n_यह लिंक 15 मिनट में एक्सपायर होगा।_",
    appendPoll: { 
      q: "आपका एक पेंडिंग ऑर्डर है इन सेटिंग्स के साथ: {settings}\n\nक्या इस नई फ़ाइल को उसी ऑर्डर में जोड़ें?", 
      opts: ["हाँ, इस ऑर्डर में जोड़ें", "नहीं, नया ऑर्डर बनाएं"] 
    }
  }
};

function mapOptionToStandard(opt) {
    if (!opt) return opt;
    if (opt.includes('Print As Is') || opt.includes('Send to Print') || opt.includes('प्रिंट के लिए भेजें') || opt.includes('Confirm & Send Payment Link')) {
        // If it includes edit, it's NEED_EDIT, else CONFIRM_PAY
        if (opt.includes('Edit') || opt.includes('बदलाव करें')) return 'NEED_EDIT';
        return 'CONFIRM_PAY';
    }
    if (opt.includes('Request Edit') || opt.includes('बदलाव करें') || opt.includes('Edit File')) return 'NEED_EDIT';
    if (opt.includes('Change Print Settings') || opt.includes('प्रिंट सेटिंग बदलें')) return 'CUSTOM_SETTINGS';
    if (opt.includes('Add More Documents') || opt.includes('और फाइलें जोड़ें')) return 'ADD_MORE_DOCS';
    // --- ORIGINAL options ---
    if (opt.includes('Color') || opt.includes('रंग') || opt.includes('कलर')) return 'Color';
    if (opt.includes('B&W') || opt.includes('Black & White') || opt.includes('ब्लैक एंड व्हाइट') || opt.includes('ब्लॅक अँड व्हाईट') || opt.includes('ब्लैक एंड वाइट')) return 'B&W';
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
        this.tempDir = path.join(this.userDataPath, 'whatsapp-files');
        this.stagingDir = path.join(this.tempDir, '_staging');
        this.errorLogPath = path.join(this.tempDir, 'whatsapp-error.log');
        this.sock = null;
        this.status = 'DISCONNECTED';
        this.qrCode = null;
        this.user = null;
        this.lidToPhone = new Map();
        this.processedMessages = new Set();

        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }
        if (!fs.existsSync(this.stagingDir)) {
            fs.mkdirSync(this.stagingDir, { recursive: true });
        }
        
        // Load persistent LID mapping cache
        this.lidMapPath = path.join(this.userDataPath, 'lid-mapping.json');
        this.loadLidMap();

        this.jobs = new Map();
        this.jobsFilePath = path.join(this.userDataPath, 'wa-jobs.json');
        this.loadJobs();
        
        // Load shopConfig from disk (persisted from last session so it's available before renderer loads)
        this.shopConfigPath = path.join(this.userDataPath, 'wa-shop-config.json');
        this.shopConfig = { shopId: '', printers: [], costs: [] };
        this.loadShopConfig();
        
        this.pollMessages = new Map();
        this.pendingBatches = new Map();
        this.inFlightBatches = new Map();
        this._lastOrphanSweepAt = 0;

        // Defer startup orphan sweep slightly so app boot stays instant
        const startupSweepTimer = setTimeout(() => {
            this.sweepOrphanFiles();
        }, 15000);
        if (startupSweepTimer.unref) startupSweepTimer.unref();
        
        // Periodic smart retention & orphan file sweep (every 60s)
        const maintenanceTimer = setInterval(() => {
            this.runMaintenanceCycle();
        }, 60000);
        if (maintenanceTimer.unref) maintenanceTimer.unref();
    }

    isSameSender(senderA, senderB) {
        if (senderA === senderB) return true;
        
        const extractPhone = (jid) => {
            if (!jid) return null;
            if (jid.includes('@lid')) {
                const rawLid = jid.split('@')[0].split(':')[0];
                return this.lidToPhone.get(jid) || this.lidToPhone.get(rawLid + '@lid') || this.lidToPhone.get(rawLid) || null;
            }
            return jid.split('@')[0].split(':')[0];
        };
        
        const phoneA = extractPhone(senderA);
        const phoneB = extractPhone(senderB);
        return (phoneA && phoneB && phoneA === phoneB);
    }

    async connect() {
        if (this.status === 'CONNECTED' || this.status === 'CONNECTING') return;
        this.status = 'CONNECTING';
        this.broadcastStatus();

        try {
            // Fetch latest version dynamically to avoid 405 Method Not Allowed error
            const { version } = await fetchLatestBaileysVersion();
            const { state, saveCreds } = await useMultiFileAuthState(this.authDir);

            // Pre-populate LID map from creds
            this.buildLidMapFromCreds();

            this.sock = makeWASocket({
                version,
                auth: state,
                browser: Browsers.macOS('Desktop'),
                printQRInTerminal: false,
                logger: pino({ level: 'silent' }, pino.destination({ dest: process.platform === 'win32' ? 'nul' : '/dev/null', sync: false })),
                connectTimeoutMs: 60000,
                defaultQueryTimeoutMs: 60000,
                keepAliveIntervalMs: 30000,
                syncFullHistory: false,
                markOnlineOnConnect: false,
                generateHighQualityLinkPreview: false,
                retryRequestDelayMs: 2000,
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
                const statusCode = (lastDisconnect?.error)?.output?.statusCode;
                const errorReason = (lastDisconnect?.error)?.data?.reason;
                const shouldReconnect = statusCode !== DisconnectReason.loggedOut;
                
                if (statusCode === 405 || errorReason === '405') {
                    // 405 = stale session files. Clear session files (NOT creds.json) and reconnect.
                    console.warn(`[WA] ⚠️ 405 Method Not Allowed (location: ${(lastDisconnect?.error)?.data?.location || 'unknown'}). Clearing stale session files...`);
                    try {
                        const files = fs.readdirSync(this.authDir);
                        let cleared = 0;
                        for (const f of files) {
                            // Delete session-*.json files but keep creds.json, app-state-*, etc.
                            if (f.startsWith('session-') && f.endsWith('.json')) {
                                fs.unlinkSync(path.join(this.authDir, f));
                                cleared++;
                            }
                        }
                        console.log(`[WA] Cleared ${cleared} stale session files. Reconnecting...`);
                    } catch(e) {
                        console.error('[WA] Failed to clear session files:', e.message);
                    }
                    // Use longer delay for 405 to avoid rapid-fire retries
                    const delay = Math.min(5000 * (this._reconnectAttempts405 || 1), 30000);
                    this._reconnectAttempts405 = ((this._reconnectAttempts405 || 0) + 1);
                    console.log(`[WA] Reconnecting in ${delay / 1000}s (attempt ${this._reconnectAttempts405})...`);
                    this.broadcastStatus();
                    setTimeout(() => {
                        this.status = 'DISCONNECTED'; // Reset so connect() proceeds
                        this.connect();
                    }, delay);
                } else if (shouldReconnect) {
                    console.error('WhatsApp connection closed due to error:', lastDisconnect?.error, 'reconnecting...');
                    this._reconnectAttempts405 = 0; // Reset 405 counter on normal reconnect
                    setTimeout(() => {
                        this.connect();
                    }, 2000);
                } else {
                    console.log('WhatsApp logged out. Clearing auth and regenerating QR...');
                    this._reconnectAttempts405 = 0;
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
                this._reconnectAttempts405 = 0; // Reset 405 counter on successful connect
                this.user = this.sock.user;
                // Store own phone so we never send to ourselves or poison LID map with own number
                if (this.sock.user?.id) {
                    this.ownPhone = this.sock.user.id.split(':')[0].split('@')[0];
                    console.log(`[WA] Own phone stored: ${this.ownPhone}`);
                    // Clean up any corrupted LID map entries that point to our own number
                    // (except for our own LID which is legitimate)
                    const ownLid = this.sock.user?.lid?.split(':')[0]?.split('@')[0];
                    let cleaned = 0;
                    for (const [lid, phone] of this.lidToPhone.entries()) {
                        if (phone === this.ownPhone && lid !== (ownLid + '@lid') && lid !== this.sock.user?.lid) {
                            this.lidToPhone.delete(lid);
                            cleaned++;
                        }
                    }
                    if (cleaned > 0) {
                        console.log(`[WA] Cleaned ${cleaned} corrupted LID map entries pointing to own phone`);
                        this.saveLidMap();
                    }
                }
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
                if (key?.remoteJid && (key.remoteJid.endsWith('@g.us') || key.remoteJid === 'status@broadcast')) {
                    continue;
                }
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
                                const sender = key.remoteJid;
                                if (!sender || sender.endsWith('@g.us') || sender === 'status@broadcast') continue;

                                // Use robust isSameSender matching instead of fragile includes()
                                const allConfiguring = Array.from(this.jobs.values()).filter(j => 
                                    (j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY' || j.status === 'APPEND_CONFIRMATION') && 
                                    this.isSameSender(j.senderJid, sender)
                                );
                                const job = allConfiguring.length > 0 ? allConfiguring[allConfiguring.length - 1] : null;
                                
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

    _normalizePath(targetPath) {
        if (!targetPath || typeof targetPath !== 'string') return '';
        const resolved = path.resolve(targetPath);
        return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
    }

    _writeJsonAtomic(filePath, data) {
        const dir = path.dirname(filePath);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const tmpPath = `${filePath}.tmp`;
        const bakPath = `${filePath}.bak`;
        const json = JSON.stringify(data, null, 2);
        fs.writeFileSync(tmpPath, json, 'utf8');
        if (fs.existsSync(filePath)) {
            try {
                fs.copyFileSync(filePath, bakPath);
            } catch {}
        }
        try {
            fs.renameSync(tmpPath, filePath);
        } catch {
            fs.writeFileSync(filePath, json, 'utf8');
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
        }
    }

    _readJsonWithBackup(filePath) {
        const candidates = [filePath, `${filePath}.bak`];
        for (const candidate of candidates) {
            if (!fs.existsSync(candidate)) continue;
            try {
                const raw = fs.readFileSync(candidate, 'utf8');
                if (!raw || !raw.trim()) continue;
                return JSON.parse(raw);
            } catch (err) {
                console.warn(`[WA] Failed to parse ${path.basename(candidate)}:`, err.message);
            }
        }
        return null;
    }

    _collectActivePaths(ignoreJobId = null) {
        const active = new Set();
        for (const [id, job] of this.jobs.entries()) {
            if (ignoreJobId && id === ignoreJobId) continue;
            if (job?.filePath) active.add(this._normalizePath(job.filePath));
            if (job?.pendingAppendPath) active.add(this._normalizePath(job.pendingAppendPath));
        }
        for (const batch of [...this.pendingBatches.values(), ...this.inFlightBatches.values()]) {
            for (const f of batch?.files || []) {
                if (f?.tempFilePath) active.add(this._normalizePath(f.tempFilePath));
            }
        }
        return active;
    }

    _safeUnlink(filePath, reason = '') {
        if (!filePath || !fs.existsSync(filePath)) return false;
        try {
            fs.unlinkSync(filePath);
            console.log(`[WA-CLEANUP] Deleted ${path.basename(filePath)}${reason ? ` (${reason})` : ''}`);
            return true;
        } catch (err) {
            if (err && (err.code === 'EBUSY' || err.code === 'EPERM')) {
                console.warn(`[WA-CLEANUP] File busy/locked, will retry in sweep: ${path.basename(filePath)}`);
            } else {
                console.error(`[WA-CLEANUP] Failed to delete ${filePath}:`, err.message);
            }
            return false;
        }
    }

    _deleteJobFiles(job, ignoreJobId = null, reason = '') {
        if (!job) return;
        const activePaths = this._collectActivePaths(ignoreJobId || job.id);
        if (job.filePath && !activePaths.has(this._normalizePath(job.filePath))) {
            this._safeUnlink(job.filePath, reason || job.status);
        }
        if (job.pendingAppendPath && !activePaths.has(this._normalizePath(job.pendingAppendPath))) {
            this._safeUnlink(job.pendingAppendPath, reason ? `${reason} pending` : 'pending append');
        }
        delete job.pendingAppendPath;
    }

    _pruneJobsInMemory() {
        const now = Date.now();
        let changed = false;
        const printedJobs = [];

        for (const [id, job] of Array.from(this.jobs.entries())) {
            const lastActivity = job.updatedAt || job.timestamp || 0;

            if (job.status === 'CANCELLED') {
                const cancelledAt = job.cancelledAt || lastActivity;
                // Keep UI-cancelled jobs briefly if recent; drop immediately once past grace period or missing file
                if (!job.filePath || !fs.existsSync(job.filePath) || now - cancelledAt > PRINTED_GRACE_MS) {
                    this._deleteJobFiles(job, id, 'cancelled');
                    this.jobs.delete(id);
                    changed = true;
                }
                continue;
            }

            if (job.status === 'COMPLETED' || job.status === 'PRINTED') {
                printedJobs.push([id, job]);
                continue;
            }

            if (
                (job.status === 'CONFIGURING' || job.status === 'WAITING_FILES' || job.status === 'APPEND_CONFIRMATION') &&
                now - lastActivity > ABORTED_IDLE_MS
            ) {
                console.log(`[WA-CLEANUP] Expiring idle ${job.status} job ${id}`);
                this._deleteJobFiles(job, id, 'abandoned');
                this.jobs.delete(id);
                changed = true;
                continue;
            }

            if (now - lastActivity > UNPRINTED_MAX_AGE_MS) {
                console.log(`[WA-CLEANUP] Expiring 30-day unprinted job ${id}`);
                this._deleteJobFiles(job, id, '30d unprinted');
                this.jobs.delete(id);
                changed = true;
            }
        }

        // Smart printed job retention: sort oldest-printed first (`printedAt`, not upload time)
        printedJobs.sort((a, b) => {
            const ta = a[1].printedAt || a[1].updatedAt || a[1].timestamp || 0;
            const tb = b[1].printedAt || b[1].updatedAt || b[1].timestamp || 0;
            return ta - tb;
        });

        let totalPrintedBytes = 0;
        const jobFileSizes = new Map();
        for (const [id, job] of printedJobs) {
            let size = 0;
            if (job.filePath && fs.existsSync(job.filePath)) {
                try {
                    size = fs.statSync(job.filePath).size || 0;
                } catch {}
            }
            jobFileSizes.set(id, size);
            totalPrintedBytes += size;
        }

        let remainingCount = printedJobs.length;
        for (const [id, job] of printedJobs) {
            const printedAt = job.printedAt || job.updatedAt || job.timestamp || 0;
            const pastGrace = now - printedAt >= PRINTED_GRACE_MS;
            const fileMissing = !job.filePath || !fs.existsSync(job.filePath);

            if (fileMissing && pastGrace) {
                this._deleteJobFiles(job, id, 'printed missing');
                this.jobs.delete(id);
                remainingCount--;
                changed = true;
                continue;
            }

            if (!pastGrace) continue;

            const overAge = now - printedAt > PRINTED_MAX_AGE_MS;
            const overCount = remainingCount > MAX_PRINTED_JOBS_KEEP;
            const overQuota = totalPrintedBytes > MAX_PRINTED_STORAGE_BYTES;

            if (overAge || overCount || overQuota) {
                const reason = overQuota ? 'storage quota' : (overAge ? '24h printed age' : 'max printed count');
                this._deleteJobFiles(job, id, reason);
                totalPrintedBytes -= (jobFileSizes.get(id) || 0);
                this.jobs.delete(id);
                remainingCount--;
                changed = true;
            }
        }

        return changed;
    }

    sweepOrphanFiles() {
        const now = Date.now();
        this._lastOrphanSweepAt = now;
        try {
            const activePaths = this._collectActivePaths();

            const sweepDir = (dirPath, isStagingSubdir) => {
                if (!fs.existsSync(dirPath)) return;
                const entries = fs.readdirSync(dirPath, { withFileTypes: true });
                for (const entry of entries) {
                    if (!entry.isFile()) continue;
                    const fullPath = path.join(dirPath, entry.name);
                    if (entry.name === 'whatsapp-error.log') {
                        try {
                            const st = fs.statSync(fullPath);
                            if (st.size > MAX_ERROR_LOG_BYTES) {
                                fs.writeFileSync(fullPath, '[truncated previous log]\n', 'utf8');
                            }
                        } catch {}
                        continue;
                    }
                    if (activePaths.has(this._normalizePath(fullPath))) continue;
                    try {
                        const stats = fs.statSync(fullPath);
                        const lastModified = stats.mtimeMs || stats.birthtimeMs || 0;
                        const ageMs = now - lastModified;
                        const isTransient = isStagingSubdir || entry.name.startsWith('staging_') || entry.name.startsWith('pending_');
                        const maxAge = isTransient ? ORPHAN_STAGING_AGE_MS : ORPHAN_FILE_AGE_MS;
                        if (ageMs > maxAge) {
                            this._safeUnlink(fullPath, isTransient ? 'orphan staging' : 'orphan leftover');
                        }
                    } catch {}
                }
            };

            sweepDir(this.stagingDir, true);
            sweepDir(this.tempDir, false);
        } catch (err) {
            console.warn('[WA-CLEANUP] Orphan sweep error:', err.message);
        }
    }

    runMaintenanceCycle() {
        const changed = this._pruneJobsInMemory();
        if (changed) {
            this.saveJobs();
            this.broadcastJobs();
        }
        if (Date.now() - this._lastOrphanSweepAt >= 15 * 60 * 1000) {
            this.sweepOrphanFiles();
        }
    }

    saveLidMap() {
        try {
            this._writeJsonAtomic(this.lidMapPath, Object.fromEntries(this.lidToPhone));
            this.checkStuckJobs();
        } catch(e) {
            console.error('[WA] Failed to save lid map:', e.message);
        }
    }

    loadLidMap() {
        try {
            const loadPath = this.lidMapPath;
            const defaultPath = path.join(__dirname, 'default-lid-mapping.json');

            // If it's a fresh install on a new PC, the AppData mapping won't exist yet
            if (!fs.existsSync(loadPath) && fs.existsSync(defaultPath)) {
                console.log('[WA] New install detected: pre-loading bundled LID mappings');
                if (!fs.existsSync(this.userDataPath)) fs.mkdirSync(this.userDataPath, { recursive: true });
                fs.copyFileSync(defaultPath, loadPath);
            }

            const data = this._readJsonWithBackup(loadPath);
            if (data) {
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
            const data = this._readJsonWithBackup(this.jobsFilePath);
            if (data) {
                for (const [k, v] of Object.entries(data)) {
                    this.jobs.set(k, v);
                }
                console.log(`[WA] Loaded ${this.jobs.size} WA jobs from disk`);
                if (this._pruneJobsInMemory()) {
                    this.saveJobs();
                }
            }
        } catch(e) {
            console.error('[WA] Failed to load jobs:', e.message);
        }
    }

    saveJobs() {
        try {
            this._pruneJobsInMemory();
            this._writeJsonAtomic(this.jobsFilePath, Object.fromEntries(this.jobs));
        } catch(e) {
            console.error('[WA] Failed to save jobs:', e.message);
        }
    }

    markJobPrinting(jobId) {
        if (this.jobs.has(jobId)) {
            const job = this.jobs.get(jobId);
            job.status = 'PRINTING';
            job.updatedAt = Date.now();
            this.broadcastJobs();
        }
    }

    markJobPrinted(jobId) {
        if (this.jobs.has(jobId)) {
            const job = this.jobs.get(jobId);
            const now = Date.now();
            job.status = 'COMPLETED';
            job.printedAt = now;
            job.updatedAt = now;
            this.broadcastJobs();
        }
    }

    removeJob(jobId, { onlyIfFinished = false, cancelOnly = false } = {}) {
        const job = this.jobs.get(jobId);
        if (!job) return { success: false, removed: false };

        const isFinished = job.status === 'COMPLETED' || job.status === 'PRINTED' || job.status === 'CANCELLED';
        if (onlyIfFinished && !isFinished) {
            return { success: false, removed: false, skippedActive: true };
        }

        if (cancelOnly && !isFinished) {
            const now = Date.now();
            job.status = 'CANCELLED';
            job.cancelledAt = now;
            job.updatedAt = now;
            this.broadcastJobs();
            return { success: true, cancelled: true };
        }

        this._deleteJobFiles(job, jobId, 'removed');
        this.jobs.delete(jobId);
        this.broadcastJobs();
        return { success: true, removed: true };
    }

    saveShopConfig() {
        try {
            if (!this.shopConfigPath) return;
            // Only persist shopId and costs (not full printer objects — to keep file lean)
            const toSave = {
                shopId: this.shopConfig?.shopId || '',
                costs: this.shopConfig?.costs || []
            };
            this._writeJsonAtomic(this.shopConfigPath, toSave);
            console.log(`[WA] shopConfig saved to disk (shopId: ${toSave.shopId})`);
        } catch(e) {
            console.error('[WA] Failed to save shopConfig:', e.message);
        }
    }

    loadShopConfig() {
        try {
            if (this.shopConfigPath) {
                const saved = this._readJsonWithBackup(this.shopConfigPath);
                if (saved?.shopId) {
                    this.shopConfig = { shopId: saved.shopId, printers: [], costs: saved.costs || [] };
                    console.log(`[WA] Loaded shopConfig from disk (shopId: ${saved.shopId}, costs: ${(saved.costs || []).length})`);
                }
            }
        } catch(e) {
            console.error('[WA] Failed to load shopConfig:', e.message);
        }
    }

    /**
     * Called from main.js IPC handler instead of directly assigning shopConfig.
     * Persists config to disk and flushes any pending Supabase upserts that
     * were queued because shopId wasn't available yet when the job arrived.
     */
    async setShopConfig(config) {
        this.shopConfig = config;
        this.saveShopConfig();

        // Flush any jobs that were received before shopConfig was ready
        if (this._pendingSupabaseUpserts && this._pendingSupabaseUpserts.size > 0 && config.shopId) {
            console.log(`[WA] Flushing ${this._pendingSupabaseUpserts.size} pending Supabase upserts now that shopConfig is ready`);
            for (const [jobId, { totalPages, job }] of this._pendingSupabaseUpserts.entries()) {
                try {
                    console.log(`[WA] Flushing pending upsert for job ${jobId}`);
                    const { data, error } = await supabase.from('print_jobs').upsert({
                        id: jobId,
                        shop_id: config.shopId,
                        filename: job.fileName || 'image.pdf',
                        customer_name: job.sender?.substring(0, 50) || 'Unknown',
                        customer_phone: job.phoneNumber?.replace(/\D/g, '').substring(0, 15) || null,
                        file_url: '__whatsapp__',
                        job_status: 'pending',
                        total_cost: 0,
                        total_pages: totalPages,
                        paper_size: 'A4',
                        color_mode: 'BW',
                        print_type: 'Single',
                        copies: 1
                    }).select('shop_order_number').single();
                    if (error) {
                        console.error(`[WA] Flushed upsert error for job ${jobId}:`, error.message || error);
                    } else if (data && data.shop_order_number) {
                        if (!this.jobOrderNumbers) this.jobOrderNumbers = new Map();
                        this.jobOrderNumbers.set(jobId, String(data.shop_order_number));
                        job.shopOrderNumber = String(data.shop_order_number);
                        this.broadcastJobs();
                        console.log(`[WA] Flushed job ${jobId} to Supabase. Order number: ${data.shop_order_number}`);
                    }
                } catch(err) {
                    console.error(`[WA] Failed flushing Supabase upsert for job ${jobId}:`, err);
                }
            }
            this._pendingSupabaseUpserts.clear();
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

        // UNWRAP MESSAGE (Ephemeral, View Once, Captions)
        let actualMsg = msg.message;
        if (actualMsg?.ephemeralMessage) actualMsg = actualMsg.ephemeralMessage.message;
        if (actualMsg?.viewOnceMessage) actualMsg = actualMsg.viewOnceMessage.message;
        if (actualMsg?.viewOnceMessageV2) actualMsg = actualMsg.viewOnceMessageV2.message;
        if (actualMsg?.documentWithCaptionMessage) actualMsg = actualMsg.documentWithCaptionMessage.message;

        // DEDUPLICATION: WhatsApp Multi-Device can deliver the same message twice (Standard JID & LID)
        if (msg.key?.id) {
            if (this.processedMessages.has(msg.key.id)) {
                console.log(`[WA] Duplicate message ${msg.key.id} ignored`);
                return;
            }
            this.processedMessages.add(msg.key.id);
            if (this.processedMessages.size > 1000) {
                const firstItem = this.processedMessages.values().next().value;
                this.processedMessages.delete(firstItem);
            }
        }

        // Only process pollCreationMessage if fromMe is true, ignore ALL OTHER fromMe messages
        if (msg.key.fromMe) {
            if (actualMsg?.pollCreationMessage) {
                this.pollMessages.set(msg.key.id, msg);
            }
            return;
        }

        // Also ignore if sender is explicitly our own phone number (to prevent synced messages from creating duplicate jobs)
        if (this.ownPhone && sender.includes(this.ownPhone)) {
            console.log('[WA] Ignoring message explicitly synced from our own phone number');
            return;
        }

        // ===== DEBUG: Dump everything to find where the real phone number is =====
        console.log('[WA-DEBUG] ========== INCOMING MESSAGE ==========');
        console.log('[WA-DEBUG] sender:', sender);
        console.log('[WA-DEBUG] msg keys:', actualMsg ? Object.keys(actualMsg) : 'No message object');
        
        // ===== END DEBUG =====
        
        // Handle Document/Image
        const actualDocument = actualMsg?.documentMessage;
        const actualImage = actualMsg?.imageMessage;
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
                let altJid = msg.key.remoteJidAlt || msg.key.participantAlt;
                // Fix WhatsApp bug: remoteJidAlt sometimes has double suffix like 917028478136@s.whatsapp.net@s.whatsapp.net
                if (altJid && altJid.includes('@s.whatsapp.net@s.whatsapp.net')) {
                    altJid = altJid.replace('@s.whatsapp.net@s.whatsapp.net', '@s.whatsapp.net');
                }
                if (altJid && altJid.includes('@s.whatsapp.net')) {
                    const altPhone = altJid.split('@')[0].split(':')[0];
                    // CRITICAL: remoteJidAlt is the RECIPIENT (shop) not the sender.
                    // Never map a customer's LID to the shop's own number.
                    const isOwnPhone = this.ownPhone && altPhone === this.ownPhone;
                    if (!isOwnPhone) {
                        phoneNumber = `+${altPhone}`;
                        if (sender.includes('@lid')) {
                            this.lidToPhone.set(sender, altPhone);
                            this.lidToPhone.set(rawId + '@lid', altPhone);
                            this.saveLidMap();
                        }
                    } else {
                        console.log(`[WA] Skipping altJid ${altJid} — it is the shop's own number, not the customer's`);
                    }
                }
                if (!phoneNumber) {
                    if (sender.includes('@lid')) {
                        const resolved = this.lidToPhone.get(sender) || this.lidToPhone.get(rawId + '@lid');
                        // Only use resolved phone if it's not our own number
                        if (resolved && resolved !== this.ownPhone) {
                            phoneNumber = `+${resolved}`;
                        } else if (resolved === this.ownPhone) {
                            console.log(`[WA] LID ${sender} was wrongly mapped to own phone — treating as unknown`);
                        }
                    } else if (sender.includes('@s.whatsapp.net')) {
                        phoneNumber = `+${rawId}`;
                    }
                }

                // Batching Logic - Initialize Batch if needed
                let currentBatch = this.pendingBatches.get(sender);
                
                if (currentBatch && currentBatch.locked) {
                    // Keep reference in inFlightBatches until job creation finishes so slow/large uploads
                    // arriving right after the 3s window attach to the same job instead of splitting.
                    this.pendingBatches.delete(sender);
                    currentBatch = null;
                }

                if (!currentBatch) {
                    // Ultimate Flow: Check if there is an active job for this sender that can accept new files
                    const allSenderJobs = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender));
                    // Use reverse() to ensure we pick the LATEST active job if multiple exist.
                    // NOTE: 'READY' is intentionally excluded — once a job has a payment link sent,
                    // it is finalized. Any new file from that sender starts a brand new order.
                    const activeJob = allSenderJobs.reverse().find(j => j.status === 'CONFIGURING' || j.status === 'WAITING_FILES');
                    const inFlight = this.inFlightBatches.get(sender);
                    
                    let resolveBatchJob;
                    const batchDonePromise = new Promise(r => { resolveBatchJob = r; });

                    const newBatch = {
                        files: [],
                        timer: null,
                        senderJid: sender,
                        senderName,
                        phoneNumber: phoneNumber || 'Resolving...',
                        locked: false,
                        targetJobId: activeJob ? activeJob.id : null,
                        waitForParentBatch: (!activeJob && inFlight) ? inFlight.donePromise : null,
                        donePromise: batchDonePromise,
                        resolveDone: resolveBatchJob
                    };
                    this.pendingBatches.set(sender, newBatch);
                    this.inFlightBatches.set(sender, newBatch);
                    currentBatch = newBatch;
                }

                if (!fs.existsSync(this.stagingDir)) {
                    fs.mkdirSync(this.stagingDir, { recursive: true });
                }
                const stagingId = require('crypto').randomUUID();
                const stagingPath = path.join(this.stagingDir, `staging_${stagingId}_${fileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
                const fileRecord = {
                    msg,
                    isDocument,
                    isImage,
                    originalFileName,
                    tempFilePath: null,
                    status: 'downloading'
                };
                currentBatch.files.push(fileRecord);

                // Reset timer for sliding window
                if (currentBatch.timer) clearTimeout(currentBatch.timer);
                currentBatch.timer = setTimeout(() => {
                    currentBatch.locked = true;
                    this.checkAndFinalizeBatch(currentBatch);
                }, 3000);

                // --- BACKGROUND PROCESSING (Stream Download, Convert, USYNC, DP) ---
                (async () => {
                    try {
                        const downloadCtx = {
                            logger: pino({ level: 'silent' }),
                            ...(this.sock?.updateMediaMessage ? { reuploadRequest: this.sock.updateMediaMessage } : {})
                        };

                        if (isImgToPdf) {
                            let buffer = await downloadMediaMessage(msg, 'buffer', {}, downloadCtx);
                            console.log(`[WA] Converting image to PDF in background...`);
                            const { PDFDocument } = require('pdf-lib');
                            const jpegBuffer = await this.convertImageBufferToJpeg(buffer);
                            buffer = null; // allow GC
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
                            const pdfBytes = await pdfDoc.save();
                            fs.writeFileSync(stagingPath, pdfBytes);
                            fileRecord.tempFilePath = stagingPath;
                        } else {
                            // Stream PDFs/documents directly to disk so large files (50MB-500MB+) don't fill Node/32-bit RAM
                            const { pipeline } = require('stream/promises');
                            const mediaStream = await downloadMediaMessage(msg, 'stream', {}, downloadCtx);
                            await pipeline(mediaStream, fs.createWriteStream(stagingPath));
                            fileRecord.tempFilePath = stagingPath;
                        }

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
                        try { fs.writeFileSync(this.errorLogPath, err.message + '\n' + err.stack); } catch {}
                        fileRecord.status = 'error';
                        if (currentBatch.locked) {
                            this.checkAndFinalizeBatch(currentBatch);
                        }
                    }
                })();

            } catch (err) {
                console.error('Error downloading file', err);
                try { fs.writeFileSync(this.errorLogPath, err.message + '\n' + (err.stack||'') + '\n' + JSON.stringify(err, null, 2)); } catch {}
            }
        }

        const text = msg.message?.conversation || msg.message?.extendedTextMessage?.text;
        if (text) {
            if (text.toLowerCase() === 'reset' || text.toLowerCase() === 'cancel') {
                const allSenderJobs = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender));
                const activeJob = allSenderJobs.reverse().find(j => j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY' || j.status === 'APPEND_CONFIRMATION');
                if (activeJob) {
                    this._deleteJobFiles(activeJob, activeJob.id, 'user reset');
                    this.jobs.delete(activeJob.id);
                    this.broadcastJobs();
                    this.sendMessageWithTyping(sender, { text: "✅ Your pending order has been cancelled. Please send a new PDF or Image to start a fresh order." });
                    console.log(`[WA] Cancelled job ${activeJob.id} via user reset command`);
                    return;
                }
            }
            const allConfiguring = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender) && j.status === 'CONFIGURING');
            const job = allConfiguring.length > 0 ? allConfiguring[allConfiguring.length - 1] : null;
            // Accept copies at step 0 (quick default flow) AND step 4 (custom full flow)
            if (job && (job.pollStep === 0 || job.pollStep === 4)) {
                const copies = parseInt(text);
                if (!isNaN(copies) && copies > 0) {
                    job.settings.copies = copies;
                    job.pollStep = 'CONFIRM'; // Always go to confirmation summary poll
                    job.updatedAt = Date.now();
                    this.broadcastJobs();
                    console.log(`[WA] Copies set to ${copies}, advancing to CONFIRM poll for job ${job.id}`);
                    await this.sendNextPoll(sender, job.id);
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
                    const rawInputJids = [
                        msg.key.remoteJid,
                        msg.key.participant,
                        msg.key.remoteJidAlt,
                        msg.key.participantAlt,
                        sender
                    ].filter(Boolean).map(j => {
                        // Fix double @s.whatsapp.net suffix bug
                        if (j.includes('@s.whatsapp.net@s.whatsapp.net')) {
                            return j.replace('@s.whatsapp.net@s.whatsapp.net', '@s.whatsapp.net');
                        }
                        return j;
                    });
                    
                    const possibleVoterJids = rawInputJids.flatMap(j => {
                        const rawPhone = j.split(':')[0].split('@')[0];
                        return [
                            `${rawPhone}@s.whatsapp.net`,
                            `${rawPhone}@lid`,
                            j.split(':')[0]
                        ];
                    });

                    // Also try the LID-resolved phone number as a voter
                    if (sender.includes('@lid')) {
                        const resolvedPhone = this.lidToPhone.get(sender) || this.lidToPhone.get(sender.split('@')[0].split(':')[0] + '@lid');
                        if (resolvedPhone) {
                            possibleVoterJids.push(`${resolvedPhone}@s.whatsapp.net`);
                            possibleVoterJids.push(`${resolvedPhone}@lid`);
                        }
                    }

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
                            const allConfiguring = Array.from(this.jobs.values()).filter(j => 
                                (j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY' || j.status === 'APPEND_CONFIRMATION') && 
                                this.isSameSender(j.senderJid, sender)
                            );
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

    async convertImageBufferToJpeg(buffer) {
        // Prefer sharp only if available in this runtime; otherwise use Electron's built-in nativeImage
        // (works in both 32-bit and 64-bit packaged Windows 7/8/10 builds with zero extra DLLs).
        try {
            const sharp = require('sharp');
            return await sharp(buffer).jpeg({ quality: 95 }).toBuffer();
        } catch {
            const { nativeImage } = require('electron');
            const img = nativeImage.createFromBuffer(buffer);
            if (!img || img.isEmpty()) {
                throw new Error('Could not decode image buffer');
            }
            const jpeg = img.toJPEG(95);
            if (!jpeg || jpeg.length === 0) {
                throw new Error('Could not encode image to JPEG');
            }
            return jpeg;
        }
    }

    async checkAndFinalizeBatch(batch) {
        if (batch._finalizing) return;
        const allDone = batch.files.every(f => f.status === 'ready' || f.status === 'error');
        if (!allDone) return;
        batch._finalizing = true;

        if (this.pendingBatches.get(batch.senderJid) === batch) {
            this.pendingBatches.delete(batch.senderJid);
        }

        const cleanupTempFiles = (files) => {
            for (const f of files) {
                if (f.tempFilePath && fs.existsSync(f.tempFilePath)) {
                    try { fs.unlinkSync(f.tempFilePath); } catch (e) {}
                }
            }
        };

        try {
            // If an earlier batch from this sender was still finishing download when this batch started,
            // wait for its jobId so rapid multi-file bursts merge into one order.
            if (!batch.targetJobId && batch.waitForParentBatch) {
                try {
                    const parentJobId = await batch.waitForParentBatch;
                    if (parentJobId) {
                        const parentJob = this.jobs.get(parentJobId);
                        if (parentJob && (parentJob.status === 'CONFIGURING' || parentJob.status === 'WAITING_FILES')) {
                            batch.targetJobId = parentJobId;
                        }
                    }
                } catch {}
            }

            const validFiles = batch.files.filter(f => f.status === 'ready' && f.tempFilePath && fs.existsSync(f.tempFilePath));
            if (validFiles.length === 0) {
                cleanupTempFiles(batch.files);
                await this.sendMessageWithTyping(batch.senderJid, { text: '❌ Failed to process your uploaded files. Please try again.' });
                batch.resolveDone?.(null);
                return;
            }

            const { PDFDocument } = require('pdf-lib');
            const skippedFiles = [];
            
            if (batch.targetJobId) {
                const job = this.jobs.get(batch.targetJobId);
                if (job) {
                    if (job.status === 'READY' || job.status === 'APPEND_CONFIRMATION') {
                        let targetPdf;
                        if (!fs.existsSync(this.stagingDir)) fs.mkdirSync(this.stagingDir, { recursive: true });
                        job.pendingAppendPath = job.pendingAppendPath || require('path').join(this.stagingDir, `pending_${job.id}.pdf`);
                        if (fs.existsSync(job.pendingAppendPath)) {
                            const existingBytes = fs.readFileSync(job.pendingAppendPath);
                            targetPdf = await PDFDocument.load(existingBytes, { ignoreEncryption: true });
                        } else {
                            targetPdf = await PDFDocument.create();
                        }
                        
                        let additionalPages = 0;
                        let mergedCount = 0;
                        for (const file of validFiles) {
                            try {
                                const fileBytes = fs.readFileSync(file.tempFilePath);
                                const srcDoc = await PDFDocument.load(fileBytes, { ignoreEncryption: true });
                                const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                                copiedPages.forEach(p => targetPdf.addPage(p));
                                additionalPages += srcDoc.getPageCount();
                                mergedCount++;
                            } catch (e) {
                                console.error('[WA] Failed to merge file into pending batch PDF:', e);
                                skippedFiles.push(file.originalFileName);
                            }
                        }
                        cleanupTempFiles(validFiles);
                        
                        const finalBuffer = await targetPdf.save();
                        fs.writeFileSync(job.pendingAppendPath, finalBuffer);
                        job.pendingFilesCount = (job.pendingFilesCount || 0) + mergedCount;
                        job.pendingPagesCount = (job.pendingPagesCount || 0) + additionalPages;
                        
                        job.status = 'APPEND_CONFIRMATION';
                        this.saveJobs();
                        this.broadcastJobs();
                        
                        if (skippedFiles.length > 0) {
                            await this.sendMessageWithTyping(batch.senderJid, { text: `⚠️ Could not read these protected/invalid PDF(s): ${skippedFiles.join(', ')}. Please send an unlocked PDF.` });
                        }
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
                        batch.resolveDone?.(job.id);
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
                    
                    let mergedCount = 0;
                    for (const file of validFiles) {
                        try {
                            const fileBytes = fs.readFileSync(file.tempFilePath);
                            const srcDoc = await PDFDocument.load(fileBytes, { ignoreEncryption: true });
                            const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                            copiedPages.forEach(p => targetPdf.addPage(p));
                            mergedCount++;
                        } catch (e) {
                            console.error('[WA] Failed to merge file into active batch PDF:', e);
                            skippedFiles.push(file.originalFileName);
                        }
                    }
                    cleanupTempFiles(validFiles);

                    if (mergedCount === 0) {
                        await this.sendMessageWithTyping(batch.senderJid, { text: `⚠️ Could not read: ${skippedFiles.join(', ')}. If the PDF has a password, please unlock it and send again.` });
                        batch.resolveDone?.(job.id);
                        return;
                    }
                    
                    const finalBuffer = await targetPdf.save();
                    fs.writeFileSync(job.filePath, finalBuffer);
                    job.totalPages = targetPdf.getPageCount();
                    job.filesCount = (job.filesCount || 1) + mergedCount;
                    job.updatedAt = Date.now();

                    if (this.shopConfig && this.shopConfig.shopId) {
                        supabase.from('print_jobs').update({
                            total_pages: job.totalPages,
                            filename: `${job.filesCount}_Files_Merged.pdf`
                        }).eq('id', job.id).then(() => {}).catch(() => {});
                    }

                    if (skippedFiles.length > 0) {
                        await this.sendMessageWithTyping(batch.senderJid, { text: `⚠️ Skipped unreadable/locked file(s): ${skippedFiles.join(', ')}` });
                    }
                    
                    if (job.status === 'WAITING_FILES') {
                        job.status = 'CONFIGURING';
                        this.saveJobs();
                        this.broadcastJobs();
                        this.sendNextPoll(batch.senderJid, job.id); // Resume polls
                    } else if (job.status === 'CONFIGURING') {
                        this.saveJobs();
                        this.broadcastJobs();
                        await this.sendMessageWithTyping(batch.senderJid, { text: "✅ File appended successfully! Please select an option below to continue:" });
                        this.sendNextPoll(batch.senderJid, job.id);
                    } else {
                        this.saveJobs();
                        this.broadcastJobs();
                    }
                    console.log(`[WA] Appended ${mergedCount} files to job ${job.id}`);
                    batch.resolveDone?.(job.id);
                    return;
                }
            }

            // Create new job
            const jobId = require('crypto').randomUUID();
            let finalFileName = validFiles[0].originalFileName.replace(/\.[^.]+$/, '.pdf');
            let filePath = require('path').join(this.tempDir, `${jobId}_${finalFileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
            let totalPages = 1;
            let mergedCount = 0;

            if (validFiles.length === 1) {
                // Move streamed single file directly without re-encoding huge PDFs through pdf-lib
                const singlePath = validFiles[0].tempFilePath;
                try {
                    const bytes = fs.readFileSync(singlePath);
                    const srcDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
                    totalPages = srcDoc.getPageCount();
                    mergedCount = 1;
                } catch (e) {
                    console.error('[WA] Failed to parse single PDF:', e);
                    cleanupTempFiles(validFiles);
                    await this.sendMessageWithTyping(batch.senderJid, { text: `⚠️ Could not read "${validFiles[0].originalFileName}". If it is password-locked or corrupted, please send an unlocked PDF.` });
                    batch.resolveDone?.(null);
                    return;
                }
                fs.renameSync(singlePath, filePath);
            } else {
                finalFileName = `${validFiles.length}_Files_Merged.pdf`;
                filePath = require('path').join(this.tempDir, `${jobId}_${finalFileName}`);
                const mergedPdf = await PDFDocument.create();
                
                for (const file of validFiles) {
                    try {
                        const fileBytes = fs.readFileSync(file.tempFilePath);
                        const srcDoc = await PDFDocument.load(fileBytes, { ignoreEncryption: true });
                        const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                        copiedPages.forEach(p => mergedPdf.addPage(p));
                        mergedCount++;
                    } catch (e) {
                        console.error('[WA] Failed to merge a file into batch PDF:', e);
                        skippedFiles.push(file.originalFileName);
                    }
                }
                cleanupTempFiles(validFiles);

                if (mergedCount === 0) {
                    await this.sendMessageWithTyping(batch.senderJid, { text: `⚠️ Could not read your PDF files (${skippedFiles.join(', ')}). If they are password-protected, please unlock and resend.` });
                    batch.resolveDone?.(null);
                    return;
                }
                if (mergedCount !== validFiles.length) {
                    finalFileName = `${mergedCount}_Files_Merged.pdf`;
                }
                totalPages = mergedPdf.getPageCount();
                const finalBuffer = await mergedPdf.save();
                fs.writeFileSync(filePath, finalBuffer);
            }

            if (skippedFiles.length > 0) {
                await this.sendMessageWithTyping(batch.senderJid, { text: `⚠️ Skipped unreadable/locked file(s): ${skippedFiles.join(', ')}` });
            }
            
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
                filesCount: mergedCount,
                timestamp: Date.now(),
                updatedAt: Date.now()
            };
            
            this.jobs.set(jobId, job);
            this.saveJobs();
            this.broadcastJobs();
            batch.resolveDone?.(jobId);
            
            try {
                job.dpUrl = await this.sock.profilePictureUrl(batch.senderJid, 'image');
                this.broadcastJobs();
            } catch(e) {}

            // SUPABASE INITIAL INSERT
            if (this.shopConfig && this.shopConfig.shopId) {
                try {
                    console.log(`[WA] Inserting job ${jobId} into Supabase for shop ${this.shopConfig.shopId}`);
                    const { data, error } = await supabase.from('print_jobs').upsert({
                        id: jobId,
                        shop_id: this.shopConfig.shopId,
                        filename: job.fileName || 'image.pdf',
                        customer_name: job.sender?.substring(0, 50) || 'Unknown',
                        customer_phone: job.phoneNumber?.replace(/\D/g, '').substring(0, 15) || null,
                        file_url: '__whatsapp__',
                        job_status: 'pending',
                        total_cost: 0,
                        total_pages: totalPages,
                        paper_size: 'A4',
                        color_mode: 'BW',
                        print_type: 'Single',
                        copies: 1
                    }).select('shop_order_number').single();
                    if (error) {
                        console.error(`[WA] Supabase upsert error for job ${jobId}:`, error.message || error);
                    } else if (data && data.shop_order_number) {
                        if (!this.jobOrderNumbers) this.jobOrderNumbers = new Map();
                        this.jobOrderNumbers.set(jobId, String(data.shop_order_number));
                        job.shopOrderNumber = String(data.shop_order_number);
                        this.broadcastJobs();
                        console.log(`[WA] Job ${jobId} inserted into Supabase. Order number: ${data.shop_order_number}`);
                    } else {
                        console.warn(`[WA] Supabase upsert succeeded but shop_order_number is null for job ${jobId}`);
                    }
                } catch(err) {
                    console.error('[WA] Failed to create initial Supabase job:', err);
                }
            } else {
                console.warn(`[WA] shopConfig.shopId is not set — skipping Supabase insert for job ${jobId}. Will retry when shopConfig is received.`);
                // Queue this job for upsert once shopConfig is set
                if (!this._pendingSupabaseUpserts) this._pendingSupabaseUpserts = new Map();
                this._pendingSupabaseUpserts.set(jobId, { jobId, totalPages, job });
            }

            this.sendNextPoll(batch.senderJid, jobId);
            
        } catch (err) {
            console.error('[WA] Failed to finalize batch merge:', err);
            cleanupTempFiles(batch.files || []);
            batch.resolveDone?.(null);
            await this.sendMessageWithTyping(batch.senderJid, { text: '❌ Failed to combine your files. Please try sending them one by one.' });
        } finally {
            if (this.inFlightBatches.get(batch.senderJid) === batch) {
                this.inFlightBatches.delete(batch.senderJid);
            }
        }
    }

        async processVote(job, sender, selectedOption, pollCreationMsg) {
        if (!job.lang) job.lang = 'en_mr';
        job.updatedAt = Date.now();

        if (selectedOption.includes('Switch to Hindi') || selectedOption.includes('हिंदी')) {
            job.lang = 'hi';
            this.saveJobs();
            return this.sendNextPoll(sender, job.id);
        }
        
        if (selectedOption.includes('Switch to English') || selectedOption.includes('हिंदी में बदलें')) {
            job.lang = 'en_mr';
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
                    job.forcePaymentResend = Date.now();
                    this.saveJobs();
                    this.broadcastJobs();
                    // Dashboard will pick up READY status and send the payment link with Supabase Order ID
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
                job.forcePaymentResend = Date.now();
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
            // Delete all active jobs for this sender to prevent ghost jobs from eating new files
            for (const [id, j] of Array.from(this.jobs.entries())) {
                if (this.isSameSender(j.senderJid, sender)) {
                    if (j.status !== 'PAID' && j.status !== 'COMPLETED' && j.status !== 'CANCELLED') {
                        this._deleteJobFiles(j, id, 'start again');
                        this.jobs.delete(id);
                    }
                }
            }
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

        // --- NEW: Handle confirmation poll responses ---
        const standardValue = mapOptionToStandard(selectedOption);

        if (standardValue === 'CONFIRM_PAY') {
            // Customer confirmed — fire payment link immediately
            job.status = 'READY';
            job.forcePaymentResend = Date.now();
            this.saveJobs();
            this.broadcastJobs();
            console.log(`[WA] Customer confirmed order for job ${job.id}, sending payment link directly.`);
            this._sendPaymentLinkDirect(job, sender).catch(err => console.error('[WA] Direct payment error:', err));
            return;
        }

        if (standardValue === 'NEED_EDIT') {
            // Customer wants edits before printing
            job.settings.needsEdit = true;
            job.status = 'READY';
            job.forcePaymentResend = Date.now();
            this.saveJobs();
            this.broadcastJobs();
            console.log(`[WA] Customer requested edits for job ${job.id}, sending payment link directly.`);
            this._sendPaymentLinkDirect(job, sender).catch(err => console.error('[WA] Direct payment error:', err));
            return;
        }

        if (standardValue === 'CUSTOM_SETTINGS') {
            // Customer wants to change settings — start the original full poll flow
            job.settings = {};
            job.pollStep = -1; // -1 triggers the original colorPoll in sendNextPoll
            job.status = 'CONFIGURING';
            this.saveJobs();
            this.broadcastJobs();
            const dCustom = DICT[job.lang || 'en_mr'] || DICT['en_mr'];
            await this.sendMessageWithTyping(sender, { text: job.lang === 'hi' ? "ठीक है! चलिए प्रिंट सेटिंग चुनते हैं।" : "Got it! Let's set your print options. (ठीक आहे! चला प्रिंट सेटिंग्ज निवडू)" });
            return this.sendNextPoll(sender, job.id);
        }

        if (standardValue === 'ADD_MORE_DOCS') {
            // Customer wants to add more documents to this order
            job.status = 'WAITING_FILES';
            // Keep pollStep at 'CONFIRM' so when files arrive, confirm poll is re-sent
            this.saveJobs();
            this.broadcastJobs();
            await this.sendMessageWithTyping(sender, { text: job.lang === 'hi' ? "कृपया अपने अतिरिक्त दस्तावेज़ अभी भेजें। सभी फ़ाइलें मिलने के बाद आपका अपडेटेड पेमेंट लिंक भेजा जाएगा।" : "Please send your additional documents now.\nOnce all files are received, your updated payment link will be ready.\n(कृपया आता आपले अतिरिक्त दस्तऐवज पाठवा)" });
            // Auto-resume in 2 minutes if no files arrive
            setTimeout(() => {
                const checkJob = this.jobs.get(job.id);
                if (checkJob && checkJob.status === 'WAITING_FILES') {
                    checkJob.status = 'CONFIGURING';
                    this.saveJobs();
                    this.sendNextPoll(sender, checkJob.id); // Re-sends CONFIRM poll
                }
            }, 120000);
            return;
        }
        // --- END: Handle confirmation poll responses ---
        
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
            job.forcePaymentResend = Date.now();
            job.pollStep = 5;
            updatedPoll = true;
        }

        if (updatedPoll) {
            this.saveJobs();
            this.broadcastJobs();
            
            if (job.status === 'READY') {
                this._sendPaymentLinkDirect(job, sender).catch(err => console.error('[WA] Direct payment error:', err));
                return;
            }
            this.sendNextPoll(sender, job.id);
        }
    }

    /**
     * Sends payment link directly from the Electron main process using pre-stored
     * pricing (from shopConfig.costs) and order number (from jobOrderNumbers).
     * This eliminates the renderer IPC round-trip and makes payment links near-instant.
     */
    async _sendPaymentLinkDirect(job, sender) {
        const startTime = Date.now();
        console.log(`[WA-PAY] 🕒 Initiating payment link generation for job: ${job.id}`);
        
        const costs = this.shopConfig?.costs || [];
        if (costs.length === 0) {
            console.warn(`[WA-PAY] ⚠️ No cost configs in shopConfig (time: ${Date.now() - startTime}ms), falling back to Dashboard IPC`);
            return;
        }

        const paperSize = (job.settings?.size && job.settings.size !== 4 && job.settings.size !== '4') ? String(job.settings.size) : 'A4';
        const colorMode = (job.settings?.color === 'color' || job.settings?.color === 'Color') ? 'Color' : 'BW';
        const rawSides = job.settings?.sides || '';
        const sides = (rawSides === 'double' || rawSides === 'Double' || rawSides === 'Double Sided' || rawSides.toLowerCase().includes('double')) ? 'Double' : 'Single';
        const totalPages = job.totalPages || 1;
        const copies = parseInt(job.settings?.copies) || 1;
        const totalSheetPages = totalPages * copies;

        console.log(`[WA-PAY] 🔍 Searching pricing for: ${paperSize}-${colorMode}-${sides}`);

        const matchingConfig = costs.find(c =>
            c.paper_size === paperSize &&
            c.color_mode === colorMode &&
            c.print_type === sides
        ) || costs.find(c =>
            c.paper_size === 'A4' &&
            c.color_mode === colorMode &&
            c.print_type === sides
        ) || costs[0];

        if (!matchingConfig) {
            console.warn(`[WA-PAY] ❌ No pricing found for ${paperSize}/${colorMode}/${sides} (time: ${Date.now() - startTime}ms), falling back to Dashboard IPC`);
            return;
        }

        let pricePerPage = matchingConfig.base_price || matchingConfig.price_per_page || 0;
        if (matchingConfig.bulk_tiers && Array.isArray(matchingConfig.bulk_tiers)) {
            const sorted = [...matchingConfig.bulk_tiers].sort((a, b) => ((b.minQuantity ?? b.min_pages ?? 0) - (a.minQuantity ?? a.min_pages ?? 0)));
            for (const tier of sorted) {
                const minQty = tier.minQuantity ?? tier.min_pages ?? 0;
                if (totalSheetPages >= minQty) {
                    pricePerPage = tier.pricePerPage ?? tier.price_per_page ?? pricePerPage;
                    break;
                }
            }
        }
        const finalCost = pricePerPage * totalSheetPages;
        job.totalCost = finalCost;
        job.updatedAt = Date.now();
        this.broadcastJobs();
        console.log(`[WA-PAY] 💰 Cost calculated: Rs ${finalCost.toFixed(2)} (time: ${Date.now() - startTime}ms)`);

        // SUPABASE FINAL UPDATE
        if (this.shopConfig && this.shopConfig.shopId) {
            try {
                await supabase.from('print_jobs').update({
                    total_cost: finalCost,
                    paper_size: paperSize,
                    color_mode: colorMode,
                    print_type: sides,
                    copies: parseInt(job.settings?.copies) || 1,
                    pages_per_sheet: job.settings?.pages_per_sheet || 1,
                    has_edits: job.settings?.needsEdit === true,
                    total_pages: job.totalPages || 1
                }).eq('id', job.id);
            } catch (err) {
                console.error('[WA-PAY] Failed to update final cost in Supabase:', err);
            }
        }

        let orderNum = this.jobOrderNumbers?.get(job.id);
        if (!orderNum) {
            console.log(`[WA-PAY] ⏳ Waiting for order number from Dashboard... (time: ${Date.now() - startTime}ms)`);
            for (let i = 0; i < 6; i++) {
                await new Promise(r => setTimeout(r, 500));
                orderNum = this.jobOrderNumbers?.get(job.id);
                if (orderNum) {
                    console.log(`[WA-PAY] ✅ Order number received: ${orderNum} (time: ${Date.now() - startTime}ms)`);
                    break;
                }
            }
            if (!orderNum) {
                console.log(`[WA-PAY] ⚠️ Wait timed out, using fallback display ID (time: ${Date.now() - startTime}ms)`);
            }
        }

        const displayId = orderNum ? `WA - ${orderNum}` : `WA - ${job.id.slice(0, 8).toUpperCase()}`;
        const needsEdit = job.settings?.needsEdit === true;
        const editNote = needsEdit ? "Note: The shop has been informed that you need edits for your file.\n\n" : "";
        const rUrl = `https://printget.in/api/wa-pay?jobId=${job.id}&t=${Date.now()}`;

        const msg = `${editNote}✅ Order Received!\n\nOrder Summary:\n- Files: ${job.filesCount || 1}\n- Pages: ${totalSheetPages}\n- Total Cost: Rs ${finalCost.toFixed(2)}\n\nSecure Payment Link:\n${rUrl}\n\nJob ID: ${displayId}\n\nAfter payment, you can check the live status of your print on the success page.`;

        console.log(`[WA-PAY] 🚀 Dispatching payment link message for ${displayId} (time: ${Date.now() - startTime}ms)`);
        await this.sendMessageWithTyping(sender, { text: msg }, 800);
        console.log(`[WA-PAY] ✅ Payment link sent successfully! (Total duration: ${Date.now() - startTime}ms)`);
    }

    /**
     * Resolves a @lid JID to its corresponding @s.whatsapp.net JID.
     * WhatsApp rejects (error 463) any message sent TO a @lid address.
     * We can receive FROM @lid but must always send TO @s.whatsapp.net.
     */
    resolveSendJid(jid) {
        if (!jid || !jid.includes('@lid')) return jid; // Already @s.whatsapp.net or other, pass through
        
        const rawId = jid.split('@')[0].split(':')[0];
        // Try all LID map key variants
        const phone = this.lidToPhone.get(jid)
            || this.lidToPhone.get(rawId + '@lid')
            || this.lidToPhone.get(rawId);
        
        if (phone) {
            // CRITICAL: Never resolve to our own phone — that means the LID map is corrupted.
            // Fall through to @lid direct send instead.
            if (this.ownPhone && phone === this.ownPhone) {
                console.warn(`[WA] ⚠️ LID ${jid} resolves to own phone (${phone}) — sending to @lid directly instead`);
                return jid; // Send to @lid directly — WhatsApp server will route it
            }
            const resolved = `${phone}@s.whatsapp.net`;
            console.log(`[WA] Resolved @lid ${jid} -> ${resolved}`);
            return resolved;
        }
        
        // Fallback: if we have the phone cached on the job itself, use that
        for (const job of this.jobs.values()) {
            if (job.senderJid === jid && job.phoneNumber && job.phoneNumber !== 'Resolving...' && job.phoneNumber !== 'Hidden Number') {
                const cleanPhone = job.phoneNumber.replace(/[^0-9]/g, '');
                // Never use own phone
                if (this.ownPhone && cleanPhone === this.ownPhone) continue;
                const resolved = `${cleanPhone}@s.whatsapp.net`;
                console.log(`[WA] Resolved @lid ${jid} -> ${resolved} (from job cache)`);
                return resolved;
            }
        }
        
        // Last resort: send directly to @lid — WhatsApp server knows the real JID
        console.log(`[WA] No phone mapping for ${jid} — sending to @lid directly (server will route)`);
        return jid;
    }

    async sendMessageWithTyping(jid, message, delayMs = 800) {
        if (!this.sock || !jid || String(jid).endsWith('@g.us') || jid === 'status@broadcast') return;
        const safeDelay = Math.max(800, Number(delayMs) || 800);
        delayMs = safeDelay;
        
        try {
            if (this.sock.sendPresenceUpdate) {
                this.sock.sendPresenceUpdate('composing', jid).catch(() => {});
                await new Promise(r => setTimeout(r, delayMs)); // typing indicator delay

                this.sock.sendPresenceUpdate('paused', jid).catch(() => {});
            }
        } catch (e) {
            // Ignore presence errors
        }
        
        try {
            // Crucial: Try sending to the original JID first to reuse the active encryption session and avoid massive "Bad MAC" retry delays
            return await this.sock.sendMessage(jid, message);
        } catch (err) {
            const errCode = err?.output?.statusCode || err?.statusCode || err?.data;
            
            // If error 463 (rejected @lid), fallback to resolved @s.whatsapp.net address
            if (jid.includes('@lid') && (errCode === 463 || errCode === 404 || String(err?.message).includes('463'))) {
                const sendJid = this.resolveSendJid(jid);
                console.log(`[WA] Direct send to ${jid} rejected, falling back to resolved JID: ${sendJid}`);
                if (sendJid !== jid) {
                    try {
                        return await this.sock.sendMessage(sendJid, message);
                    } catch (retryErr) {
                        console.error(`[WA] Fallback to resolved JID also failed for ${jid}:`, retryErr?.message || retryErr);
                        throw retryErr;
                    }
                }
            }
            console.error(`[WA] Error sending message to ${jid}:`, String(err?.message || err));
            throw err;
        }
    }

    async sendNextPoll(sender, jobId) {
        const job = this.jobs.get(jobId);
        if (!job) return;
        
        if (!job.lang) job.lang = 'en_mr';
        const d = DICT[job.lang] || DICT['en_mr'];

        // Helper: send a poll — if poll fails, send text fallback immediately (no extra delay)
        const sendPollSafe = async (pollData, textFallback) => {
            try {
                const sentMsg = await this.sendMessageWithTyping(sender, { poll: pollData });
                if (sentMsg && sentMsg.key) {
                    this.pollMessages.set(sentMsg.key.id, sentMsg);
                }
                return sentMsg;
            } catch (e) {
                console.error(`[WA] Poll send failed (step ${job.pollStep}):`, e?.message || e);
                // Send text-based fallback so the user can still reply
                if (textFallback) {
                    try {
                        await this.sendMessageWithTyping(sender, { text: textFallback });
                    } catch (textErr) {
                        console.error(`[WA] Text fallback also failed:`, textErr?.message || textErr);
                    }
                }
                return null;
            }
        };

        try {
            console.log(`[WA] sendNextPoll called: step=${job.pollStep}, jobId=${jobId}, sender=${sender}`);

            if (job.pollStep === 0) {
                // NEW: Quick default flow — apply defaults silently, ask only for copies
                if (!job.settings.color) job.settings.color = 'B&W';
                if (!job.settings.pages_per_sheet) job.settings.pages_per_sheet = 1;
                if (!job.settings.sides) job.settings.sides = 'Single Sided';
                if (!job.settings.size) {
                    // Auto-pick size: use shop default if only one, else A4
                    let defaultSize = 'A4';
                    if (this.shopConfig && this.shopConfig.printers && this.shopConfig.printers.length > 0) {
                        const supported = new Set();
                        this.shopConfig.printers.forEach(p => (p.supported_paper_sizes || []).forEach(s => supported.add(s)));
                        if (supported.size === 1) defaultSize = Array.from(supported)[0];
                    }
                    job.settings.size = defaultSize;
                }
                this.saveJobs();
                const pageCount = job.totalPages || 1;
                const quickMsg = d.quickCopiesMsg.replace('{pages}', String(pageCount));
                await this.sendMessageWithTyping(sender, { text: quickMsg });
                // pollStep stays at 0 — waiting for the customer to type a number

            } else if (job.pollStep === -1) {
                // CUSTOM SETTINGS entry point — send the original Color poll
                await sendPollSafe(
                    { name: d.colorPoll.q, values: d.colorPoll.opts, selectableCount: 1 },
                    `${d.colorPoll.q}\n\nPlease reply with:\n1. ${d.colorPoll.opts[0]}\n2. ${d.colorPoll.opts[1]}`
                );

            } else if (job.pollStep === 'CONFIRM') {
                // Build the dynamic order summary confirmation poll
                const copies = job.settings?.copies || 1;
                const totalPages = job.totalPages || 1;
                const size = job.settings?.size || 'A4';
                const colorRaw = job.settings?.color;
                const color = (colorRaw === 'Color' || colorRaw === 'color') ? 'Color' : 'B&W';
                const sidesRaw = job.settings?.sides || '';
                const sides = (sidesRaw.toLowerCase().includes('double')) ? 'Double Sided' : 'Single Sided';
                const pps = job.settings?.pages_per_sheet || 1;
                const layoutStr = pps > 1 ? ` · ${pps} Pages/Sheet` : '';
                // Calculate estimated cost from shopConfig
                let costStr = '—';
                try {
                    const costs = this.shopConfig?.costs || [];
                    const colorMode = color === 'Color' ? 'Color' : 'BW';
                    const sidesMode = sides === 'Double Sided' ? 'Double' : 'Single';
                    const matchedCfg = costs.find(c =>
                        c.paper_size === size &&
                        c.color_mode === colorMode &&
                        c.print_type === sidesMode
                    ) || costs.find(c =>
                        c.paper_size === 'A4' &&
                        c.color_mode === colorMode &&
                        c.print_type === sidesMode
                    ) || costs[0];
                    if (matchedCfg) {
                        let ppp = matchedCfg.base_price || matchedCfg.price_per_page || 0;
                        const totalSheets = totalPages * copies;
                        if (matchedCfg.bulk_tiers && Array.isArray(matchedCfg.bulk_tiers)) {
                            const sorted = [...matchedCfg.bulk_tiers].sort((a, b) => ((b.minQuantity ?? b.min_pages ?? 0) - (a.minQuantity ?? a.min_pages ?? 0)));
                            for (const tier of sorted) {
                                const minQty = tier.minQuantity ?? tier.min_pages ?? 0;
                                if (totalSheets >= minQty) { ppp = tier.pricePerPage ?? tier.price_per_page ?? ppp; break; }
                            }
                        }
                        costStr = (ppp * totalSheets).toFixed(2);
                    }
                } catch(e) {}
                const pollQ = d.confirmPoll.q
                    .replace('{files}', String(job.filesCount || 1))
                    .replace('{pages}', String(totalPages))
                    .replace('{copies}', String(copies))
                    .replace('{size}', size)
                    .replace('{color}', color)
                    .replace('{sides}', sides)
                    .replace('{layout}', layoutStr)
                    .replace('{cost}', costStr);
                await sendPollSafe(
                    { name: pollQ, values: d.confirmPoll.opts, selectableCount: 1 },
                    `${pollQ}\n\n1. ${d.confirmPoll.opts[0]}\n2. ${d.confirmPoll.opts[1]}\n3. ${d.confirmPoll.opts[2]}\n4. ${d.confirmPoll.opts[3]}`
                );

            } else if (job.pollStep === 1) {
                // CUSTOM flow: Layout poll
                await sendPollSafe(
                    { name: d.layoutPoll.q, values: d.layoutPoll.opts, selectableCount: 1 },
                    `${d.layoutPoll.q}\n\nPlease reply with:\n1. ${d.layoutPoll.opts[0]}\n2. ${d.layoutPoll.opts[1]}\n3. ${d.layoutPoll.opts[2]}`
                );
            } else if (job.pollStep === 1.5) {
                // CUSTOM flow: Micro pages poll
                await sendPollSafe(
                    { name: d.microPoll.q, values: d.microPoll.opts, selectableCount: 1 },
                    `${d.microPoll.q}\n\nPlease reply with:\n1. ${d.microPoll.opts[0]}\n2. ${d.microPoll.opts[1]}\n3. ${d.microPoll.opts[2]}`
                );
            } else if (job.pollStep === 2) {
                // CUSTOM flow: Sides poll
                await sendPollSafe(
                    { name: d.sidesPoll.q, values: d.sidesPoll.opts, selectableCount: 1 },
                    `${d.sidesPoll.q}\n\nPlease reply with:\n1. ${d.sidesPoll.opts[0]}\n2. ${d.sidesPoll.opts[1]}`
                );
            } else if (job.pollStep === 3) {
                // CUSTOM flow: Paper size poll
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
                const sizeFallback = `${d.sizePoll.q}\n\nPlease reply with one of: ${sizes.join(', ')}`;
                await sendPollSafe(
                    { name: d.sizePoll.q, values: sizes, selectableCount: 1 },
                    sizeFallback
                );
            } else if (job.pollStep === 4) {
                // CUSTOM flow: Copies text message (same as quick flow but shown after all polls)
                await this.sendMessageWithTyping(sender, { text: d.copiesMsg });
            } else if (job.pollStep === 5) {
                // Legacy step 5 (edit poll) — kept for backward compatibility with in-flight jobs
                const editQ = d.editPoll.q
                    .replace('{files}', String(job.filesCount || 1))
                    .replace('{pages}', String(job.totalPages || 1));
                await sendPollSafe(
                    { name: editQ, values: d.editPoll.opts, selectableCount: 1 },
                    `${editQ}\n\nPlease reply with:\n1. ${d.editPoll.opts[0]}\n2. ${d.editPoll.opts[1]}\n3. ${d.editPoll.opts[2]}`
                );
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

    // Note: getJobs() is defined below at line ~1378 with the filter logic.
    // Removed duplicate definition here.

    clearJobs() {
        for (const [id, job] of Array.from(this.jobs.entries())) {
            this._deleteJobFiles(job, id, 'clearJobs');
        }
        this.jobs.clear();
        this.broadcastJobs();
        this.sweepOrphanFiles();
    }

    async sendTextMessage(phoneNumber, text) {
        if (this.status !== 'CONNECTED' || !this.sock) {
            console.error('[WA] Cannot send message: Not connected');
            return { success: false, error: 'WhatsApp not connected' };
        }
        
        try {
            const rawTarget = String(phoneNumber || '').trim();
            if (!rawTarget || rawTarget.endsWith('@g.us') || rawTarget === 'status@broadcast') {
                return { success: false, error: 'Refusing to send to group chat or broadcast' };
            }
            const jid = rawTarget.includes('@')
                ? rawTarget
                : `${rawTarget.replace(/[^0-9]/g, '')}@s.whatsapp.net`;

            await this.sendMessageWithTyping(jid, { text }, 800);
            console.log(`[WA] Successfully sent manual message to ${jid}`);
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

    getJobs() {
        return Array.from(this.jobs.values()).filter(j => j.status !== 'CANCELLED');
    }

    broadcastJobs() {
        this.saveJobs();
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-jobs-update', this.getJobs());
        }
    }
}

module.exports = WhatsAppBot;
