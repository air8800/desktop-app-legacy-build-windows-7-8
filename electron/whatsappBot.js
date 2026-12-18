const { default: makeWASocket, useMultiFileAuthState, DisconnectReason, downloadMediaMessage, fetchLatestBaileysVersion, getAggregateVotesInPollMessage, generateMessageIDV2, prepareWAMessageMedia, Browsers, DEFAULT_CONNECTION_CONFIG } = require('@whiskeysockets/baileys');
const pino = require('pino');
const { countPdfPagesFast } = require('./pdfPageCounter');
// In packaged Windows Electron apps, stdout/stderr FDs can be closed (EBADF), and
// passing 'nul' to pino.destination creates an undeletable NTFS 'nul' file in cwd.
// An in-memory noop writable stream completely avoids both issues.
const createSilentPinoLogger = () => pino({ level: 'silent' }, { write() {} });
const path = require('path');
const fs = require('fs');
const os = require('os');
const https = require('https');
const qrcode = require('qrcode');
const {
    QR_REFRESH_BACKOFF_MS,
    qrCodeLifetimeMs,
    pairingWindowDeadline,
    shouldRefreshQrSession
} = require('./qrPairingWindow');

const { createClient } = require('@supabase/supabase-js');
const supabaseUrl = 'https://nnqqdlrarfdjmyjsxxrw.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXFkbHJhcmZkam15anN4eHJ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDcwMDI2MDQsImV4cCI6MjA2MjU3ODYwNH0.5E4Mbxtl4VlsKk71o6usEfwGjpHAaE9QAegL9LYYsWw';
const supabase = createClient(supabaseUrl, supabaseKey);

const ABORTED_IDLE_MS = 45 * 60 * 1000;          // Expire abandoned half-configured chats after 45m of inactivity
const UNPAID_ORDER_EXPIRY_MS = 2 * 60 * 60 * 1000; // Expire unpaid payment-link orders after 2 hours
const FOLLOWUP_WINDOW_MS = 2 * 60 * 60 * 1000;   // 2-hour unified Paid/Unpaid follow-up window
const LARGE_PDF_MERGE_LIMIT_BYTES = 25 * 1024 * 1024; // Keep multi-PDFs >25 MB separate on disk to save RAM
const UNPRINTED_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000; // Fallback cleanup for legacy unprinted jobs after 30 days
const PRINTED_GRACE_MS = 30 * 60 * 1000;         // Keep recently printed PDFs for at least 30m (spooler + quick reprints)
const PRINTED_MAX_AGE_MS = 24 * 60 * 60 * 1000;  // Delete printed PDFs older than 24h
const MAX_PRINTED_JOBS_KEEP = 20;                // Keep at most 20 recent printed jobs
const MAX_PRINTED_STORAGE_BYTES = 500 * 1024 * 1024; // 500 MB cap for completed WhatsApp PDFs
const ORPHAN_STAGING_AGE_MS = 15 * 60 * 1000;    // Clean stale staging/pending chunks after 15m
const ORPHAN_FILE_AGE_MS = 30 * 60 * 1000;       // Clean unreferenced leftover files in whatsapp-files after 30m
const MAX_ERROR_LOG_BYTES = 256 * 1024;          // Trim whatsapp-error.log if > 256 KB
const INITIAL_BATCH_WAIT_MS = 4500;              // Snappy base debounce for first small file
const LARGE_FILE_BATCH_WAIT_MS = 7000;           // Extra wait when a large (>10 MB) file starts arriving
const MAX_ADAPTIVE_BATCH_WAIT_MS = 14000;        // Max dynamic debounce per incoming file gap
const MAX_BATCH_EXTENSION_MS = 28000;            // Max total delay from first file before prompting
const PARENT_BATCH_WAIT_CAP_MS = 20 * 1000;      // Safety cap so a stalled parent batch never freezes the queue
const BUNDLED_WA_VERSION = [2, 3000, 1056670190]; // Verified live 2026-12-01 WA Web revision
const KNOWN_DEAD_WA_REVS = new Set([1017531287, 1043857760]);
const WA_VERSION_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
const QR_CONNECT_TIMEOUT_MS = 35000;

const DICT = {
  'en_mr': {
    quickCopiesMsg: "*Default Settings*\n• Paper: {defaultSize}   |   Color: B&W\n• Sides: Single   |   Layout: Normal\n\nReceived: {receivedSummary}\n\n*How to continue*\nReply with your *number of copies* (e.g. *1*, *2*, *5*).\n\nStill sending more files? Type *wait* first.\nYou can customize Color, Sides & Size in the next step.\n\n────────────\n\n*पुढे कसे करावे*\n\nअजून फाईल्स पाठवायच्या असल्यास आधी *wait* लिहा.\n\nसर्व फाईल्स पाठवून झाल्यावर फक्त *कॉपीजचा नंबर* लिहून पाठवा (उदा. *1*, *2*).",
    confirmPoll: {
      q: "*CHECK TOTAL FILES FIRST*\n\nReceived: *{files} {fileWord}  ·  {pages} {pageWord}*\n\nPlease make sure this matches all files you sent.\n\n*Print Settings*\n• Copies: {copies}  |  {size}\n• Style: {color}  |  {sides}{layout}\n• Total Cost: *Rs {cost}*\n\n────────────\n\nपुढे जाण्यापूर्वी या मेसेजमधील *फाईल आणि पेजेसची संख्या बरोबर आहे का नाही* ते तपासा, आणि मगच खालील पर्याय निवडा:",
      opts: [
        "✓ Send to Print",
        "✓ Send to Print & Request Edits",
        "Change Print Settings",
        "Add More Documents"
      ]
    },
    colorPoll: { q: "Note: Send only files needing the same print settings.\nStill uploading? Type 'wait' first, or pick a color below:\n\nकृपया प्रिंटचा रंग निवडा:", opts: ["Color", "B&W", "Add more files", "Switch to Hindi", "Start again"] },
    layoutPoll: { q: "Select the print layout:\n\nकोणता लेआउट हवा आहे?", opts: ["Normal", "Booklet (2 pages/sheet)", "Micro (4/6/9 pages/sheet)"] },
    microPoll: { q: "How many pages per sheet?\n\nएका शीटवर किती पेजेस?", opts: ["4 Pages per sheet", "6 Pages per sheet", "9 Pages per sheet"] },
    sidesPoll: { q: "Single sided or double sided?\n\nएका साईडने की दोन्ही साईडने?", opts: ["Single Sided", "Double Sided"] },
    sizePoll: { q: "Select the paper size:\n\nकागदाचा साईझ निवडा:" },
    allSizesPoll: { q: "All available paper sizes:\n\nउपलब्ध सर्व कागदाचे साईझ:" },
    showMoreSizeOpt: "Show More",
    copiesMsg: "How many copies do you want?\nPlease reply with a number (e.g. *1*, *2*).\n\nकिती कॉपीज हव्या आहेत?",
    editPoll: { q: "Files received: {files}  ·  Total pages: {pages}\n\nIf any files are missing, tap Option 3 to add them.\nDo you need any edits before printing?\n\nफाईलमध्ये एडिटिंग करायचे आहे का?", opts: ["Yes, I need edits", "No, print as is", "Add more files"] },
    queuedMsg: "✓ *Order Received*\n\nVerify and pay securely:\n{link}\n\nRegular customers — your print will start automatically.",
    invalidNumber: "Please reply with a valid number of copies (for example: *1*, *2*, or *5*).\n\nकृपया फक्त कॉपीजचा नंबर लिहा.",
    magicLink: "Complete your print options using this secure link:\n{link}\n\nThis link expires in 15 minutes.",
    appendPoll: {
      q: "*IMPORTANT: NOT BILLED IN PREVIOUS PAYMENT*\nReceived *{newFiles} new {fileWord}  ·  {newPages} {pageWord}*.\n\nChoose what to do next:\n\nही नवीन फाईल आधीच्या पेमेंटमध्ये नाही. पुढे काय करायचे ते निवडा:",
      opts: [
        "✓ Merge with previous order",
        "Start a new order",
        "Wait — more files coming"
      ]
    }
  },
  'hi': {
    quickCopiesMsg: "*डिफ़ॉल्ट प्रिंट सेटिंग*\n• पेपर: {defaultSize}   |   रंग: ब्लैक एंड वाइट\n• प्रिंट: सिंगल साइड   |   लेआउट: नॉर्मल\n\nमिली फ़ाइलें: {receivedSummary}\n\n*आगे क्या करें*\nजितनी कॉपी चाहिए, बस वह *नंबर* लिखकर भेजें (जैसे *1*, *2*, *5*)।\n\nऔर फ़ाइलें भेजनी हैं? पहले *wait* लिखें।\nअगले स्टेप में आप कलर, डबल-साइड और साइज बदल सकते हैं।\n\n────────────\n\nकॉपी की संख्या टाइप करें (उदा. *1*, *2*):",
    confirmPoll: {
      q: "*पहले अपनी कुल फ़ाइलें जांच लें*\n\nमिली फ़ाइलें: *{files} फ़ाइल  ·  {pages} पेज*\n\nकन्फर्म करने से पहले जांच लें कि इस मेसेज में फ़ाइल और पेज की संख्या सही है या नहीं।\n\n*प्रिंट सेटिंग*\n• कॉपी: {copies}  |  {size}\n• प्रकार: {color}  |  {sides}{layout}\n• कुल राशि: *Rs {cost}*\n\n────────────\n\nनीचे एक विकल्प चुनें:",
      opts: [
        "✓ प्रिंट के लिए भेजें",
        "✓ प्रिंट के लिए भेजें व बदलाव करें (Crop/Size)",
        "प्रिंट सेटिंग बदलें",
        "और फाइलें जोड़ें"
      ]
    },
    colorPoll: { q: "एक जैसी सेटिंग वाली फ़ाइलें ही भेजें। और अपलोड करना हो तो पहले 'wait' लिखें, या नीचे से चुनें:\n\nकलर चाहिए या ब्लैक एंड वाइट?", opts: ["कलर", "ब्लैक एंड वाइट", "और फ़ाइलें जोड़ें", "Switch to English", "फिर से शुरू करें"] },
    layoutPoll: { q: "प्रिंट लेआउट चुनें:", opts: ["नॉर्मल", "बुकलेट (2 पेज/शीट)", "माइक्रो (4/6/9 पेज/शीट)"] },
    microPoll: { q: "एक शीट पर कितने पेज चाहिए?", opts: ["4 पेज", "6 पेज", "9 पेज"] },
    sidesPoll: { q: "सिंगल साइड या डबल साइड?", opts: ["सिंगल साइड", "डबल साइड"] },
    sizePoll: { q: "पेपर साइज चुनें:" },
    allSizesPoll: { q: "उपलब्ध सभी पेपर साइज चुनें:" },
    showMoreSizeOpt: "और साइज देखें",
    copiesMsg: "आपको कितनी कॉपी चाहिए?\nकृपया नंबर टाइप करें (उदा. *1*, *2*)।",
    editPoll: { q: "फ़ाइलें मिलीं: {files}  ·  कुल पेज: {pages}\n\nप्रिंट से पहले कोई बदलाव चाहिए?", opts: ["हाँ, बदलाव चाहिए", "नहीं, ऐसे ही प्रिंट करें", "और फ़ाइलें जोड़ें"] },
    queuedMsg: "✓ *ऑर्डर प्राप्त हुआ*\n\nयहाँ सुरक्षित पेमेंट करें:\n{link}\n\nरेगुलर ग्राहक — आपका प्रिंट अपने आप शुरू होगा।",
    invalidNumber: "कृपया कॉपी की सही संख्या लिखें (उदा. *1*, *2*, *5*)।",
    magicLink: "ऑर्डर पूरा करने के लिए इस लिंक पर क्लिक करें:\n{link}\n\nयह लिंक 15 मिनट में एक्सपायर होगा।",
    appendPoll: {
      q: "*जरूरी सूचना: पिछले पेमेंट में शामिल नहीं*\n*{newFiles} नई फ़ाइल  ·  {newPages} पेज* प्राप्त हुई हैं।\n\nआगे क्या करना चाहते हैं?",
      opts: [
        "✓ पिछले ऑर्डर में जोड़ें",
        "नया ऑर्डर शुरू करें",
        "रुकें — और फ़ाइलें आ रही हैं"
      ]
    }
  }
};

function mapOptionToStandard(opt) {
    if (!opt) return opt;
    if (opt.includes('Show More') || opt.includes('और साइज देखें') || opt.includes('आणखी साईझ')) return 'SHOW_MORE_SIZES';
    if (opt.includes('Merge with previous order') || opt.includes('पिछले ऑर्डर में जोड़ें')) return 'FOLLOWUP_MERGE';
    if (opt.includes('Start a new order') || opt.includes('नया ऑर्डर शुरू करें')) return 'FOLLOWUP_NEW';
    if (opt.includes('more files coming') || opt.includes('और फ़ाइलें आ रही हैं')) return 'FOLLOWUP_WAIT';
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
    if (opt.includes('4 Pages') || opt.includes('4 पेजेस') || opt.includes('4 पेज') || opt === '4') return 4;
    if (opt.includes('6 Pages') || opt.includes('6 पेजेस') || opt.includes('6 पेज') || opt === '6') return 6;
    if (opt.includes('9 Pages') || opt.includes('9 पेजेस') || opt.includes('9 पेज') || opt === '9') return 9;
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
        this.legacyAuthDir = path.join(this.userDataPath, 'whatsapp-auth');
        this.legacyJobsFilePath = path.join(this.userDataPath, 'wa-jobs.json');
        this.legacyMigratedMarkerPath = path.join(this.userDataPath, '.wa-legacy-migrated');
        this.signedOutAuthDir = path.join(this.userDataPath, 'wa-sessions', '_signed_out', 'whatsapp-auth');
        this.authDir = this.legacyAuthDir;
        this.tempDir = path.join(this.userDataPath, 'whatsapp-files');
        this.stagingDir = path.join(this.tempDir, '_staging');
        this.errorLogPath = path.join(this.tempDir, 'whatsapp-error.log');
        this.sock = null;
        this.status = 'DISCONNECTED';
        this.qrCode = null;
        this.user = null;
        this.isPaused = false;
        this.lastError = null;
        this.statusDetail = null;
        this._reconnectTimer = null;
        this._qrTimeoutTimer = null;
        this._healthCheckTimer = null;
        this._bufferFlushTimer = null;
        this._healthFailCount = 0;
        this._hasReceivedMsgInCurrentConn = false;
        this._markedCurrentRevGood = 0;
        this._connectionGen = 0;
        this._qrRetryCount = 0;
        this._qrPairingUntil = 0;
        this._qrExpiresAt = null;
        this._qrIndexInBatch = 0;
        this._qrRefreshCount = 0;
        this._connectStartedAt = 0;
        this._rejectedWaRevs = new Set();
        this._lastTriedVersion = null;
        this._isSignedOut = false;
        this._policyCheckingPromise = null;
        this.waVersionPath = path.join(this.userDataPath, 'wa-version.json');
        this.processedIdsPath = path.join(this.userDataPath, 'processed-msg-ids.json');
        this._saveProcessedIdsTimer = null;
        this.connectionLogPath = path.join(this.userDataPath, 'wa-connection.log');
        this.lidToPhone = new Map();
        this.processedMessages = new Set();
        this.botSentMessageIds = new Set();
        this.ownPhone = null;
        this.ownLid = null;

        if (!fs.existsSync(this.tempDir)) {
            fs.mkdirSync(this.tempDir, { recursive: true });
        }
        if (!fs.existsSync(this.stagingDir)) {
            fs.mkdirSync(this.stagingDir, { recursive: true });
        }
        
        // Load persistent bot state (paused toggle)
        this.botStatePath = path.join(this.userDataPath, 'wa-bot-state.json');
        this.loadBotState();
        this.loadProcessedMessageIds();

        // Load persistent LID mapping cache
        this.lidMapPath = path.join(this.userDataPath, 'lid-mapping.json');
        this.loadLidMap();

        // One Email <-> One WhatsApp Phone binding registry
        this.phoneBindingsPath = path.join(this.userDataPath, 'wa-phone-bindings.json');
        this.phoneBindings = { byPhone: {}, byAccount: {} };
        this.loadPhoneBindings();

        // Persistent WhatsApp Connect history keyed by Login ID (ownerId / shopId)
        this.connectHistoryPath = path.join(this.userDataPath, 'wa-connect-history.json');
        this.connectHistoryStore = { byLogin: {} };
        this.loadConnectHistory();

        // Persistent WhatsApp shared-files history keyed by Login ID (survives expiry & file cleanup)
        this.sharedFilesHistoryPath = path.join(this.userDataPath, 'wa-shared-files-history.json');
        this.sharedFilesHistoryStore = { byLogin: {} };
        this.loadSharedFilesHistory();
        
        // Load shopConfig FIRST so active email/account paths resolve cleanly before loading jobs
        this.shopConfigPath = path.join(this.userDataPath, 'wa-shop-config.json');
        this.shopConfig = { shopId: '', ownerId: '', userEmail: '', printers: [], costs: [] };
        this.loadShopConfig();

        this.jobs = new Map();
        const initialAccountKey = this._getConnectHistoryKey();
        if (initialAccountKey !== 'local') {
            this._migrateLegacySessionToAccount(initialAccountKey);
            this.authDir = this._getAuthDirForAccount(initialAccountKey);
            this.jobsFilePath = this._getJobsFilePathForAccount(initialAccountKey);
        } else if (this._isExplicitlySignedOutOnDisk()) {
            this._isSignedOut = true;
            this.authDir = this.signedOutAuthDir;
            this.jobsFilePath = null;
        } else {
            this.authDir = this.legacyAuthDir;
            this.jobsFilePath = this.legacyJobsFilePath;
        }
        this.loadJobs();
        this._syncCurrentJobsToSharedFilesHistory();
        
        this.pollMessages = new Map();
        this.pendingBatches = new Map();
        this.inFlightBatches = new Map();
        this._presenceStates = new Map();
        this._waitingFilesTimers = new Map();
        this._mergeNotifyTimers = new Map();
        this._unpaidExpiryTimers = new Map();
        this._senderGapStats = new Map();
        this._lastOrphanSweepAt = 0;
        this._lastPaidSyncAt = 0;
        this._lastProgressEmitAt = new Map();
        this._supabaseWriteQueue = new Map();
        this._cachedBannerMedia = null;
        this._cachedBannerMediaAt = 0;
        this._cachedBannerBuffers = null;

        this._rescheduleAllUnpaidExpiries();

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
        this._startStayAwakeLoop();
    }

    _startStayAwakeLoop() {
        if (this._stayAwakeTimer) return;
        this._stayAwakeTimer = setInterval(() => {
            this._nudgeWhatsApp('stay-awake');
        }, 20000);
        this._logConnection('Stay-awake loop started');
    }

    _nudgeWhatsApp(reason) {
        if (this._isSignedOut || !this.hasRegisteredSession()) return;
        const wsOpen = Boolean(this.sock?.ws && (this.sock.ws.isOpen || this.sock.ws.readyState === 1));
        const connectingFor = this.status === 'CONNECTING' ? Date.now() - (this._connectStartedAt || Date.now()) : 0;
        if (this.status === 'CONNECTED' && wsOpen) {
            if (!this._lastStayAwakeLog || Date.now() - this._lastStayAwakeLog > 10 * 60 * 1000) {
                this._lastStayAwakeLog = Date.now();
                this._logConnection(`Stay-awake check: socket open (${reason})`);
            }
            return;
        }
        if (this.status === 'CONNECTING' && connectingFor < 45000) return;
        this._logConnection(`Stay-awake reconnect (${reason}) status=${this.status} wsOpen=${wsOpen}`);
        this.connect(true, {
            preserveAuth: true,
            statusDetail: 'Restoring WhatsApp connection...'
        }).catch((err) => {
            console.warn('[WA] Stay-awake reconnect failed:', err?.message || err);
        });
    }

    _normalizeBareId(jid) {
        if (!jid) return null;
        return String(jid).split('@')[0].split(':')[0] || null;
    }

    _getOwnPhone() {
        return this.ownPhone || this._normalizeBareId(this.sock?.user?.id || this.sock?.authState?.creds?.me?.id);
    }

    _getOwnLid() {
        return this.ownLid || this._normalizeBareId(this.sock?.user?.lid || this.sock?.authState?.creds?.me?.lid);
    }

    _isSelfChatJid(jid) {
        if (!jid) return false;
        const jidStr = String(jid);
        const bare = this._normalizeBareId(jidStr);
        if (!bare) return false;
        const ownPhone = this._getOwnPhone();
        const ownLid = this._getOwnLid();
        if (ownPhone && jidStr.endsWith('@s.whatsapp.net') && bare === ownPhone) {
            return true;
        }
        if (ownLid && jidStr.endsWith('@lid') && bare === ownLid) {
            return true;
        }
        return false;
    }

    _trackBotMessageId(id) {
        if (!id) return;
        this.botSentMessageIds.add(id);
        if (this.botSentMessageIds.size > 500) {
            const oldest = this.botSentMessageIds.values().next().value;
            this.botSentMessageIds.delete(oldest);
        }
    }

    isSameSender(senderA, senderB) {
        if (senderA === senderB) return true;
        if (this._isSelfChatJid(senderA) && this._isSelfChatJid(senderB)) return true;
        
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

    _toSafeInt(val) {
        if (val == null) return 0;
        if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
        if (typeof val?.toNumber === 'function') return Number(val.toNumber()) || 0;
        if (typeof val === 'object' && typeof val.low === 'number') {
            return (val.low >>> 0) + ((val.high >>> 0) * 4294967296);
        }
        return Number(val) || 0;
    }

    _formatBytesMB(bytes) {
        const mb = (Number(bytes) || 0) / (1024 * 1024);
        return mb >= 10 ? `${mb.toFixed(0)} MB` : `${mb.toFixed(1)} MB`;
    }

    /**
     * Counts PDF pages using bounded PDF Catalog -> root /Pages /Count lookup
     * so large incremental/annotated PDFs (>25 MB) never double-count pages.
     */
    async _countPdfPagesFast(filePath, reportedPagesHint = 0) {
        return await countPdfPagesFast(filePath, {
            reportedPagesHint,
            largeThresholdBytes: 25 * 1024 * 1024
        });
    }

    /**
     * Computes combined known page counts across finalized pages and actively downloading batches
     * so multi-file orders with WhatsApp metadata can be priced immediately.
     */
    _getLiveJobPagesState(job) {
        if (!job) {
            return { totalPages: 0, finalizedPages: 0, downloadingKnownPages: 0, hasUnknownPages: true, knownPagesReady: false };
        }
        const finalizedPages = Number(job._finalizedPages || (job.filePath ? job.totalPages : 0) || 0);
        let downloadingKnownPages = 0;
        let hasUnknownPages = false;
        let activeBatchFileCount = 0;
        const seenBatches = new Set();

        for (const b of [...this.pendingBatches.values(), ...this.inFlightBatches.values()]) {
            if (!b || b._cancelled || seenBatches.has(b)) continue;
            seenBatches.add(b);
            if (b.earlyJobId !== job.id && b.targetJobId !== job.id) continue;
            // Post-payment/follow-up pending append batches must not mutate original order page totals
            if (!b._isInitialOrderBatch && (job.status === 'READY' || this._isLocallyPaid(job) || job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING')) {
                continue;
            }
            for (const f of b.files || []) {
                if (f.status === 'downloading' || (f.status === 'ready' && !job.filePath)) {
                    activeBatchFileCount++;
                    const rp = Number(f.reportedPages || 0);
                    if (rp > 0) {
                        downloadingKnownPages += rp;
                    } else if (f.isImage || /\.(jpe?g|png|webp|gif)$/i.test(f.originalFileName || '')) {
                        downloadingKnownPages += 1;
                    } else {
                        hasUnknownPages = true;
                    }
                }
            }
        }

        const fallbackExisting = activeBatchFileCount === 0 ? (Number(job.totalPages) || 0) : 0;
        const totalPages = Math.max(fallbackExisting, finalizedPages + downloadingKnownPages);
        const knownPagesReady = totalPages > 0 && !hasUnknownPages;
        return {
            totalPages,
            finalizedPages,
            downloadingKnownPages,
            hasUnknownPages,
            knownPagesReady
        };
    }

    /** Keeps live job page count and file count synchronized while multi-file downloads stream. */
    _refreshLiveJobMetrics(job) {
        if (!job) return;
        const state = this._getLiveJobPagesState(job);
        if (state.totalPages > 0) {
            job.totalPages = state.totalPages;
        }
        job._hasUnknownDownloadingPages = state.hasUnknownPages;
        job.filesCount = this._recalcJobFilesCount(job);
    }

    /** Serializes Supabase operations per job ID so initial ₹0 upserts cannot overwrite priced updates. */
    _enqueueSupabaseJobOp(jobId, taskFn) {
        if (!jobId) return Promise.resolve();
        const prev = this._supabaseWriteQueue.get(jobId) || Promise.resolve();
        const next = prev.then(() => taskFn(), () => taskFn());
        this._supabaseWriteQueue.set(jobId, next.catch(() => {}));
        return next;
    }

    _updateBatchDownloadProgress(batch, forceEmit = false) {
        const jobId = batch?.earlyJobId || batch?.targetJobId;
        if (!jobId) return;
        const job = this.jobs.get(jobId);
        if (!job) return;

        let totalExpected = 0;
        let totalDownloaded = 0;
        let anyDownloading = false;
        for (const f of batch.files || []) {
            totalExpected += f.expectedBytes || 0;
            totalDownloaded += f.downloadedBytes || 0;
            if (f.status === 'downloading') anyDownloading = true;
        }

        const stillDownloading = anyDownloading || this._hasOtherDownloadingBatchForJob(jobId, batch);
        const pct = totalExpected > 0
            ? Math.min(stillDownloading ? 99 : 100, Math.round((totalDownloaded / totalExpected) * 100))
            : (stillDownloading ? Math.min(95, Math.max(5, Math.round(totalDownloaded / (1024 * 1024)))) : 100);

        job.downloadBytes = totalDownloaded;
        job.totalBytes = Math.max(totalExpected, totalDownloaded);
        job.downloadProgress = pct;
        job.isDownloading = stillDownloading;
        this._refreshLiveJobMetrics(job);
        job.updatedAt = Date.now();

        const now = Date.now();
        const lastEmit = this._lastProgressEmitAt.get(jobId) || 0;
        if (forceEmit || now - lastEmit >= 450) {
            this._lastProgressEmitAt.set(jobId, now);
            if (this.sendEventToRenderer) {
                this.sendEventToRenderer('whatsapp-jobs-update', this.getJobs());
            }
        }
    }

    _abortBatchesForSenderOrJob(sender, jobId = null) {
        const abortBatch = (batch) => {
            if (!batch) return;
            batch._cancelled = true;
            if (batch.timer) {
                clearTimeout(batch.timer);
                batch.timer = null;
            }
            for (const f of batch.files || []) {
                try { f.abortController?.abort(); } catch {}
                if (f.tempFilePath && fs.existsSync(f.tempFilePath)) {
                    this._safeUnlink(f.tempFilePath, 'aborted download');
                }
            }
            batch.resolveDone?.(null);
        };

        for (const [s, b] of Array.from(this.pendingBatches.entries())) {
            const matches = (jobId && (b.earlyJobId === jobId || b.targetJobId === jobId)) || (sender && this.isSameSender(s, sender));
            if (matches) {
                this.pendingBatches.delete(s);
                abortBatch(b);
            }
        }
        for (const [s, b] of Array.from(this.inFlightBatches.entries())) {
            const matches = (jobId && (b.earlyJobId === jobId || b.targetJobId === jobId)) || (sender && this.isSameSender(s, sender));
            if (matches) {
                this.inFlightBatches.delete(s);
                abortBatch(b);
            }
        }
        if (jobId) {
            this._clearWaitingFilesTimer(jobId);
            this._clearMergeNotifyTimer(jobId);
            this._clearUnpaidExpiryTimer(jobId);
        }
    }

    _clearMergeNotifyTimer(jobId) {
        if (!jobId) return;
        const t = this._mergeNotifyTimers.get(jobId);
        if (t) {
            clearTimeout(t);
            this._mergeNotifyTimers.delete(jobId);
        }
    }

    _recalcJobFilesCount(job) {
        if (!job) return 1;
        const merged = job._mergedFilesCount || 0;
        let downloading = 0;
        for (const b of this.inFlightBatches.values()) {
            if (!b || b._cancelled) continue;
            if (b.earlyJobId === job.id || b.targetJobId === job.id) {
                for (const f of b.files || []) {
                    if (f.status === 'downloading') downloading++;
                }
            }
        }
        return Math.max(1, merged + downloading);
    }

    _formatMergeSummaryText(job, isConfirmRefresh = false) {
        const isAppendHold = job.status === 'APPEND_WAITING';
        const totalFiles = isAppendHold
            ? (job.pendingFilesCount || 1)
            : (job._mergedFilesCount || job.filesCount || 1);
        const totalPages = isAppendHold
            ? (job.pendingPagesCount || 0)
            : (job.totalPages || 0);
        const pagesPart = totalPages > 0 ? ` (${totalPages} ${totalPages === 1 ? 'page' : 'pages'})` : '';
        const pagesPartHi = totalPages > 0 ? ` (कुल ${totalPages} पेज)` : '';
        const pagesPartMr = totalPages > 0 ? ` (${totalPages} पेजेस)` : '';
        const filesLabel = `${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}`;

        if (job.lang === 'hi') {
            if (isAppendHold) {
                return `✓ *नई फ़ाइलें होल्ड पर हैं*\n\nअब तक कुल *${totalFiles} नई फ़ाइलें*${pagesPartHi} तैयार हैं।\n\nबाकी फ़ाइलें भेजते रहें, और सभी अपलोड होने पर *done* लिखें।`;
            }
            if (isConfirmRefresh) {
                return `✓ *फ़ाइलें जुड़ गईं*\n\nअब तक कुल *${totalFiles} फ़ाइलें*${pagesPartHi} एक साथ मर्ज हो चुकी हैं।\nअपडेटेड ऑर्डर सारांश नीचे देखें:`;
            }
            if (job.status === 'WAITING_FILES') {
                return `✓ *ऑर्डर होल्ड पर — फ़ाइलें जुड़ गईं*\n\nअब तक कुल *${totalFiles} फ़ाइलें*${pagesPartHi} जुड़ चुकी हैं।\n\nबाकी फ़ाइलें भेजते रहें।\nसभी फ़ाइलें भेजने के बाद *done* लिखें।`;
            }
            return `✓ *फ़ाइलें जुड़ गईं*\n\nअब तक इस ऑर्डर में कुल *${totalFiles} फ़ाइलें*${pagesPartHi} जुड़ चुकी हैं।\n\nऔर फ़ाइलें भेजनी हों तो भेजें, या तैयार होने पर ऊपर वाले मेसेज का उत्तर दें।`;
        }

        if (isAppendHold) {
            return `✓ *New Files Staged*\n\nTotal new files waiting: *${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}*${pagesPart}\n\nKeep sending any remaining files.\nWhen finished, type *done*.\n\n────────────\n\nआतापर्यंत एकूण *${totalFiles} नवीन फाईल्स*${pagesPartMr} तयार आहेत.\n\nसर्व पाठवून झाल्यावर *done* लिहून पाठवा.`;
        }
        if (isConfirmRefresh) {
            return `✓ *Order Updated*\n\nTotal files merged so far: *${filesLabel}*${pagesPart}\n\nPlease verify the updated count below.`;
        }
        if (job.status === 'WAITING_FILES') {
            return `✓ *Order Files Updated*\n\nTotal files merged so far: *${filesLabel}*${pagesPart}\n\nKeep sending any remaining files.\nWhen finished, type *done*.\n\n────────────\n\nआतापर्यंत एकूण *${totalFiles} फाईल्स*${pagesPartMr} जोडल्या गेल्या आहेत.\n\nसर्व पाठवून झाल्यावर *done* लिहून पाठवा.`;
        }
        return `✓ *Order Files Updated*\n\nTotal files merged so far: *${filesLabel}*${pagesPart}\n\nSend any remaining files, or reply to the message above with your *number of copies* when ready.\n\n────────────\n\nया ऑर्डरमध्ये आतापर्यंत एकूण *${totalFiles} फाईल्स*${pagesPartMr} जोडल्या गेल्या आहेत.\n\nतयार झाल्यावर वरील मेसेजला *कॉपीजचा नंबर* लिहून उत्तर द्या.`;
    }

    async _upsertStatusBubble(job, sender, text) {
        if (!job || !sender || !text) return;
        const canEditInPlace = Boolean(
            job._mergeNoticeKey
            && (Date.now() - (job._mergeNoticeSentAt || 0) < 13 * 60 * 1000)
        );
        if (canEditInPlace) {
            try {
                await this.sendMessageWithTyping(sender, { text, edit: job._mergeNoticeKey }, 800);
                return;
            } catch (editErr) {
                console.warn('[WA] In-place status edit fell back to fresh bubble:', editErr?.message || editErr);
                job._mergeNoticeKey = null;
            }
        }
        const sent = await this.sendMessageWithTyping(sender, { text }, 800);
        if (sent?.key) {
            job._mergeNoticeKey = sent.key;
            job._mergeNoticeSentAt = Date.now();
            this.saveJobs();
        }
    }

    _scheduleMergeNoticeUpdate(job, sender, { refreshConfirmPoll = false, delayMs = 2200 } = {}) {
        if (!job?.id || !sender) return;
        if (refreshConfirmPoll) job._pendingConfirmRefresh = true;
        this._clearMergeNotifyTimer(job.id);
        const timer = setTimeout(async () => {
            this._mergeNotifyTimers.delete(job.id);
            const latestJob = this.jobs.get(job.id);
            if (!latestJob || latestJob.status === 'READY' || latestJob.status === 'PAID' || latestJob.status === 'CANCELLED') {
                return;
            }
            const shouldConfirm = Boolean(latestJob._pendingConfirmRefresh && latestJob.status === 'CONFIGURING' && latestJob.pollStep === 'CONFIRM');
            latestJob._pendingConfirmRefresh = false;
            try {
                const text = this._formatMergeSummaryText(latestJob, shouldConfirm);
                await this._upsertStatusBubble(latestJob, sender, text);
                if (shouldConfirm) {
                    await this.sendNextPoll(sender, latestJob.id);
                }
            } catch (err) {
                console.error('[WA] Failed to send/edit merge summary bubble:', err?.message || err);
            }
        }, delayMs);
        if (timer.unref) timer.unref();
        this._mergeNotifyTimers.set(job.id, timer);
    }

    _clearWaitingFilesTimer(jobId) {
        if (!jobId) return;
        const t = this._waitingFilesTimers.get(jobId);
        if (t) {
            clearTimeout(t);
            this._waitingFilesTimers.delete(jobId);
        }
    }

    // Legacy no-op: active 'wait' holds no longer expire after 5 minutes (only 'done' or payment ends merging).
    _resetWaitingFilesTimer() {}

    _clearUnpaidExpiryTimer(jobId) {
        if (!jobId) return;
        const t = this._unpaidExpiryTimers?.get(jobId);
        if (t) {
            clearTimeout(t);
            this._unpaidExpiryTimers.delete(jobId);
        }
    }

    /** Schedules automatic 2-hour expiry on an unpaid order whose payment link was sent. */
    _scheduleUnpaidExpiry(job) {
        if (!job?.id || !job._trackUnpaidExpiry || !job.paymentLinkSentAt) return;
        if (this._isLocallyPaid(job) || job.status === 'CANCELLED') {
            this._clearUnpaidExpiryTimer(job.id);
            return;
        }
        this._clearUnpaidExpiryTimer(job.id);
        const remainingMs = Math.max(1000, UNPAID_ORDER_EXPIRY_MS - (Date.now() - job.paymentLinkSentAt));
        const timer = setTimeout(() => {
            this._unpaidExpiryTimers.delete(job.id);
            this._expireUnpaidJob(job.id).catch(err => console.error('[WA] Unpaid expiry error:', err?.message || err));
        }, remainingMs);
        if (timer.unref) timer.unref();
        this._unpaidExpiryTimers.set(job.id, timer);
    }

    _rescheduleAllUnpaidExpiries() {
        for (const job of this.jobs.values()) {
            if (job?._trackUnpaidExpiry && job.paymentLinkSentAt && !this._isLocallyPaid(job) && job.status !== 'CANCELLED') {
                this._scheduleUnpaidExpiry(job);
            }
        }
    }

    _isLocallyPaid(job) {
        if (!job) return false;
        const s = job.status;
        const pre = job._preAppendStatus;
        return s === 'PAID' || s === 'COMPLETED' || s === 'PRINTED'
            || pre === 'PAID' || pre === 'COMPLETED' || pre === 'PRINTED';
    }

    /** Checks local state and (when configured) live Supabase payment_status so paid orders are never mutated. */
    async _isJobPaid(job) {
        if (!job) return false;
        if (this._isLocallyPaid(job)) {
            if (!job.paidAt) job.paidAt = job.printedAt || job.updatedAt || Date.now();
            return true;
        }
        if (this.shopConfig?.shopId && job.id) {
            try {
                const res = await Promise.race([
                    supabase.from('print_jobs').select('payment_status, job_status').eq('id', job.id).single(),
                    new Promise((resolve) => setTimeout(() => resolve(null), 3500))
                ]);
                const data = res?.data;
                if (data && (data.payment_status === 'paid' || data.job_status === 'completed')) {
                    if (job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING') {
                        job._preAppendStatus = data.job_status === 'completed' ? 'COMPLETED' : 'PAID';
                    } else {
                        job.status = data.job_status === 'completed' ? 'COMPLETED' : 'PAID';
                    }
                    job.paidAt = job.paidAt || Date.now();
                    this._clearUnpaidExpiryTimer(job.id);
                    this._recordJobInSharedFilesHistory(job);
                    this.saveJobs();
                    this.broadcastJobs();
                    return true;
                }
            } catch (err) {
                console.warn('[WA] Live payment status lookup skipped:', err?.message || err);
            }
        }
        return false;
    }

    _deleteUnpaidSupabaseJobAsync(jobId) {
        if (!this.shopConfig?.shopId || !jobId) return;
        this._enqueueSupabaseJobOp(jobId, () =>
            supabase.from('print_jobs').delete().eq('id', jobId).eq('payment_status', 'pending')
        ).catch(() => {});
    }

    /** Builds clean bilingual expiry notice shared across 45-min mid-chat and 2-hour unpaid expiries. */
    _buildOrderExpiredText(lang = 'en_mr', reason = 'payment') {
        if (lang === 'hi') {
            if (reason === 'idle_45m') {
                return "✓ *ऑर्डर समय समाप्त*\n\n45 मिनट तक कोई जवाब न मिलने के कारण आपका पेंडिंग ऑर्डर समाप्त हो गया है।\n\nनया ऑर्डर शुरू करने के लिए कभी भी अपनी फ़ाइलें भेजें।";
            }
            if (reason === 'idle_2h') {
                return "✓ *ऑर्डर समय समाप्त*\n\n2 घंटे तक कोई जवाब न मिलने के कारण आपका पेंडिंग ऑर्डर समाप्त हो गया है।\n\nनया ऑर्डर शुरू करने के लिए कभी भी अपनी फ़ाइलें भेजें।";
            }
            return "✓ *ऑर्डर समय समाप्त*\n\n2 घंटे के भीतर पेमेंट पूरा न होने के कारण आपका पेंडिंग ऑर्डर समाप्त हो गया है।\n\nनया ऑर्डर शुरू करने के लिए कभी भी अपनी फ़ाइलें भेजें।";
        }

        if (reason === 'idle_45m') {
            return "✓ *Order Expired*\n\nYour pending print order expired because there was no reply for 45 minutes.\n\nSend your files anytime to start a fresh order.\n\n────────────\n\n45 मिनिटांत कोणतीही प्रतिक्रिया न मिळाल्यामुळे तुमची ऑर्डर रद्द झाली आहे.\n\nनवीन ऑर्डरसाठी कधीही फाईल्स पाठवा.";
        }
        if (reason === 'idle_2h') {
            return "✓ *Order Expired*\n\nYour pending print order expired because there was no reply for 2 hours.\n\nSend your files anytime to start a fresh order.\n\n────────────\n\n2 तासांत कोणताही प्रतिसाद न मिळाल्यामुळे तुमची ऑर्डर रद्द झाली आहे.\n\nनवीन ऑर्डरसाठी कधीही फाईल्स पाठवा.";
        }
        return "✓ *Order Expired*\n\nYour pending print order expired because payment was not completed within 2 hours.\n\nSend your files anytime to start a fresh order.\n\n────────────\n\n2 तासांत पेमेंट पूर्ण न झाल्यामुळे तुमची ऑर्डर रद्द झाली आहे.\n\nनवीन ऑर्डरसाठी कधीही फाईल्स पाठवा.";
    }

    async _sendOrderExpiredMessage(sender, lang = 'en_mr', reason = 'payment') {
        if (!sender || sender.endsWith('@g.us') || sender === 'status@broadcast') return;
        if (this.status !== 'CONNECTED' || !this.sock) return;
        const expiryMsg = this._buildOrderExpiredText(lang, reason);
        await this.sendMessageWithTyping(sender, { text: expiryMsg }, 800).catch(() => {});
    }

    /** Flushes any expiry messages queued while WhatsApp socket was offline at startup/reconnect. */
    async _flushPendingExpiryNotices() {
        if (this.status !== 'CONNECTED' || !this.sock) return;
        const now = Date.now();
        let changed = false;
        for (const job of this.jobs.values()) {
            const pending = job?._pendingExpiryNotice;
            if (!pending || job._expiryNotified) continue;
            delete job._pendingExpiryNotice;
            if (now - (pending.queuedAt || now) < 12 * 60 * 60 * 1000 && pending.sender) {
                job._expiryNotified = true;
                changed = true;
                await this._sendOrderExpiredMessage(pending.sender, pending.lang || 'en_mr', pending.reason || 'payment');
            }
        }
        if (changed) {
            this.saveJobs();
        }
    }

    /** Marks an unpaid/idle order expired, cleans local/cloud state, and sends/queues the bilingual notice once. */
    _markOrderExpiredAndClean(job, jobId, { reason = 'payment', notifyCustomer = false, now = Date.now() } = {}) {
        if (!job || job.status === 'CANCELLED') return;
        const sender = job.senderJid;
        const lang = job.lang || 'en_mr';
        const lastActivity = job.updatedAt || job.timestamp || now;
        const ageRecent = now - lastActivity < 24 * 60 * 60 * 1000;

        this._abortBatchesForSenderOrJob(sender, jobId);
        this._clearMergeNotifyTimer(jobId);
        this._clearUnpaidExpiryTimer(jobId);
        this._deleteJobFiles(job, jobId, reason);
        this._deleteUnpaidSupabaseJobAsync(jobId);

        job.status = 'CANCELLED';
        job.expiredReason = reason;
        job.cancelledAt = now;
        job.updatedAt = now;
        this._recordJobInSharedFilesHistory(job);

        if (notifyCustomer && sender && !job._expiryNotified && ageRecent) {
            if (this.status === 'CONNECTED' && this.sock) {
                job._expiryNotified = true;
                this._sendOrderExpiredMessage(sender, lang, reason).catch(() => {});
            } else {
                job._pendingExpiryNotice = { sender, lang, reason, queuedAt: now };
            }
        }
    }

    /** Expires an unpaid payment-link order after 2 hours and informs the customer cleanly. */
    async _expireUnpaidJob(jobId) {
        const job = this.jobs.get(jobId);
        if (!job || !job._trackUnpaidExpiry || job.status === 'CANCELLED') return;
        const eligible = job.status === 'READY' || job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING';
        if (!eligible || this._isLocallyPaid(job)) return;

        const paidOnline = await this._isJobPaid(job);
        if (paidOnline) return;

        this._markOrderExpiredAndClean(job, jobId, { reason: 'payment', notifyCustomer: true });
        this.saveJobs();
        this.broadcastJobs();
        console.log(`[WA] Expired unpaid order ${jobId} after 2 hours`);
    }

    _getFollowUpAnchorAt(job) {
        if (!job) return 0;
        return job.paymentLinkSentAt || job.paidAt || job.printedAt || job.updatedAt || job.timestamp || 0;
    }

    /** Finds the sender's active configuring order or recent settled order within the 2-hour follow-up window. */
    _getActiveIntakeJobForSender(sender) {
        const senderJobs = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender));
        const activeConfig = [...senderJobs].reverse().find(j =>
            j.status === 'DOWNLOADING'
            || j.status === 'CONFIGURING'
            || j.status === 'WAITING_FILES'
            || j.status === 'APPEND_WAITING'
            || j.status === 'APPEND_CONFIRMATION'
        );
        if (activeConfig) return activeConfig;

        const now = Date.now();
        return [...senderJobs].reverse().find(j =>
            (j.status === 'READY' || j.status === 'PAID' || j.status === 'COMPLETED' || j.status === 'PRINTED')
            && (now - this._getFollowUpAnchorAt(j) <= FOLLOWUP_WINDOW_MS)
        ) || null;
    }

    /** Locks any open pending batch for the sender and immediately merges it if all downloads finished. */
    async _flushOrQueuePendingBatch(sender) {
        const pendingBatch = this._getPendingBatchForSender(sender);
        if (!pendingBatch) return { hadPending: false, hadDownloading: false };
        if (pendingBatch.timer) {
            clearTimeout(pendingBatch.timer);
            pendingBatch.timer = null;
        }
        pendingBatch._waitingHold = false;
        pendingBatch.locked = true;
        for (const [s, b] of Array.from(this.pendingBatches.entries())) {
            if (b === pendingBatch) this.pendingBatches.delete(s);
        }
        const allDone = pendingBatch.files.every(f => f.status === 'ready' || f.status === 'error');
        if (allDone) {
            await this.checkAndFinalizeBatch(pendingBatch);
            return { hadPending: true, hadDownloading: false };
        }
        return { hadPending: true, hadDownloading: true };
    }

    async _sendFollowUpPoll(job, sender) {
        const d = DICT[job.lang || 'en_mr'] || DICT['en_mr'];
        const newFilesNum = job.pendingFilesCount || 1;
        const newPagesNum = job.pendingPagesCount || 1;
        const pollQ = d.appendPoll.q
            .replace('{newFiles}', String(newFilesNum))
            .replace('{fileWord}', newFilesNum === 1 ? 'file' : 'files')
            .replace('{newPages}', String(newPagesNum))
            .replace('{pageWord}', newPagesNum === 1 ? 'page' : 'pages');
        try {
            const sentMsg = await this.sendMessageWithTyping(sender, {
                poll: { name: pollQ, values: d.appendPoll.opts, selectableCount: 1 }
            });
            if (sentMsg?.key) {
                this.pollMessages.set(sentMsg.key.id, sentMsg);
            }
        } catch (err) {
            console.error('[WA] Follow-up poll send failed, falling back to text:', err?.message || err);
            const fallback = `${pollQ}\n\n1. ${d.appendPoll.opts[0]}\n2. ${d.appendPoll.opts[1]}\n3. ${d.appendPoll.opts[2]}`;
            await this.sendMessageWithTyping(sender, { text: fallback }).catch(() => {});
        }
    }

    /** Promotes staged pendingAppendPath or pendingBundledFiles into a standalone new print job cleanly. */
    _buildNewJobFromPendingAppend(sourceJob, { reuseSettings = false, status = 'CONFIGURING', pollStep = 0 } = {}) {
        const pendingBundled = Array.isArray(sourceJob?.pendingBundledFiles) ? sourceJob.pendingBundledFiles.filter(f => f?.filePath && fs.existsSync(f.filePath)) : [];
        if (pendingBundled.length === 0 && (!sourceJob?.pendingAppendPath || !fs.existsSync(sourceJob.pendingAppendPath))) {
            return null;
        }
        const newJobId = require('crypto').randomUUID();
        const filesCount = pendingBundled.length > 0 ? pendingBundled.length : (sourceJob.pendingFilesCount || 1);
        const totalPages = pendingBundled.length > 0
            ? pendingBundled.reduce((s, f) => s + (Number(f.totalPages) || 1), 0)
            : (sourceJob.pendingPagesCount || 1);
        let newFileName;
        let newFilePath;
        let movedBundled = null;
        let sizeBytes = 0;

        if (pendingBundled.length > 0) {
            movedBundled = [];
            for (let i = 0; i < pendingBundled.length; i++) {
                const bf = pendingBundled[i];
                const safeBase = path.basename(bf.fileName || `Document_${i + 1}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
                const destPath = path.join(this.tempDir, `${newJobId}_part${i}_${safeBase}`);
                try {
                    fs.renameSync(bf.filePath, destPath);
                } catch {
                    fs.copyFileSync(bf.filePath, destPath);
                    this._safeUnlink(bf.filePath, 'moved bundle part');
                }
                const fSize = bf.fileSizeBytes || (fs.existsSync(destPath) ? fs.statSync(destPath).size : 0);
                sizeBytes += fSize;
                movedBundled.push({
                    fileName: bf.fileName || safeBase,
                    filePath: destPath,
                    totalPages: Number(bf.totalPages) || 1,
                    fileSizeBytes: fSize,
                    fileSizeMB: (fSize / (1024 * 1024)).toFixed(1)
                });
            }
            newFilePath = movedBundled[0].filePath;
            newFileName = movedBundled.length > 1
                ? `${movedBundled[0].fileName} (+${movedBundled.length - 1} Combined)`
                : movedBundled[0].fileName;
        } else {
            newFileName = filesCount === 1
                ? 'New_Order_File.pdf'
                : `${filesCount}_Files_Merged.pdf`;
            newFilePath = path.join(this.tempDir, `${newJobId}_${newFileName}`);

            try {
                fs.renameSync(sourceJob.pendingAppendPath, newFilePath);
            } catch {
                fs.copyFileSync(sourceJob.pendingAppendPath, newFilePath);
                this._safeUnlink(sourceJob.pendingAppendPath, 'moved to new order');
            }
            try { sizeBytes = fs.statSync(newFilePath).size || 0; } catch {}
        }

        const copiedSettings = reuseSettings && sourceJob.settings
            ? {
                color: sourceJob.settings.color || 'B&W',
                pages_per_sheet: sourceJob.settings.pages_per_sheet || 1,
                sides: sourceJob.settings.sides || 'Single Sided',
                size: sourceJob.settings.size || 'A4',
                copies: parseInt(sourceJob.settings.copies) || 1
            }
            : {};

        const copiedFileNames = Array.isArray(sourceJob.pendingOriginalFileNames) && sourceJob.pendingOriginalFileNames.length > 0
            ? this._appendUniqueFileNames([], sourceJob.pendingOriginalFileNames)
            : [newFileName];

        const newJob = {
            id: newJobId,
            sender: sourceJob.sender,
            phoneNumber: sourceJob.phoneNumber,
            senderJid: sourceJob.senderJid,
            dpUrl: sourceJob.dpUrl || null,
            fileName: newFileName,
            originalFileNames: copiedFileNames,
            filePath: newFilePath,
            ...(movedBundled && movedBundled.length > 1 ? { bundledFiles: movedBundled } : {}),
            status,
            isDownloading: false,
            downloadProgress: 100,
            downloadBytes: sizeBytes,
            totalBytes: sizeBytes,
            pollStep,
            settings: copiedSettings,
            totalPages,
            _mergedFilesCount: filesCount,
            filesCount,
            _trackMidChatExpiry: true,
            lang: sourceJob.lang || 'en_mr',
            timestamp: Date.now(),
            updatedAt: Date.now()
        };

        delete sourceJob.pendingAppendPath;
        delete sourceJob.pendingBundledFiles;
        delete sourceJob.pendingPagesCount;
        delete sourceJob.pendingFilesCount;
        delete sourceJob.pendingOriginalFileNames;
        if (sourceJob._preAppendStatus) {
            sourceJob.status = sourceJob._preAppendStatus;
            delete sourceJob._preAppendStatus;
        }
        this.jobs.set(newJobId, newJob);
        this._recordJobInSharedFilesHistory(newJob);
        return newJob;
    }

    _isEncryptedPdfError(err) {
        if (!err) return false;
        return err.code === 'PDF_ENCRYPTED' || /encrypt|password/i.test(String(err.message || err));
    }

    async _loadUnlockedPdfDoc(fileBytes) {
        const { PDFDocument } = require('pdf-lib');
        try {
            return await PDFDocument.load(fileBytes);
        } catch (err) {
            if (this._isEncryptedPdfError(err)) {
                const encErr = new Error('PDF_ENCRYPTED: Password-protected PDF is not supported.');
                encErr.code = 'PDF_ENCRYPTED';
                throw encErr;
            }
            throw err;
        }
    }

    async _sendLockedPdfRejection(senderJid, fileNames = [], lang = 'en_mr') {
        const namesText = Array.isArray(fileNames) && fileNames.length > 0
            ? fileNames.filter(Boolean).slice(0, 3).map(n => `"${n}"`).join(', ')
            : 'your PDF file';
        const msg = lang === 'hi'
            ? `❌ *लॉक / पासवर्ड वाली PDF फ़ाइल स्वीकार नहीं की जाती*\n\n${namesText} पासवर्ड से लॉक है या पढ़ी नहीं जा सकी।\nकृपया अपनी तरफ से पासवर्ड हटाकर अनलॉक PDF दोबारा भेजें।`
            : `❌ *Password-Protected PDF Not Supported*\n\n${namesText} is password-locked or unreadable.\nPlease remove the password lock on your device and send the unlocked PDF again.\n\n────────────\n\n❌ *पासवर्डने लॉक केलेली PDF स्वीकारली जात नाही*\n\n${namesText} ही फाईल पासवर्डने लॉक आहे किंवा वाचता आली नाही.\nकृपया तुमच्याकडून पासवर्ड काढून अनलॉक केलेली PDF पुन्हा पाठवा.`;
        await this.sendMessageWithTyping(senderJid, { text: msg }, 800).catch(() => {});
    }

    async _saveFileIntoBundle(dirPath, jobId, fileObj, partIndex) {
        const safeName = path.basename(fileObj.originalFileName || `Document_${partIndex + 1}.pdf`)
            .replace(/[^a-zA-Z0-9._-]/g, '_')
            .slice(0, 60);
        const destPath = path.join(dirPath, `${jobId}_b${Date.now().toString(36)}_${partIndex}_${safeName}`);
        try {
            fs.renameSync(fileObj.tempFilePath, destPath);
        } catch {
            fs.copyFileSync(fileObj.tempFilePath, destPath);
            this._safeUnlink(fileObj.tempFilePath, 'copied into bundle');
        }
        const totalPages = await this._countPdfPagesFast(destPath, fileObj.reportedPages || 0);
        let fileSizeBytes = 0;
        try { fileSizeBytes = fs.statSync(destPath).size || 0; } catch {}
        return {
            fileName: fileObj.originalFileName || safeName,
            filePath: destPath,
            totalPages: Math.max(1, Number(totalPages) || 1),
            fileSizeBytes,
            fileSizeMB: (fileSizeBytes / (1024 * 1024)).toFixed(1)
        };
    }

    _buildSupabaseRecipeJson(job) {
        if (!job) return null;
        const obj = {};
        if (job.waQuotes && Object.keys(job.waQuotes).length > 0) {
            obj.waQuotes = job.waQuotes;
        }
        if (Array.isArray(job.bundledFiles) && job.bundledFiles.length > 1) {
            obj.bundledFiles = job.bundledFiles.map(bf => ({
                fileName: bf.fileName,
                filePath: bf.filePath,
                totalPages: bf.totalPages,
                fileSizeMB: bf.fileSizeMB
            }));
        }
        return Object.keys(obj).length > 0 ? JSON.stringify(obj) : null;
    }

    _getPendingBatchForSender(sender) {
        if (!sender) return null;
        if (this.pendingBatches.has(sender)) return this.pendingBatches.get(sender);
        for (const [s, b] of this.pendingBatches.entries()) {
            if (this.isSameSender(s, sender)) return b;
        }
        return null;
    }

    _getInFlightBatchForSender(sender) {
        if (!sender) return null;
        if (this.inFlightBatches.has(sender)) return this.inFlightBatches.get(sender);
        let latest = null;
        for (const [s, b] of this.inFlightBatches.entries()) {
            if (this.isSameSender(s, sender)) latest = b;
        }
        return latest;
    }

    _hasOtherDownloadingBatchForJob(jobId, excludeBatch = null) {
        if (!jobId) return false;
        for (const b of this.inFlightBatches.values()) {
            if (!b || b === excludeBatch || b._cancelled) continue;
            if (b.earlyJobId === jobId || b.targetJobId === jobId) {
                if ((b.files || []).some(f => f.status === 'downloading')) {
                    return true;
                }
            }
        }
        return false;
    }

    _computeAdaptiveBatchDelayMs(batch, expectedBytes = 0) {
        const now = Date.now();
        const senderKey = this._normalizeBareId(batch.senderJid) || batch.senderJid;
        const sizeWait = expectedBytes > 10 * 1024 * 1024 ? LARGE_FILE_BATCH_WAIT_MS : INITIAL_BATCH_WAIT_MS;
        let gapBasedWait = INITIAL_BATCH_WAIT_MS;

        if (batch.files && batch.files.length >= 2 && batch.lastFileAt) {
            const gapMs = Math.max(0, now - batch.lastFileAt);
            gapBasedWait = Math.round(gapMs * 1.5);
        } else {
            const prevStats = this._senderGapStats.get(senderKey);
            if (prevStats && (now - prevStats.at) < 45000 && prevStats.lastGapMs > 0) {
                gapBasedWait = Math.round(prevStats.lastGapMs * 1.35);
            }
        }

        const presence = this._presenceStates.get(senderKey);
        const composingBoost = (presence && presence.state === 'composing' && (now - presence.updatedAt) < 8000) ? 5500 : 0;

        let delayMs = Math.max(sizeWait, gapBasedWait, composingBoost);
        return Math.min(MAX_ADAPTIVE_BATCH_WAIT_MS, Math.max(INITIAL_BATCH_WAIT_MS, delayMs));
    }

    _scheduleBatchTimer(batch, delayMs) {
        if (!batch || batch._cancelled || batch.locked) return;
        if (batch.timer) {
            clearTimeout(batch.timer);
            batch.timer = null;
        }
        const now = Date.now();
        const firstAt = batch.firstFileAt || now;
        const elapsed = now - firstAt;
        const remainingCap = Math.max(1200, MAX_BATCH_EXTENSION_MS - elapsed);
        const effectiveDelay = Math.min(delayMs, remainingCap);

        batch.timer = setTimeout(() => {
            batch.timer = null;
            if (batch._cancelled) return;
            batch.locked = true;
            const job = batch.earlyJobId ? this.jobs.get(batch.earlyJobId) : (batch.targetJobId ? this.jobs.get(batch.targetJobId) : null);
            const allDone = batch.files.every(f => f.status === 'ready' || f.status === 'error');
            if (allDone) {
                this.checkAndFinalizeBatch(batch);
            } else if (!batch._waitingHold && !(job && (job.status === 'WAITING_FILES' || job.status === 'APPEND_WAITING'))) {
                this._startEarlyConfigIfNeeded(batch);
            }
        }, effectiveDelay);
        if (batch.timer.unref) batch.timer.unref();
    }

    _handlePresenceUpdateForSender(jid, state) {
        if (!jid || jid.endsWith('@g.us') || jid === 'status@broadcast') return;
        const senderKey = this._normalizeBareId(jid) || jid;
        this._presenceStates.set(senderKey, { state, updatedAt: Date.now() });
        if (this._presenceStates.size > 500) {
            const oldest = this._presenceStates.keys().next().value;
            this._presenceStates.delete(oldest);
        }
        if (state === 'composing') {
            const batch = this._getPendingBatchForSender(jid);
            if (batch && !batch.locked && !batch._cancelled && !batch._waitingHold) {
                const elapsed = Date.now() - (batch.firstFileAt || Date.now());
                if (elapsed < MAX_BATCH_EXTENSION_MS - 1500) {
                    console.log(`[WA] Customer ${senderKey} is composing — extending batch wait timer`);
                    this._scheduleBatchTimer(batch, 5000);
                }
            }
        }
    }

    _startEarlyConfigIfNeeded(batch) {
        if (!batch || batch._cancelled || batch._waitingHold) return;
        const job = batch.earlyJobId ? this.jobs.get(batch.earlyJobId) : null;
        if (!job || job.earlyPollSent || job.status !== 'DOWNLOADING') return;

        job.status = 'CONFIGURING';
        job.pollStep = 0;
        job.earlyPollSent = true;
        job.updatedAt = Date.now();
        this.saveJobs();
        this.broadcastJobs();
        this._upsertJobToSupabaseAsync(job);

        console.log(`[WA] ⚡ Large file still downloading (${job.downloadProgress || 0}%) — sending early poll to ${batch.senderJid} for job ${job.id}`);
        this.sendNextPoll(batch.senderJid, job.id);
    }

    _upsertJobToSupabaseAsync(job) {
        if (!job) return Promise.resolve();
        const totalPages = job.totalPages || 1;
        if (this.shopConfig && this.shopConfig.shopId) {
            const recipeJson = this._buildSupabaseRecipeJson(job);
            const payload = {
                id: job.id,
                shop_id: this.shopConfig.shopId,
                filename: job.fileName || 'image.pdf',
                customer_name: job.sender?.substring(0, 50) || 'Unknown',
                customer_phone: job.phoneNumber?.replace(/\D/g, '').substring(0, 15) || null,
                file_url: '__whatsapp__',
                job_status: 'pending',
                total_cost: Number(job.totalCost) || 0,
                total_pages: totalPages,
                paper_size: job.settings?.size || 'A4',
                color_mode: (job.settings?.color === 'Color' || job.settings?.color === 'color') ? 'Color' : 'BW',
                print_type: (String(job.settings?.sides || '').toLowerCase().includes('double')) ? 'Double' : 'Single',
                copies: parseInt(job.settings?.copies) || 1,
                ...(recipeJson ? { recipe: recipeJson } : {})
            };
            return this._enqueueSupabaseJobOp(job.id, () =>
                supabase.from('print_jobs').upsert(payload).select('shop_order_number').single().then(({ data, error }) => {
                    if (error) {
                        console.error(`[WA] Supabase upsert error for job ${job.id}:`, error.message || error);
                    } else if (data && data.shop_order_number) {
                        if (!this.jobOrderNumbers) this.jobOrderNumbers = new Map();
                        this.jobOrderNumbers.set(job.id, String(data.shop_order_number));
                        job.shopOrderNumber = String(data.shop_order_number);
                        this.broadcastJobs();
                        console.log(`[WA] Job ${job.id} synced to Supabase. Order number: ${data.shop_order_number}`);
                    }
                }).catch((err) => {
                    console.error('[WA] Failed to upsert Supabase job:', err);
                })
            );
        } else {
            if (!this._pendingSupabaseUpserts) this._pendingSupabaseUpserts = new Map();
            this._pendingSupabaseUpserts.set(job.id, { jobId: job.id, totalPages, job });
            return Promise.resolve();
        }
    }

    loadBotState() {
        try {
            if (this.botStatePath) {
                const saved = this._readJsonWithBackup(this.botStatePath);
                if (saved && typeof saved.isPaused === 'boolean') {
                    this.isPaused = saved.isPaused;
                }
            }
        } catch (e) {
            console.error('[WA] Failed to load bot state:', e.message);
        }
    }

    saveBotState() {
        try {
            if (this.botStatePath) {
                this._writeJsonAtomic(this.botStatePath, { isPaused: this.isPaused });
            }
        } catch (e) {
            console.error('[WA] Failed to save bot state:', e.message);
        }
    }

    loadProcessedMessageIds() {
        try {
            if (!this.processedIdsPath) return;
            const saved = this._readJsonWithBackup(this.processedIdsPath);
            if (Array.isArray(saved?.ids)) {
                for (const id of saved.ids.slice(-500)) {
                    if (typeof id === 'string' && id) {
                        this.processedMessages.add(id);
                    }
                }
            }
        } catch (e) {
            console.warn('[WA] Failed to load processed message IDs:', e.message);
        }
    }

    _saveProcessedMessageIds() {
        try {
            if (this._saveProcessedIdsTimer) {
                clearTimeout(this._saveProcessedIdsTimer);
                this._saveProcessedIdsTimer = null;
            }
            if (!this.processedIdsPath) return;
            const recent = Array.from(this.processedMessages).slice(-500);
            this._writeJsonAtomic(this.processedIdsPath, { ids: recent, updatedAt: Date.now() });
        } catch (e) {
            console.warn('[WA] Failed to save processed message IDs:', e.message);
        }
    }

    _scheduleSaveProcessedIds() {
        if (this._saveProcessedIdsTimer) return;
        this._saveProcessedIdsTimer = setTimeout(() => {
            this._saveProcessedIdsTimer = null;
            this._saveProcessedMessageIds();
        }, 1500);
        if (this._saveProcessedIdsTimer.unref) this._saveProcessedIdsTimer.unref();
    }

    setPaused(paused) {
        this.isPaused = Boolean(paused);
        this.saveBotState();
        console.log(`[WA] Bot ${this.isPaused ? 'PAUSED' : 'RESUMED'} by user`);
        this._updateCurrentConnectHistoryStatus(this.isPaused ? 'PAUSED' : 'CONNECTED');
        this.broadcastStatus();
        return { success: true, isPaused: this.isPaused };
    }

    _clearConnectionTimers() {
        if (this._reconnectTimer) {
            clearTimeout(this._reconnectTimer);
            this._reconnectTimer = null;
        }
        if (this._qrTimeoutTimer) {
            clearTimeout(this._qrTimeoutTimer);
            this._qrTimeoutTimer = null;
        }
        if (this._bufferFlushTimer) {
            clearTimeout(this._bufferFlushTimer);
            this._bufferFlushTimer = null;
        }
        if (this._healthCheckTimer) {
            clearInterval(this._healthCheckTimer);
            this._healthCheckTimer = null;
        }
        this._healthFailCount = 0;
    }

    _scheduleLiveQrRefresh(myGen, opts = {}) {
        if (!shouldRefreshQrSession({
            now: Date.now(),
            pairingUntil: this._qrPairingUntil,
            refreshCount: this._qrRefreshCount,
            registered: this.hasRegisteredSession()
        })) {
            return false;
        }
        this._qrRefreshCount += 1;
        const statusDetail = opts.statusDetail || 'Refreshing QR code...';
        this._safeCloseSocket();
        this.status = 'CONNECTING';
        this.qrCode = null;
        this._qrExpiresAt = null;
        this.lastError = null;
        this.statusDetail = statusDetail;
        this.broadcastStatus();
        this._reconnectTimer = setTimeout(() => {
            if (myGen !== this._connectionGen) return;
            this.connect(true, {
                preservePairingWindow: true,
                forPairingCode: this._pairingCodeBrowser === 'chrome',
                forceVersionRefresh: Boolean(opts.forceVersionRefresh),
                statusDetail
            });
        }, QR_REFRESH_BACKOFF_MS);
        if (this._reconnectTimer.unref) this._reconnectTimer.unref();
        return true;
    }

    _logConnection(msg) {
        try {
            const line = `[${new Date().toISOString()}] ${msg}\n`;
            if (fs.existsSync(this.connectionLogPath)) {
                const st = fs.statSync(this.connectionLogPath);
                if (st.size > 64 * 1024) {
                    const tail = fs.readFileSync(this.connectionLogPath, 'utf8').slice(-32 * 1024);
                    fs.writeFileSync(this.connectionLogPath, tail);
                }
            }
            fs.appendFileSync(this.connectionLogPath, line);
        } catch {}
    }

    _isValidWaVersion(v) {
        if (!Array.isArray(v) || v.length !== 3) return false;
        const rev = Number(v[2]);
        return Number(v[0]) === 2
            && Number(v[1]) >= 3000
            && rev >= 1056640000
            && !KNOWN_DEAD_WA_REVS.has(rev)
            && !this._rejectedWaRevs?.has(rev);
    }

    _parseWaVersionString(str) {
        if (!str) return null;
        const m = String(str).match(/(\d+)\.(\d+)\.(\d+)/);
        if (!m) return null;
        const v = [Number(m[1]), Number(m[2]), Number(m[3])];
        return this._isValidWaVersion(v) ? v : null;
    }

    _fetchTextHttps(url, extraHeaders = {}, timeoutMs = 8000) {
        return new Promise((resolve, reject) => {
            let settled = false;
            const finish = (err, data) => {
                if (settled) return;
                settled = true;
                if (timer) clearTimeout(timer);
                if (err) reject(err);
                else resolve(data);
            };
            const req = https.get(url, {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
                    'Accept-Language': 'en-US,en;q=0.9',
                    ...extraHeaders
                }
            }, (res) => {
                if (res.statusCode < 200 || res.statusCode >= 300) {
                    res.resume();
                    return finish(new Error(`HTTP ${res.statusCode}`));
                }
                const chunks = [];
                let totalLen = 0;
                res.on('data', (chunk) => {
                    totalLen += chunk.length;
                    if (totalLen > 2 * 1024 * 1024) {
                        req.destroy();
                        return finish(new Error('Response too large'));
                    }
                    chunks.push(chunk);
                });
                res.on('end', () => {
                    finish(null, Buffer.concat(chunks).toString('utf8'));
                });
            });
            req.on('error', (err) => finish(err));
            const timer = setTimeout(() => {
                try { req.destroy(new Error('Version lookup timeout')); } catch {}
                finish(new Error('Version lookup timeout'));
            }, timeoutMs);
            if (timer.unref) timer.unref();
        });
    }

    async _fetchLatestWaVersionFromSources() {
        const waWebHeaders = {
            'Accept': '*/*',
            'Sec-Fetch-Dest': 'serviceworker',
            'Sec-Fetch-Mode': 'same-origin',
            'Sec-Fetch-Site': 'same-origin',
            'Referer': 'https://web.whatsapp.com/'
        };

        const fetchFromSwJs = async () => {
            const text = await this._fetchTextHttps('https://web.whatsapp.com/sw.js', waWebHeaders, 8000);
            const m = text.match(/client_revision\\?["']?\s*[:=]\s*(\d{8,12})/i);
            if (!m) throw new Error('sw.js client_revision not found');
            const v = [2, 3000, Number(m[1])];
            if (!this._isValidWaVersion(v)) throw new Error(`Invalid sw.js revision: ${v.join('.')}`);
            return v;
        };

        const fetchFromWpp = async (url) => {
            const raw = await this._fetchTextHttps(url, { Accept: 'application/json' }, 8000);
            const parsed = JSON.parse(raw);
            const list = Array.isArray(parsed?.versions) ? parsed.versions : [];
            for (let i = list.length - 1; i >= 0; i--) {
                const v = this._parseWaVersionString(list[i]?.version);
                if (v) return v;
            }
            throw new Error('No valid revision in wppconnect versions');
        };

        const fetchFromBaileysJson = async (url) => {
            const raw = await this._fetchTextHttps(url, { Accept: 'application/json' }, 8000);
            const parsed = JSON.parse(raw);
            if (!this._isValidWaVersion(parsed?.version)) throw new Error('Stale or invalid baileys-version.json');
            return parsed.version;
        };

        const candidates = [
            fetchFromSwJs(),
            fetchFromWpp('https://cdn.jsdelivr.net/gh/wppconnect-team/wa-version@main/versions.json'),
            fetchFromWpp('https://raw.githubusercontent.com/wppconnect-team/wa-version/main/versions.json'),
            fetchFromBaileysJson('https://cdn.jsdelivr.net/gh/WhiskeySockets/Baileys@master/src/Defaults/baileys-version.json'),
            fetchFromBaileysJson('https://raw.githubusercontent.com/WhiskeySockets/Baileys/master/src/Defaults/baileys-version.json')
        ];

        // Return immediately as soon as any authoritative/live source succeeds
        return new Promise((resolve, reject) => {
            let rejections = 0;
            let firstErr = null;
            let settled = false;
            for (const p of candidates) {
                Promise.resolve(p).then((ver) => {
                    if (!settled && this._isValidWaVersion(ver)) {
                        settled = true;
                        resolve(ver);
                    }
                }).catch((err) => {
                    if (!firstErr) firstErr = err;
                    rejections++;
                    if (!settled && rejections >= candidates.length) {
                        settled = true;
                        reject(firstErr || new Error('All live WA version sources failed'));
                    }
                });
            }
        });
    }

    _saveWaVersionState(patch = {}) {
        try {
            const existing = this._readJsonWithBackup(this.waVersionPath) || {};
            const next = {
                ...existing,
                ...patch
            };
            this._writeJsonAtomic(this.waVersionPath, next);
        } catch (err) {
            console.warn('[WA] Failed to save WA version state:', err?.message || err);
        }
    }

    _markCurrentWaVersionAsGood(myGen) {
        if (this._markedCurrentRevGood === myGen) return;
        const ver = this._lastTriedVersion;
        if (!this._isValidWaVersion(ver)) return;
        this._markedCurrentRevGood = myGen;
        const existing = this._readJsonWithBackup(this.waVersionPath) || {};
        this._saveWaVersionState({
            version: existing.version || ver,
            updatedAt: existing.updatedAt || Date.now(),
            lastGoodVersion: [...ver],
            lastGoodAt: Date.now()
        });
    }

    async _resolveWaVersion(forceRefresh = false) {
        let cached = null;
        try {
            cached = this._readJsonWithBackup(this.waVersionPath);
        } catch {}
        const hasValidCache = cached && this._isValidWaVersion(cached.version);
        const hasValidLastGood = cached && this._isValidWaVersion(cached.lastGoodVersion);

        // If the just-tried revision failed/was rejected, roll back immediately to the last proven good revision
        if (
            forceRefresh &&
            hasValidLastGood &&
            this._lastTriedVersion?.[2] &&
            this._rejectedWaRevs?.has(Number(this._lastTriedVersion[2])) &&
            Number(cached.lastGoodVersion[2]) !== Number(this._lastTriedVersion[2])
        ) {
            const rollback = [...cached.lastGoodVersion];
            this._logConnection(`Rolling back rejected WA revision ${this._lastTriedVersion.join('.')} -> lastGoodVersion ${rollback.join('.')}`);
            this._saveWaVersionState({ version: rollback, updatedAt: Date.now() });
            return rollback;
        }

        if (hasValidCache && !forceRefresh && (Date.now() - (cached.updatedAt || 0) < WA_VERSION_CACHE_TTL_MS)) {
            if (Date.now() - (cached.updatedAt || 0) > 60 * 60 * 1000) {
                this._fetchLatestWaVersionFromSources().then((fresh) => {
                    this._saveWaVersionState({ version: fresh, updatedAt: Date.now() });
                }).catch(() => {});
            }
            return cached.version;
        }

        try {
            const fresh = await this._fetchLatestWaVersionFromSources();
            this._saveWaVersionState({ version: fresh, updatedAt: Date.now() });
            return fresh;
        } catch (err) {
            this._logConnection(`Version lookup fallback triggered: ${err.message}`);
            console.warn('[WA] Version lookup failed, using safe modern fallback:', err.message);
            if (hasValidCache) return cached.version;
            if (hasValidLastGood) return [...cached.lastGoodVersion];
            const fallback = [...BUNDLED_WA_VERSION];
            this._saveWaVersionState({ version: fallback, updatedAt: Date.now() });
            return fallback;
        }
    }

    _startConnectionWatchdogs(myGen) {
        if (this._bufferFlushTimer) {
            clearTimeout(this._bufferFlushTimer);
            this._bufferFlushTimer = null;
        }
        if (this._healthCheckTimer) {
            clearInterval(this._healthCheckTimer);
            this._healthCheckTimer = null;
        }
        this._healthFailCount = 0;

        // 15s post-open buffer release guard in case Baileys ev.buffer() stays stuck without CB:ib,,offline
        this._bufferFlushTimer = setTimeout(() => {
            if (myGen !== this._connectionGen || this.status !== 'CONNECTED' || !this.sock?.ev) return;
            try {
                if (typeof this.sock.ev.isBuffering === 'function' && this.sock.ev.isBuffering()) {
                    console.warn('[WA] Event buffer still active 15s after open — flushing buffered events...');
                    this._logConnection('Released stuck Baileys event buffer 15s after open');
                    let safety = 12;
                    while (this.sock.ev.isBuffering() && safety-- > 0) {
                        this.sock.ev.flush(false);
                    }
                }
            } catch (err) {
                console.warn('[WA] Buffer flush warning:', err?.message || err);
            }
        }, 15000);
        if (this._bufferFlushTimer.unref) this._bufferFlushTimer.unref();

        // Active 75s w:p server ping watchdog: auto-recovers silent half-open sockets while keeping auth
        this._healthCheckTimer = setInterval(async () => {
            if (myGen !== this._connectionGen || this.status !== 'CONNECTED' || !this.sock) return;
            try {
                const ws = this.sock.ws;
                if (!ws || (ws.readyState !== 1 && ws.isOpen === false)) {
                    throw new Error('WebSocket not open');
                }
                await this.sock.query(
                    {
                        tag: 'iq',
                        attrs: { to: 's.whatsapp.net', type: 'get', xmlns: 'w:p' },
                        content: [{ tag: 'ping', attrs: {} }]
                    },
                    10000
                );
                this._healthFailCount = 0;
                this._markCurrentWaVersionAsGood(myGen);
            } catch (err) {
                if (myGen !== this._connectionGen) return;
                this._healthFailCount += 1;
                console.warn(`[WA-HEALTH] Server ping failed (${this._healthFailCount}/2):`, err?.message || err);
                this._logConnection(`Health ping failed (${this._healthFailCount}/2): ${err?.message || err}`);
                if (this._healthFailCount >= 2) {
                    const useVersionRollback = !this._hasReceivedMsgInCurrentConn && Boolean(this._lastTriedVersion?.[2]);
                    if (useVersionRollback) {
                        this._rejectedWaRevs.add(Number(this._lastTriedVersion[2]));
                    }
                    this._logConnection('Health watchdog triggering clean reconnect (preserving paired auth)');
                    this._clearConnectionTimers();
                    this._safeCloseSocket();
                    this.status = 'DISCONNECTED';
                    this.statusDetail = 'Refreshing WhatsApp connection...';
                    this.lastError = 'Refreshing WhatsApp connection...';
                    this.broadcastStatus();
                    this.connect(true, {
                        preserveAuth: true,
                        forceVersionRefresh: useVersionRollback,
                        statusDetail: 'Refreshing WhatsApp connection...'
                    }).catch(() => {});
                }
            }
        }, 75000);
    }

    _clearAuthDirSafely() {
        try {
            if (fs.existsSync(this.authDir)) {
                fs.rmSync(this.authDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 80 });
            }
        } catch {}
        if (fs.existsSync(this.authDir)) {
            try {
                for (const name of fs.readdirSync(this.authDir)) {
                    try { fs.rmSync(path.join(this.authDir, name), { recursive: true, force: true }); } catch {}
                }
            } catch {}
            try {
                fs.renameSync(this.authDir, `${this.authDir}.stale.${Date.now()}`);
            } catch {}
        }
        // Clean up any older .stale directories from previous Windows locks
        try {
            for (const entry of fs.readdirSync(this.userDataPath)) {
                if (entry.startsWith('whatsapp-auth.stale.')) {
                    try { fs.rmSync(path.join(this.userDataPath, entry), { recursive: true, force: true }); } catch {}
                }
            }
        } catch {}
    }

    _safeCloseSocket() {
        const sock = this.sock;
        this.sock = null;
        this._cachedBannerMedia = null;
        this._cachedBannerMediaAt = 0;
        if (!sock) return;
        try { sock.ev?.removeAllListeners?.(); } catch {}
        try { sock.ws?.on?.('error', () => {}); } catch {}
        try {
            if (sock.ws && sock.ws.readyState === 1) {
                sock.end(undefined);
            } else if (sock.ws && typeof sock.ws.terminate === 'function') {
                sock.ws.terminate();
            } else {
                sock.ws?.close?.();
            }
        } catch {}
    }

    async connect(force = false, opts = {}) {
        if (this._isSignedOut) {
            this.status = 'DISCONNECTED';
            this.lastError = 'Please sign in to your PrintGet shop account before connecting WhatsApp.';
            this.broadcastStatus();
            return;
        }
        if (this.status === 'CONNECTED') return;
        if (!force && this.status === 'CONNECTING' && (this.sock || (Date.now() - this._connectStartedAt < QR_CONNECT_TIMEOUT_MS))) {
            return;
        }

        if (!force) {
            this._qrRetryCount = 0;
        }
        this._clearConnectionTimers();
        if (!opts.preservePairingWindow) {
            this._qrRefreshCount = 0;
            this._qrPairingUntil = this.hasRegisteredSession() ? 0 : pairingWindowDeadline();
        }
        this._qrIndexInBatch = 0;
        this._qrExpiresAt = null;
        this._pairingCode = null;
        this._pairingCodePhone = null;
        this._pairingCodeAt = 0;
        this._pairingOfferReady = false;
        if (force) {
            this._safeCloseSocket();
        }

        const myGen = ++this._connectionGen;
        this._connectStartedAt = Date.now();
        this.status = 'CONNECTING';
        this.lastError = null;
        this.statusDetail = opts.statusDetail || null;
        this.qrCode = null;
        this.broadcastStatus();

        try {
            // If no registered session exists (and not completing a 515 pairing restart),
            // start from a spotless authDir so leftover unlinked pre-keys/corrupt creds never cause 405/stalls.
            if (!opts.preserveAuth && !this.hasRegisteredSession()) {
                this._clearAuthDirSafely();
            }
            if (!fs.existsSync(this.authDir)) {
                fs.mkdirSync(this.authDir, { recursive: true });
            } else {
                // Guard against corrupted creds.json from abrupt shutdown blocking QR generation
                const credsFile = path.join(this.authDir, 'creds.json');
                if (fs.existsSync(credsFile)) {
                    try {
                        const parsed = JSON.parse(fs.readFileSync(credsFile, 'utf8'));
                        if (!parsed || typeof parsed !== 'object' || !parsed.noiseKey) {
                            throw new Error('Incomplete creds.json');
                        }
                    } catch {
                        console.warn('[WA] Corrupted creds.json detected — clearing authDir so fresh QR can generate');
                        this._clearAuthDirSafely();
                        fs.mkdirSync(this.authDir, { recursive: true });
                    }
                }
            }

            const version = await this._resolveWaVersion(Boolean(opts.forceVersionRefresh));
            if (myGen !== this._connectionGen) return;
            this._lastTriedVersion = version;

            const { state, saveCreds } = await useMultiFileAuthState(this.authDir);
            if (myGen !== this._connectionGen) return;

            this.ownPhone = this._normalizeBareId(state?.creds?.me?.id);
            this.ownLid = this._normalizeBareId(state?.creds?.me?.lid);

            // Pre-populate LID map from creds
            this.buildLidMapFromCreds();

            this._logConnection(`Connecting WA socket (version=${version.join('.')}, hasSession=${this.hasRegisteredSession()}, retry=${this._qrRetryCount})`);

            this.sock = makeWASocket({
                version,
                auth: state,
                printQRInTerminal: false,
                logger: createSilentPinoLogger(),
                // Pairing codes are rejected when the client name is "Desktop".
                // WhatsApp accepts a normal Chrome client for "link with phone number".
                browser: opts.forPairingCode
                    ? Browsers.windows('Chrome')
                    : Browsers.macOS('Desktop'),
                // Keep each pairing code alive for 3 minutes. The default follow-up
                // codes last 20 seconds, so a photo of the code is already dead by
                // the time someone opens it.
                qrTimeout: 180000,
                connectTimeoutMs: QR_CONNECT_TIMEOUT_MS,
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

            // Watchdog: never stay silently stuck in "CONNECTING" forever if QR/open never arrives
            this._qrTimeoutTimer = setTimeout(() => {
                if (myGen !== this._connectionGen) return;
                if (this.status === 'CONNECTING' && !this.qrCode) {
                    console.warn('[WA] QR generation timed out after 35s');
                    this._logConnection('QR generation watchdog timeout after 35s');
                    if (this._scheduleLiveQrRefresh(myGen, { statusDetail: 'Refreshing QR code...' })) {
                        return;
                    }
                    this._safeCloseSocket();
                    this._updateCurrentConnectHistoryStatus('DISCONNECTED');
                    this.status = 'DISCONNECTED';
                    this.statusDetail = null;
                    this.lastError = 'Timed out connecting to WhatsApp servers (35s). Check your internet/firewall and click "Reset Session & Fresh QR".';
                    this.broadcastStatus();
                }
            }, QR_CONNECT_TIMEOUT_MS);
            if (this._qrTimeoutTimer.unref) this._qrTimeoutTimer.unref();

            this.sock.ev.on('creds.update', () => {
                if (myGen === this._connectionGen) {
                    saveCreds();
                }
            });

            this.sock.ev.on('chats.phoneNumberShare', ({ lid, jid }) => {
                if (myGen !== this._connectionGen) return;
                const phone = jid.split('@')[0].split(':')[0];
                this.lidToPhone.set(lid, phone);
                // Also map common LID variants
                const lidBase = lid.split(':')[0].split('@')[0] + '@lid';
                this.lidToPhone.set(lidBase, phone);
                this.saveLidMap();
                console.log(`[WA] ✅ Phone shared! ${lid} -> +${phone}`);
            });

        this.sock.ev.on('connection.update', async (update) => {
            if (myGen !== this._connectionGen) return;
            const { connection, lastDisconnect, qr } = update;

            if (qr) {
                this._pairingOfferReady = true;
                if (this._qrTimeoutTimer) {
                    clearTimeout(this._qrTimeoutTimer);
                    this._qrTimeoutTimer = null;
                }
                this._qrRetryCount = 0;
                this.statusDetail = null;
                try {
                    this.lastError = null;
                    this._qrIndexInBatch += 1;
                    this._qrExpiresAt = Date.now() + qrCodeLifetimeMs(this._qrIndexInBatch);
                    this.qrCode = await qrcode.toDataURL(qr, {
                        errorCorrectionLevel: 'H',
                        margin: 4,
                        width: 640,
                        color: { dark: '#000000', light: '#ffffff' }
                    });
                    this.broadcastQR();
                    this.broadcastStatus();
                } catch (err) {
                    console.error('Error generating QR:', err);
                    this._logConnection(`QR render error: ${err.message}`);
                    this.lastError = 'Failed to render QR code: ' + err.message;
                    this.broadcastStatus();
                }
            }

            if (connection === 'close') {
                this._clearConnectionTimers();
                const statusCode = (lastDisconnect?.error)?.output?.statusCode;
                const errorReason = (lastDisconnect?.error)?.data?.reason;
                const errMsg = String(lastDisconnect?.error?.message || lastDisconnect?.error || '');
                const shouldReconnect = statusCode !== DisconnectReason.loggedOut && statusCode !== 401;
                const isRestartRequired = statusCode === DisconnectReason.restartRequired || statusCode === 515;
                const isRegistered = this.hasRegisteredSession();

                this._logConnection(`connection.close code=${statusCode} reason=${errorReason} registered=${isRegistered} msg=${errMsg}`);

                // 515 restartRequired right after scanning QR: keep UI smoothly in CONNECTING without flashing Not Connected
                if (isRestartRequired) {
                    this.status = 'CONNECTING';
                    this.qrCode = null;
                    this.lastError = null;
                    this.statusDetail = 'Completing device link...';
                    this.broadcastStatus();
                    this._reconnectTimer = setTimeout(() => {
                        if (myGen !== this._connectionGen) return;
                        this.connect(true, { preserveAuth: true, preservePairingWindow: true, statusDetail: 'Completing device link...' });
                    }, 400);
                    return;
                }

                // Explicit logout (401 / loggedOut): wipe auth cleanly
                if (!shouldReconnect) {
                    console.log('WhatsApp logged out. Clearing auth...');
                    const loggedOutPhone = this.ownPhone || this._normalizeBareId(this.user?.id);
                    this._reconnectAttempts405 = 0;
                    this._qrRetryCount = 0;
                    this._safeCloseSocket();
                    this._updateCurrentConnectHistoryStatus('DISCONNECTED');
                    if (loggedOutPhone) {
                        this._releasePhoneBinding(loggedOutPhone);
                    }
                    this.status = 'DISCONNECTED';
                    this.qrCode = null;
                    this.user = null;
                    this.ownPhone = null;
                    this.ownLid = null;
                    this.statusDetail = null;
                    this.lastError = null;
                    this._clearAuthDirSafely();
                    this.broadcastStatus();

                    // Auto-reconnect once cleanly if user was previously linked and logged out from phone
                    if (isRegistered) {
                        this._reconnectTimer = setTimeout(() => {
                            if (myGen !== this._connectionGen) return;
                            this.connect(true);
                        }, 1200);
                    }
                    return;
                }

                // Attempting fresh QR link (no linked session yet)
                if (!isRegistered) {
                    const isQrExpired = errMsg.includes('QR refs attempts ended');
                    const is405 = statusCode === 405 || errorReason === '405';
                    if (is405 && this._lastTriedVersion?.[2]) {
                        this._rejectedWaRevs.add(Number(this._lastTriedVersion[2]));
                        this._saveWaVersionState({ version: null });
                    }
                    if (this._scheduleLiveQrRefresh(myGen, {
                        forceVersionRefresh: is405,
                        statusDetail: 'Refreshing QR code...'
                    })) {
                        return;
                    }
                    if (isQrExpired) {
                        this._safeCloseSocket();
                        this._qrRetryCount = 0;
                        this.status = 'DISCONNECTED';
                        this.qrCode = null;
                        this._qrExpiresAt = null;
                        this.statusDetail = null;
                        this.lastError = 'QR code expired before scanning. Click "Generate QR Code" for a fresh QR.';
                        this.broadcastStatus();
                        return;
                    }

                    if (this._qrRetryCount < 2) {
                        this._qrRetryCount++;
                        this._safeCloseSocket();
                        this._clearAuthDirSafely();
                        this.status = 'CONNECTING';
                        this.qrCode = null;
                        this.lastError = null;
                        this.statusDetail = `Refreshing WhatsApp connection (${this._qrRetryCount}/2)...`;
                        this.broadcastStatus();
                        this._reconnectTimer = setTimeout(() => {
                            if (myGen !== this._connectionGen) return;
                            this.connect(true, {
                                forceVersionRefresh: is405,
                                statusDetail: `Refreshing WhatsApp connection (${this._qrRetryCount}/2)...`
                            });
                        }, 1500);
                        return;
                    }

                    // All QR retries exhausted -> stop cleanly with exact plain-English diagnostic error
                    this._safeCloseSocket();
                    this._clearAuthDirSafely();
                    this._qrRetryCount = 0;
                    this.status = 'DISCONNECTED';
                    this.qrCode = null;
                    this.statusDetail = null;
                    const errCodeLabel = statusCode || errorReason || 'Network Error';
                    this.lastError = `Unable to generate WhatsApp QR (${errCodeLabel}${errMsg ? `: ${errMsg}` : ''}). Check internet/firewall and click "Reset Session & Fresh QR".`;
                    this.broadcastStatus();
                    return;
                }

                // Linked session dropped transiently: preserve creds and reconnect with backoff
                this.status = 'DISCONNECTED';
                this.qrCode = null;
                this.statusDetail = null;
                if (statusCode === 405 || errorReason === '405') {
                    this._reconnectAttempts405 = (this._reconnectAttempts405 || 0) + 1;
                    if (this._lastTriedVersion?.[2]) {
                        this._rejectedWaRevs.add(Number(this._lastTriedVersion[2]));
                    }
                    try {
                        this._saveWaVersionState({ version: null });
                        if (fs.existsSync(this.authDir)) {
                            for (const f of fs.readdirSync(this.authDir)) {
                                if (f.startsWith('session-') && f.endsWith('.json')) {
                                    fs.unlinkSync(path.join(this.authDir, f));
                                }
                            }
                        }
                    } catch {}
                    const delay = Math.min(3000 * Math.max(1, this._reconnectAttempts405), 15000);
                    this.lastError = 'Reconnecting WhatsApp session (405)...';
                    this.broadcastStatus();
                    this._reconnectTimer = setTimeout(() => {
                        if (myGen !== this._connectionGen) return;
                        this.connect(true, { forceVersionRefresh: true });
                    }, delay);
                } else {
                    this._reconnectAttempts405 = 0;
                    this.lastError = errMsg ? `Reconnecting to WhatsApp (${errMsg})...` : 'Reconnecting to WhatsApp...';
                    this.broadcastStatus();
                    this._reconnectTimer = setTimeout(() => {
                        if (myGen !== this._connectionGen) return;
                        this.connect(true);
                    }, 2000);
                }
            } else if (connection === 'open') {
                this._clearConnectionTimers();
                this._qrRetryCount = 0;
                this._reconnectAttempts405 = 0;

                const resolvedPhone = this._normalizeBareId(this.sock?.user?.id) || this.ownPhone;
                const resolvedLid = this._normalizeBareId(this.sock?.user?.lid || this.sock?.authState?.creds?.me?.lid) || this.ownLid;
                const sockUser = this.sock?.user || null;

                // Enforce strict One Email <-> One WhatsApp Number Policy BEFORE accepting messages
                let policyResolve;
                this._policyCheckingPromise = new Promise(r => { policyResolve = r; });
                try {
                    const policyResult = await this._checkPhoneBindingPolicy(resolvedPhone);
                    if (myGen !== this._connectionGen) {
                        policyResolve();
                        this._policyCheckingPromise = null;
                        return;
                    }
                    if (!policyResult.allowed) {
                        const conflictMsg = policyResult.reason || 'This WhatsApp number is already linked to another email account.';
                        console.warn(`[WA-POLICY] Blocking connection for phone ${resolvedPhone}: ${conflictMsg}`);
                        this._logConnection(`Policy blocked phone ${resolvedPhone}: ${conflictMsg}`);
                        this._connectionGen++;
                        try {
                            if (this.sock) {
                                await Promise.race([
                                    this.sock.logout(),
                                    new Promise(r => setTimeout(r, 1500))
                                ]);
                            }
                        } catch {}
                        this._safeCloseSocket();
                        this._clearAuthDirSafely();
                        this.status = 'DISCONNECTED';
                        this.qrCode = null;
                        this.user = null;
                        this.ownPhone = null;
                        this.ownLid = null;
                        this.statusDetail = null;
                        this.lastError = conflictMsg;
                        this.broadcastStatus();
                        policyResolve();
                        this._policyCheckingPromise = null;
                        return;
                    }
                } catch (policyErr) {
                    console.warn('[WA-POLICY] Policy check skipped due to error:', policyErr?.message || policyErr);
                }
                if (policyResolve) policyResolve();
                this._policyCheckingPromise = null;

                if (myGen !== this._connectionGen) return;

                this.statusDetail = null;
                console.log('WhatsApp connected successfully!');
                this._logConnection('Connected successfully (open)');
                this.status = 'CONNECTED';
                this.qrCode = null;
                this.lastError = null;
                this.user = sockUser;
                // Store own phone & LID so self-chat ("Message Yourself") is recognized while customer LIDs are never mis-attributed
                if (sockUser?.id || sockUser?.lid || this.sock?.authState?.creds?.me?.lid) {
                    this.ownPhone = resolvedPhone;
                    this.ownLid = resolvedLid;
                    console.log(`[WA] Own identity stored: phone=${this.ownPhone}, lid=${this.ownLid}`);
                    if (this.ownPhone) {
                        this._claimPhoneBinding(this.ownPhone);
                    }
                    this._recordConnectHistory(
                        this.ownPhone,
                        sockUser?.name || this.sock?.authState?.creds?.me?.name || null,
                        'CONNECTED'
                    );
                    // Clean up any corrupted LID map entries that point to our own number
                    // (except for our own LID which is legitimate)
                    const ownLid = this.ownLid;
                    let cleaned = 0;
                    for (const [lid, phone] of this.lidToPhone.entries()) {
                        if (this.ownPhone && phone === this.ownPhone && lid !== (ownLid + '@lid') && lid !== sockUser?.lid) {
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
                this._flushPendingExpiryNotices().catch(() => {});
                this._retryUnsentPaymentLinks().catch((err) => {
                    console.error('[WA-PAY] Unsent payment retry failed:', err?.message || err);
                });
                this._hasReceivedMsgInCurrentConn = false;
                this._markedCurrentRevGood = 0;
                this._startConnectionWatchdogs(myGen);
                this._warmCheckoutBannerMedia().catch(() => {});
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
            if (myGen !== this._connectionGen) return;
            if (this.isPaused) return;
            const isNotify = m.type === 'notify';
            const isRecentAppend = m.type === 'append';
            if (!isNotify && !isRecentAppend) return;
            for (const msg of m.messages) {
                if (!msg.message) continue;
                const remoteJid = msg.key?.remoteJid;
                if (remoteJid && (remoteJid.endsWith('@g.us') || remoteJid === 'status@broadcast' || remoteJid.endsWith('@newsletter'))) {
                    continue;
                }
                if (isRecentAppend) {
                    // Safe offline catchup: only replay unprocessed messages sent within the last 5 minutes (300s)
                    const rawTs = this._toNumericLong(msg.messageTimestamp);
                    const msgTsSec = rawTs > 1e12 ? Math.floor(rawTs / 1000) : rawTs;
                    const nowSec = Math.floor(Date.now() / 1000);
                    if (!msgTsSec || (nowSec - msgTsSec) > 300) {
                        continue;
                    }
                    if (msg.key?.id && this.processedMessages.has(msg.key.id)) {
                        continue;
                    }
                }
                const isSelfChat = this._isSelfChatJid(remoteJid);
                if (msg.key.fromMe) {
                    if (msg.message?.pollCreationMessage) {
                        this.pollMessages.set(msg.key.id, msg);
                    }
                    // Allow "Message Yourself" (self-chat) unless this message was generated by the bot itself
                    if (!isSelfChat) continue;
                    if (msg.key?.id && this.botSentMessageIds.has(msg.key.id)) {
                        continue;
                    }
                }
                this._hasReceivedMsgInCurrentConn = true;
                this._markCurrentWaVersionAsGood(myGen);
                await this.handleMessage(msg);
            }
        });

        this.sock.ev.on('messages.update', async (events) => {
            if (myGen !== this._connectionGen) return;
            if (this.isPaused) return;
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

                                if (!this._recentPollVotes) this._recentPollVotes = new Map();
                                const voteDedupeKey = `${key.id}::${selectedOption}`;
                                const nowTs = Date.now();
                                const lastVotedAt = this._recentPollVotes.get(voteDedupeKey) || 0;
                                if (nowTs - lastVotedAt < 12000) {
                                    console.log(`[WA-DEBUG] Ignoring duplicate poll update event for ${voteDedupeKey}`);
                                    continue;
                                }
                                this._recentPollVotes.set(voteDedupeKey, nowTs);
                                if (this._recentPollVotes.size > 200) {
                                    for (const [k, ts] of this._recentPollVotes.entries()) {
                                        if (nowTs - ts > 60000) this._recentPollVotes.delete(k);
                                    }
                                }

                                // Use robust isSameSender matching instead of fragile includes()
                                const allConfiguring = Array.from(this.jobs.values()).filter(j => 
                                    (j.status === 'CONFIGURING' || j.status === 'WAITING_FILES' || j.status === 'READY' || j.status === 'APPEND_CONFIRMATION' || j.status === 'APPEND_WAITING') && 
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

        this.sock.ev.on('presence.update', ({ id, presences }) => {
            if (myGen !== this._connectionGen) return;
            try {
                for (const [participant, p] of Object.entries(presences || {})) {
                    const state = p?.lastKnownPresence;
                    if (state) {
                        this._handlePresenceUpdateForSender(participant || id, state);
                    }
                }
            } catch {}
        });
        } catch (error) {
            if (myGen !== this._connectionGen) return;
            this._clearConnectionTimers();
            this._safeCloseSocket();
            console.error('Failed to connect WhatsApp:', error);
            this._logConnection(`connect() threw: ${error?.message || error}`);
            try { fs.writeFileSync(path.join(os.tmpdir(), 'whatsapp-debug.txt'), 'Error: ' + error.message + '\n' + error.stack); } catch {}
            this.status = 'DISCONNECTED';
            this.qrCode = null;
            this.statusDetail = null;
            this.lastError = error?.message || 'Failed to connect to WhatsApp';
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
            if (Array.isArray(job?.bundledFiles)) {
                for (const bf of job.bundledFiles) {
                    if (bf?.filePath) active.add(this._normalizePath(bf.filePath));
                }
            }
            if (Array.isArray(job?.pendingBundledFiles)) {
                for (const bf of job.pendingBundledFiles) {
                    if (bf?.filePath) active.add(this._normalizePath(bf.filePath));
                }
            }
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
        if (Array.isArray(job.bundledFiles)) {
            for (const bf of job.bundledFiles) {
                if (bf?.filePath && !activePaths.has(this._normalizePath(bf.filePath))) {
                    this._safeUnlink(bf.filePath, reason ? `${reason} bundle` : 'bundle');
                }
            }
        }
        if (Array.isArray(job.pendingBundledFiles)) {
            for (const bf of job.pendingBundledFiles) {
                if (bf?.filePath && !activePaths.has(this._normalizePath(bf.filePath))) {
                    this._safeUnlink(bf.filePath, reason ? `${reason} pending bundle` : 'pending bundle');
                }
            }
        }
        delete job.pendingAppendPath;
        delete job.pendingBundledFiles;
    }

    _pruneJobsInMemory() {
        const now = Date.now();
        let changed = false;
        const printedJobs = [];

        for (const [id, job] of Array.from(this.jobs.entries())) {
            const lastActivity = job.updatedAt || job.timestamp || 0;

            if (job.status === 'CANCELLED') {
                const cancelledAt = job.cancelledAt || lastActivity;
                if (job._pendingExpiryNotice && !job._expiryNotified && now - cancelledAt < 12 * 60 * 60 * 1000) {
                    continue;
                }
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
                (job.status === 'DOWNLOADING' || job.status === 'CONFIGURING') &&
                now - lastActivity > ABORTED_IDLE_MS
            ) {
                console.log(`[WA-CLEANUP] Expiring idle ${job.status} job ${id}`);
                const shouldNotify = Boolean(job._trackMidChatExpiry) && (now - lastActivity < 24 * 60 * 60 * 1000);
                this._markOrderExpiredAndClean(job, id, {
                    reason: 'idle_45m',
                    notifyCustomer: shouldNotify,
                    now
                });
                if (!shouldNotify) {
                    this.jobs.delete(id);
                }
                changed = true;
                continue;
            }

            if (
                (job.status === 'WAITING_FILES' || job.status === 'APPEND_WAITING' || job.status === 'APPEND_CONFIRMATION') &&
                !job.isDownloading &&
                !this._hasOtherDownloadingBatchForJob(id) &&
                now - lastActivity > UNPAID_ORDER_EXPIRY_MS
            ) {
                if (this._isLocallyPaid(job) && (job.status === 'APPEND_WAITING' || job.status === 'APPEND_CONFIRMATION')) {
                    // Preserve original paid/printed job; discard stale unvoted append staging after 2h
                    if (job.pendingAppendPath) this._safeUnlink(job.pendingAppendPath, '2h stale append');
                    delete job.pendingAppendPath;
                    delete job.pendingPagesCount;
                    delete job.pendingFilesCount;
                    delete job.pendingOriginalFileNames;
                    job.status = job._preAppendStatus || 'PAID';
                    delete job._preAppendStatus;
                    changed = true;
                    continue;
                }
                console.log(`[WA-CLEANUP] Expiring 2h idle ${job.status} job ${id}`);
                const reason = job.paymentLinkSentAt ? 'payment' : 'idle_2h';
                const shouldNotify = Boolean(job._trackMidChatExpiry || job._trackUnpaidExpiry) && (now - lastActivity < 24 * 60 * 60 * 1000);
                this._markOrderExpiredAndClean(job, id, {
                    reason,
                    notifyCustomer: shouldNotify,
                    now
                });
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
        const now = Date.now();
        for (const [id, job] of Array.from(this.jobs.entries())) {
            if (
                job?._trackUnpaidExpiry
                && job.paymentLinkSentAt
                && !this._isLocallyPaid(job)
                && job.status !== 'CANCELLED'
                && (job.status === 'READY' || job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING')
                && (now - job.paymentLinkSentAt >= UNPAID_ORDER_EXPIRY_MS)
            ) {
                this._expireUnpaidJob(id).catch(() => {});
            }
        }
        const changed = this._pruneJobsInMemory();
        if (changed) {
            this.saveJobs();
            this.broadcastJobs();
        }
        if (Date.now() - this._lastOrphanSweepAt >= 15 * 60 * 1000) {
            this.sweepOrphanFiles();
        }
        if (Date.now() - (this._lastPaidSyncAt || 0) >= 20 * 1000) {
            this._syncPaidStatusesFromSupabase().catch(() => {});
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
            if (!this.jobsFilePath) return;
            const data = this._readJsonWithBackup(this.jobsFilePath);
            if (data) {
                let cleanedStaleDownloads = false;
                let cleanedStalePrinting = false;
                for (const [k, v] of Object.entries(data)) {
                    // Clean up interrupted downloads from a previous closed/crashed session, while NEVER dropping already-paid orders
                    if (v && (v.status === 'DOWNLOADING' || (v.isDownloading && (!v.filePath || !fs.existsSync(v.filePath))))) {
                        if (!v.filePath || !fs.existsSync(v.filePath)) {
                            if (this._isLocallyPaid(v) || v.status === 'PAID') {
                                v.isDownloading = false;
                                v.downloadError = 'Download was interrupted when the desktop app closed. Ask customer to resend unlocked file without repaying.';
                                cleanedStaleDownloads = true;
                            } else {
                                cleanedStaleDownloads = true;
                                continue;
                            }
                        } else {
                            v.isDownloading = false;
                        }
                    }
                    // No previous session print subprocess can still be alive on startup; restore stale PRINTING jobs cleanly
                    if (v && v.status === 'PRINTING') {
                        v.status = v.printedAt ? 'COMPLETED' : 'PAID';
                        v.updatedAt = Date.now();
                        cleanedStalePrinting = true;
                    }
                    this.jobs.set(k, v);
                }
                console.log(`[WA] Loaded ${this.jobs.size} WA jobs from disk`);
                if (this._pruneJobsInMemory() || cleanedStaleDownloads || cleanedStalePrinting) {
                    this.saveJobs();
                }
            }
        } catch(e) {
            console.error('[WA] Failed to load jobs:', e.message);
        }
    }

    saveJobs() {
        try {
            if (!this.jobsFilePath) return;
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

    markJobPending(jobId) {
        if (this.jobs.has(jobId)) {
            const job = this.jobs.get(jobId);
            if (job.status === 'PRINTING') {
                job.status = job.printedAt ? 'COMPLETED' : 'PAID';
                job.updatedAt = Date.now();
                this.broadcastJobs();
            }
        }
    }

    markJobPrinted(jobId) {
        if (this.jobs.has(jobId)) {
            const job = this.jobs.get(jobId);
            const now = Date.now();
            this._clearUnpaidExpiryTimer(jobId);
            job.paidAt = job.paidAt || now;
            if (job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING') {
                job._preAppendStatus = 'COMPLETED';
            } else {
                job.status = 'COMPLETED';
            }
            job.printedAt = now;
            job.updatedAt = now;
            this._recordJobInSharedFilesHistory(job);
            this.broadcastJobs();
        }
    }

    _isPrintedJob(job) {
        if (!job) return false;
        return job.status === 'COMPLETED'
            || job.status === 'PRINTED'
            || job._preAppendStatus === 'COMPLETED'
            || job._preAppendStatus === 'PRINTED';
    }

    removeJob(jobId, { onlyIfPrinted = false, onlyIfFinished = false, cancelOnly = false } = {}) {
        const job = this.jobs.get(jobId);
        if (!job) return { success: false, removed: false };

        if (onlyIfPrinted && !this._isPrintedJob(job)) {
            return { success: false, removed: false, blockedUnprinted: true, error: 'Only printed jobs can be deleted.' };
        }

        const isFinished = this._isPrintedJob(job) || job.status === 'CANCELLED';
        if (onlyIfFinished && !isFinished) {
            return { success: false, removed: false, skippedActive: true };
        }

        // Abort any active WhatsApp media download belonging to this job
        this._abortBatchesForSenderOrJob(job.senderJid, jobId);

        if (cancelOnly && !isFinished) {
            const now = Date.now();
            job.status = 'CANCELLED';
            job.cancelledAt = now;
            job.updatedAt = now;
            this._recordJobInSharedFilesHistory(job);
            this.broadcastJobs();
            return { success: true, cancelled: true };
        }

        this._clearUnpaidExpiryTimer(jobId);
        this._clearMergeNotifyTimer(jobId);
        this._deleteJobFiles(job, jobId, 'removed');
        this._deleteUnpaidSupabaseJobAsync(jobId);
        this.jobs.delete(jobId);
        this.broadcastJobs();
        return { success: true, removed: true };
    }

    // ── WhatsApp Connect Number History (per Login ID) ─────────────────────────

    _getConnectHistoryKey(explicitLoginId = null) {
        const key = String(explicitLoginId || this.shopConfig?.ownerId || this.shopConfig?.shopId || '').trim();
        return key || 'local';
    }

    _ensureHistoryBucket(bucketKey) {
        if (!this.connectHistoryStore || typeof this.connectHistoryStore !== 'object') {
            this.connectHistoryStore = { byLogin: {} };
        }
        if (!this.connectHistoryStore.byLogin || typeof this.connectHistoryStore.byLogin !== 'object') {
            this.connectHistoryStore.byLogin = {};
        }
        if (!this.connectHistoryStore.byLogin[bucketKey]) {
            this.connectHistoryStore.byLogin[bucketKey] = { entries: [], deletedPhones: {} };
        }
        const b = this.connectHistoryStore.byLogin[bucketKey];
        if (!Array.isArray(b.entries)) b.entries = [];
        if (!b.deletedPhones || typeof b.deletedPhones !== 'object') b.deletedPhones = {};
        return b;
    }

    _migrateHistoryBucketIfNeeded(fromKey, toKey) {
        if (!fromKey || !toKey || fromKey === toKey) return;
        const store = this.connectHistoryStore?.byLogin;
        if (!store || !store[fromKey]) return;
        const src = this._ensureHistoryBucket(fromKey);
        const dst = this._ensureHistoryBucket(toKey);
        const byPhone = new Map(dst.entries.map(e => [String(e.id), e]));
        for (const entry of src.entries) {
            if (!entry?.id) continue;
            const existing = byPhone.get(String(entry.id));
            if (!existing) {
                byPhone.set(String(entry.id), { ...entry, loginId: toKey });
            } else {
                byPhone.set(String(entry.id), {
                    ...existing,
                    loginId: toKey,
                    firstConnectedAt: Math.min(existing.firstConnectedAt || Infinity, entry.firstConnectedAt || Infinity),
                    lastConnectedAt: Math.max(existing.lastConnectedAt || 0, entry.lastConnectedAt || 0),
                    lastDisconnectedAt: Math.max(existing.lastDisconnectedAt || 0, entry.lastDisconnectedAt || 0) || null,
                    connectionCount: Math.max(existing.connectionCount || 1, entry.connectionCount || 1),
                    displayName: existing.displayName || entry.displayName || null,
                    userEmail: existing.userEmail || entry.userEmail || null,
                    shopId: existing.shopId || entry.shopId || null,
                });
            }
        }
        for (const [phone, ts] of Object.entries(src.deletedPhones || {})) {
            dst.deletedPhones[phone] = Math.max(dst.deletedPhones[phone] || 0, Number(ts) || 0);
        }
        dst.entries = Array.from(byPhone.values());
        delete store[fromKey];
        this.saveConnectHistory();
    }

    loadConnectHistory() {
        try {
            if (!this.connectHistoryPath) return;
            const data = this._readJsonWithBackup(this.connectHistoryPath);
            if (data && typeof data === 'object') {
                this.connectHistoryStore = { byLogin: data.byLogin && typeof data.byLogin === 'object' ? data.byLogin : {} };
            }
        } catch (e) {
            console.error('[WA] Failed to load connect history:', e.message);
        }
    }

    saveConnectHistory() {
        try {
            if (!this.connectHistoryPath) return;
            this._writeJsonAtomic(this.connectHistoryPath, this.connectHistoryStore);
        } catch (e) {
            console.error('[WA] Failed to save connect history:', e.message);
        }
    }

    _recordConnectHistory(phone, displayName = null, status = 'CONNECTED', { onlyIfMissingAndNotDeleted = false, skipCountIncrement = false } = {}) {
        const digits = String(phone || '').replace(/\D/g, '');
        if (!digits) return;
        const bucketKey = this._getConnectHistoryKey();
        const bucket = this._ensureHistoryBucket(bucketKey);

        if (onlyIfMissingAndNotDeleted && bucket.deletedPhones[digits]) {
            return;
        }

        const now = Date.now();
        const idx = bucket.entries.findIndex(e => String(e.id) === digits);
        const existing = idx >= 0 ? bucket.entries[idx] : null;
        if (onlyIfMissingAndNotDeleted && existing) {
            return;
        }

        const effectiveStatus = (this.isPaused && status === 'CONNECTED') ? 'PAUSED' : status;
        const shouldBumpCount = !skipCountIncrement && (
            !existing || existing.status === 'DISCONNECTED' || existing.status === 'REMOVED'
        );

        const nextEntry = {
            id: digits,
            phoneNumber: `+${digits}`,
            displayName: displayName || existing?.displayName || null,
            loginId: bucketKey,
            userEmail: this.shopConfig?.userEmail || existing?.userEmail || null,
            shopId: this.shopConfig?.shopId || existing?.shopId || null,
            firstConnectedAt: existing?.firstConnectedAt || now,
            lastConnectedAt: now,
            lastDisconnectedAt: null,
            connectionCount: existing ? (shouldBumpCount ? (existing.connectionCount || 1) + 1 : (existing.connectionCount || 1)) : 1,
            status: effectiveStatus
        };

        if (idx >= 0) {
            bucket.entries[idx] = nextEntry;
        } else {
            bucket.entries.unshift(nextEntry);
        }

        // Record was newly connected after any prior deletion
        if (bucket.deletedPhones[digits] && now > bucket.deletedPhones[digits]) {
            delete bucket.deletedPhones[digits];
        }

        this.saveConnectHistory();
        this.broadcastConnectHistory();
    }

    _updateCurrentConnectHistoryStatus(nextStatus, phoneOverride = null) {
        const rawPhone = phoneOverride || this.ownPhone || this._normalizeBareId(this.user?.id);
        const digits = String(rawPhone || '').replace(/\D/g, '');
        if (!digits) return;

        const bucketKey = this._getConnectHistoryKey();
        const bucket = this._ensureHistoryBucket(bucketKey);
        const idx = bucket.entries.findIndex(e => String(e.id) === digits);
        if (idx < 0) return;

        const now = Date.now();
        const entry = bucket.entries[idx];
        bucket.entries[idx] = {
            ...entry,
            status: nextStatus,
            ...(nextStatus === 'DISCONNECTED' || nextStatus === 'REMOVED' ? { lastDisconnectedAt: now } : {}),
            ...(nextStatus === 'CONNECTED' ? { lastConnectedAt: now, lastDisconnectedAt: null } : {}),
        };
        this.saveConnectHistory();
        this.broadcastConnectHistory();
    }

    getConnectHistoryState(explicitLoginId = null) {
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureHistoryBucket(bucketKey);
        const currentDigits = String(this.ownPhone || this._normalizeBareId(this.user?.id) || '').replace(/\D/g, '');

        const sorted = [...bucket.entries].map(entry => {
            if (currentDigits && String(entry.id) === currentDigits && this.status === 'CONNECTED') {
                return { ...entry, status: this.isPaused ? 'PAUSED' : 'CONNECTED' };
            }
            if (entry.status === 'CONNECTED' || entry.status === 'PAUSED') {
                return { ...entry, status: 'DISCONNECTED' };
            }
            return entry;
        }).sort((a, b) => (b.lastConnectedAt || 0) - (a.lastConnectedAt || 0));

        return {
            loginId: bucketKey,
            entries: sorted,
            deletedPhones: { ...bucket.deletedPhones }
        };
    }

    getConnectHistory(explicitLoginId = null) {
        return this.getConnectHistoryState(explicitLoginId).entries;
    }

    deleteConnectHistoryEntry(entryId, explicitLoginId = null) {
        const digits = String(entryId || '').replace(/\D/g, '') || String(entryId || '').trim();
        if (!digits) return this.getConnectHistoryState(explicitLoginId);

        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureHistoryBucket(bucketKey);
        bucket.entries = bucket.entries.filter(e => String(e.id) !== digits && String(e.phoneNumber) !== String(entryId));
        bucket.deletedPhones[digits] = Date.now();
        this.saveConnectHistory();
        this.broadcastConnectHistory();
        return this.getConnectHistoryState(explicitLoginId);
    }

    clearConnectHistory(explicitLoginId = null) {
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureHistoryBucket(bucketKey);
        const now = Date.now();
        for (const entry of bucket.entries) {
            if (entry?.id) bucket.deletedPhones[String(entry.id)] = now;
        }
        bucket.entries = [];
        this.saveConnectHistory();
        this.broadcastConnectHistory();
        return this.getConnectHistoryState(explicitLoginId);
    }

    mergeRemoteConnectHistory(remoteState, explicitLoginId = null) {
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureHistoryBucket(bucketKey);
        if (!remoteState || typeof remoteState !== 'object') {
            return this.getConnectHistoryState(explicitLoginId);
        }

        const remoteEntries = Array.isArray(remoteState.entries) ? remoteState.entries : [];
        const remoteDeleted = remoteState.deletedPhones && typeof remoteState.deletedPhones === 'object' ? remoteState.deletedPhones : {};

        for (const [phone, ts] of Object.entries(remoteDeleted)) {
            bucket.deletedPhones[phone] = Math.max(bucket.deletedPhones[phone] || 0, Number(ts) || 0);
        }

        const merged = new Map();
        for (const e of [...bucket.entries, ...remoteEntries]) {
            const id = String(e?.id || String(e?.phoneNumber || '').replace(/\D/g, ''));
            if (!id) continue;
            const deletedAt = bucket.deletedPhones[id] || 0;
            if (deletedAt && (e.lastConnectedAt || 0) <= deletedAt) continue;

            const prev = merged.get(id);
            if (!prev) {
                merged.set(id, { ...e, id, loginId: bucketKey });
            } else {
                const newer = (e.lastConnectedAt || 0) >= (prev.lastConnectedAt || 0) ? e : prev;
                merged.set(id, {
                    ...newer,
                    id,
                    loginId: bucketKey,
                    firstConnectedAt: Math.min(prev.firstConnectedAt || Infinity, e.firstConnectedAt || Infinity),
                    lastConnectedAt: Math.max(prev.lastConnectedAt || 0, e.lastConnectedAt || 0),
                    connectionCount: Math.max(prev.connectionCount || 1, e.connectionCount || 1),
                    displayName: newer.displayName || prev.displayName || e.displayName || null,
                    userEmail: newer.userEmail || prev.userEmail || e.userEmail || null,
                    shopId: newer.shopId || prev.shopId || e.shopId || null,
                });
            }
        }

        bucket.entries = Array.from(merged.values());
        this.saveConnectHistory();
        this.broadcastConnectHistory();
        return this.getConnectHistoryState(explicitLoginId);
    }

    broadcastConnectHistory() {
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-connect-history-update', this.getConnectHistoryState());
        }
    }

    // ── WhatsApp Shared Files History (per Login ID, Printed-Only Deletion) ──

    _appendUniqueFileNames(existingList = [], newNames = []) {
        const out = [];
        const seen = new Set();
        for (const item of [...(Array.isArray(existingList) ? existingList : []), ...(Array.isArray(newNames) ? newNames : [])]) {
            const clean = String(item || '').trim();
            if (!clean) continue;
            const key = clean.toLowerCase();
            if (seen.has(key)) continue;
            seen.add(key);
            out.push(clean);
        }
        return out;
    }

    _ensureSharedFilesBucket(bucketKey) {
        if (!this.sharedFilesHistoryStore || typeof this.sharedFilesHistoryStore !== 'object') {
            this.sharedFilesHistoryStore = { byLogin: {} };
        }
        if (!this.sharedFilesHistoryStore.byLogin || typeof this.sharedFilesHistoryStore.byLogin !== 'object') {
            this.sharedFilesHistoryStore.byLogin = {};
        }
        if (!this.sharedFilesHistoryStore.byLogin[bucketKey]) {
            this.sharedFilesHistoryStore.byLogin[bucketKey] = { entries: [], deletedIds: {} };
        }
        const b = this.sharedFilesHistoryStore.byLogin[bucketKey];
        if (!Array.isArray(b.entries)) b.entries = [];
        if (!b.deletedIds || typeof b.deletedIds !== 'object') b.deletedIds = {};
        return b;
    }

    _migrateSharedFilesBucketIfNeeded(fromKey, toKey) {
        if (!fromKey || !toKey || fromKey === toKey) return;
        const store = this.sharedFilesHistoryStore?.byLogin;
        if (!store || !store[fromKey]) return;
        const src = this._ensureSharedFilesBucket(fromKey);
        const dst = this._ensureSharedFilesBucket(toKey);
        const byId = new Map(dst.entries.map(e => [String(e.id), e]));
        for (const entry of src.entries) {
            if (!entry?.id) continue;
            const prev = byId.get(String(entry.id));
            if (!prev) {
                byId.set(String(entry.id), { ...entry, loginId: toKey });
            } else {
                const newer = (entry.updatedAt || 0) >= (prev.updatedAt || 0) ? entry : prev;
                byId.set(String(entry.id), {
                    ...newer,
                    loginId: toKey,
                    originalFileNames: this._appendUniqueFileNames(prev.originalFileNames, entry.originalFileNames),
                    sharedAt: Math.min(prev.sharedAt || Infinity, entry.sharedAt || Infinity),
                    updatedAt: Math.max(prev.updatedAt || 0, entry.updatedAt || 0),
                    paidAt: Math.max(prev.paidAt || 0, entry.paidAt || 0) || null,
                    printedAt: Math.max(prev.printedAt || 0, entry.printedAt || 0) || null,
                });
            }
        }
        for (const [id, ts] of Object.entries(src.deletedIds || {})) {
            dst.deletedIds[id] = Math.max(dst.deletedIds[id] || 0, Number(ts) || 0);
        }
        dst.entries = Array.from(byId.values());
        delete store[fromKey];
        this.saveSharedFilesHistory();
    }

    loadSharedFilesHistory() {
        try {
            if (!this.sharedFilesHistoryPath) return;
            const data = this._readJsonWithBackup(this.sharedFilesHistoryPath);
            if (data && typeof data === 'object') {
                this.sharedFilesHistoryStore = { byLogin: data.byLogin && typeof data.byLogin === 'object' ? data.byLogin : {} };
            }
        } catch (e) {
            console.error('[WA] Failed to load shared files history:', e.message);
        }
    }

    saveSharedFilesHistory() {
        try {
            if (!this.sharedFilesHistoryPath) return;
            this._writeJsonAtomic(this.sharedFilesHistoryPath, this.sharedFilesHistoryStore);
        } catch (e) {
            console.error('[WA] Failed to save shared files history:', e.message);
        }
    }

    _deriveSharedHistoryOrderStatus(job, prevEntry = null) {
        if (this._isPrintedJob(job) || prevEntry?.orderStatus === 'PRINTED') return 'PRINTED';
        if (this._isLocallyPaid(job) || prevEntry?.paymentStatus === 'paid') return 'PAID';
        if (job?.status === 'CANCELLED') {
            return job.expiredReason ? 'EXPIRED' : 'CANCELLED';
        }
        if (job?.status === 'READY' || job?.paymentLinkSentAt) return 'READY';
        return 'CONFIGURING';
    }

    _recordJobInSharedFilesHistory(job, { silent = false } = {}) {
        if (!job?.id) return;
        const bucketKey = this._getConnectHistoryKey();
        const bucket = this._ensureSharedFilesBucket(bucketKey);
        const now = Date.now();
        const id = String(job.id);
        const activityTs = job.updatedAt || job.timestamp || now;
        const deletedAt = bucket.deletedIds[id] || 0;
        if (deletedAt && activityTs <= deletedAt) return;

        const idx = bucket.entries.findIndex(e => String(e.id) === id);
        const prev = idx >= 0 ? bucket.entries[idx] : null;

        const isPrinted = this._isPrintedJob(job) || prev?.orderStatus === 'PRINTED';
        const isPaid = isPrinted || this._isLocallyPaid(job) || prev?.paymentStatus === 'paid';
        const orderStatus = this._deriveSharedHistoryOrderStatus(job, prev);
        const connectedPhone = this._getOwnPhone()
            || (this.user?.id ? this._normalizeBareId(this.user.id) : null)
            || prev?.connectedPhone
            || null;

        const names = this._appendUniqueFileNames(
            prev?.originalFileNames || [],
            Array.isArray(job.originalFileNames) && job.originalFileNames.length > 0
                ? job.originalFileNames
                : (job.fileName ? [job.fileName] : [])
        );

        const nextEntry = {
            id,
            loginId: bucketKey,
            shopId: this.shopConfig?.shopId || prev?.shopId || null,
            connectedPhone,
            customerName: job.sender || prev?.customerName || 'Customer',
            customerPhone: (job.phoneNumber && job.phoneNumber !== 'Resolving...')
                ? job.phoneNumber
                : (prev?.customerPhone || job.phoneNumber || ''),
            fileName: job.fileName || prev?.fileName || 'Document.pdf',
            originalFileNames: names,
            filesCount: Math.max(1, Number(job._mergedFilesCount || job.filesCount || names.length || prev?.filesCount || 1)),
            totalPages: Math.max(0, Number(job.totalPages ?? prev?.totalPages ?? 0)),
            totalBytes: Math.max(0, Number(job.totalBytes ?? prev?.totalBytes ?? 0)),
            totalCost: Number(job.totalCost ?? prev?.totalCost ?? 0),
            shopOrderNumber: job.shopOrderNumber || this.jobOrderNumbers?.get(id) || prev?.shopOrderNumber || null,
            paymentStatus: isPaid ? 'paid' : 'pending',
            orderStatus,
            expiredReason: orderStatus === 'EXPIRED' ? (job.expiredReason || prev?.expiredReason || 'expired') : null,
            sharedAt: Math.min(prev?.sharedAt || Infinity, job.timestamp || now),
            updatedAt: now,
            paidAt: isPaid ? (job.paidAt || prev?.paidAt || now) : null,
            printedAt: isPrinted ? (job.printedAt || prev?.printedAt || now) : null,
            expiredAt: (orderStatus === 'EXPIRED' || orderStatus === 'CANCELLED')
                ? (job.cancelledAt || prev?.expiredAt || now)
                : null,
        };

        if (idx >= 0) {
            bucket.entries[idx] = nextEntry;
        } else {
            bucket.entries.unshift(nextEntry);
        }

        // Keep newest 500 items capped (pruning oldest PRINTED/EXPIRED first so active/unprinted are never lost)
        if (bucket.entries.length > 500) {
            bucket.entries.sort((a, b) => (b.updatedAt || b.sharedAt || 0) - (a.updatedAt || a.sharedAt || 0));
            bucket.entries = bucket.entries.slice(0, 500);
        }

        if (!silent) {
            this.saveSharedFilesHistory();
            this.broadcastSharedFilesHistory();
        }
    }

    _syncCurrentJobsToSharedFilesHistory() {
        if (!this.jobs || this.jobs.size === 0) return;
        for (const job of this.jobs.values()) {
            this._recordJobInSharedFilesHistory(job, { silent: true });
        }
        this.saveSharedFilesHistory();
    }

    getSharedFilesHistoryState(explicitLoginId = null) {
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureSharedFilesBucket(bucketKey);
        const entries = [...bucket.entries].sort(
            (a, b) => (b.sharedAt || b.updatedAt || 0) - (a.sharedAt || a.updatedAt || 0)
        );
        return {
            loginId: bucketKey,
            shopId: this.shopConfig?.shopId || null,
            entries,
            deletedIds: { ...bucket.deletedIds },
        };
    }

    deleteSharedFileHistoryEntry(entryId, explicitLoginId = null) {
        const id = String(entryId || '').trim();
        if (!id) return { success: false, ...this.getSharedFilesHistoryState(explicitLoginId) };
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureSharedFilesBucket(bucketKey);
        const existing = bucket.entries.find(e => String(e.id) === id);
        if (!existing) {
            return { success: false, ...this.getSharedFilesHistoryState(explicitLoginId) };
        }
        if (String(existing.orderStatus || '').toUpperCase() !== 'PRINTED') {
            return {
                success: false,
                blockedUnprinted: true,
                error: 'Only printed files can be deleted from history.',
                ...this.getSharedFilesHistoryState(explicitLoginId),
            };
        }
        bucket.entries = bucket.entries.filter(e => String(e.id) !== id);
        bucket.deletedIds[id] = Date.now();
        this.saveSharedFilesHistory();
        this.broadcastSharedFilesHistory();
        return { success: true, ...this.getSharedFilesHistoryState(explicitLoginId) };
    }

    clearPrintedSharedFilesHistory(explicitLoginId = null) {
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureSharedFilesBucket(bucketKey);
        const now = Date.now();
        let removedCount = 0;
        const kept = [];
        for (const entry of bucket.entries) {
            if (String(entry?.orderStatus || '').toUpperCase() === 'PRINTED') {
                if (entry?.id) bucket.deletedIds[String(entry.id)] = now;
                removedCount++;
            } else {
                kept.push(entry);
            }
        }
        bucket.entries = kept;
        this.saveSharedFilesHistory();
        this.broadcastSharedFilesHistory();
        return { success: true, removedCount, ...this.getSharedFilesHistoryState(explicitLoginId) };
    }

    mergeRemoteSharedFilesHistory(remoteState, explicitLoginId = null) {
        const bucketKey = this._getConnectHistoryKey(explicitLoginId);
        const bucket = this._ensureSharedFilesBucket(bucketKey);
        if (!remoteState || typeof remoteState !== 'object') {
            return this.getSharedFilesHistoryState(explicitLoginId);
        }

        const remoteEntries = Array.isArray(remoteState.entries) ? remoteState.entries : [];
        const remoteDeleted = remoteState.deletedIds && typeof remoteState.deletedIds === 'object' ? remoteState.deletedIds : {};

        for (const [id, ts] of Object.entries(remoteDeleted)) {
            bucket.deletedIds[id] = Math.max(bucket.deletedIds[id] || 0, Number(ts) || 0);
        }

        const merged = new Map();
        const rank = { PRINTED: 5, PAID: 4, READY: 3, CONFIGURING: 2, EXPIRED: 1, CANCELLED: 1 };
        for (const e of [...bucket.entries, ...remoteEntries]) {
            const id = String(e?.id || '').trim();
            if (!id) continue;
            const deletedAt = bucket.deletedIds[id] || 0;
            if (deletedAt && (e.updatedAt || e.sharedAt || 0) <= deletedAt) continue;

            const prev = merged.get(id);
            if (!prev) {
                merged.set(id, { ...e, id, loginId: bucketKey });
            } else {
                const eRank = rank[String(e.orderStatus || '').toUpperCase()] || 0;
                const pRank = rank[String(prev.orderStatus || '').toUpperCase()] || 0;
                const useE = eRank > pRank || (eRank === pRank && (e.updatedAt || 0) >= (prev.updatedAt || 0));
                const winner = useE ? e : prev;
                const isPrinted = winner.orderStatus === 'PRINTED' || prev.orderStatus === 'PRINTED' || e.orderStatus === 'PRINTED';
                const isPaid = isPrinted || winner.paymentStatus === 'paid' || prev.paymentStatus === 'paid' || e.paymentStatus === 'paid';
                merged.set(id, {
                    ...winner,
                    id,
                    loginId: bucketKey,
                    originalFileNames: this._appendUniqueFileNames(prev.originalFileNames, e.originalFileNames),
                    filesCount: Math.max(prev.filesCount || 1, e.filesCount || 1),
                    totalPages: Math.max(prev.totalPages || 0, e.totalPages || 0),
                    totalCost: Math.max(prev.totalCost || 0, e.totalCost || 0),
                    shopOrderNumber: winner.shopOrderNumber || prev.shopOrderNumber || e.shopOrderNumber || null,
                    paymentStatus: isPaid ? 'paid' : 'pending',
                    orderStatus: isPrinted ? 'PRINTED' : (isPaid && winner.orderStatus !== 'PRINTED' ? 'PAID' : winner.orderStatus),
                    sharedAt: Math.min(prev.sharedAt || Infinity, e.sharedAt || Infinity),
                    updatedAt: Math.max(prev.updatedAt || 0, e.updatedAt || 0),
                    paidAt: Math.max(prev.paidAt || 0, e.paidAt || 0) || null,
                    printedAt: Math.max(prev.printedAt || 0, e.printedAt || 0) || null,
                });
            }
        }

        bucket.entries = Array.from(merged.values());
        this.saveSharedFilesHistory();
        this.broadcastSharedFilesHistory();
        return this.getSharedFilesHistoryState(explicitLoginId);
    }

    broadcastSharedFilesHistory() {
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-shared-files-history-update', this.getSharedFilesHistoryState());
        }
    }

    // ── Live Paid Sync from Supabase & Dashboard ───────────────────────────────

    applyPaidJobUpdates(paidJobs = []) {
        if (!Array.isArray(paidJobs) || paidJobs.length === 0) return false;
        let changed = false;
        const now = Date.now();

        for (const item of paidJobs) {
            const job = item?.id ? this.jobs.get(item.id) : null;
            if (!job || job.status === 'CANCELLED') continue;

            const isCompleted = item.job_status === 'completed';
            const nextStatus = isCompleted ? 'COMPLETED' : 'PAID';
            const wasLocallyPaid = this._isLocallyPaid(job);

            if (item.shop_order_number && !job.shopOrderNumber) {
                job.shopOrderNumber = String(item.shop_order_number);
                if (!this.jobOrderNumbers) this.jobOrderNumbers = new Map();
                this.jobOrderNumbers.set(job.id, String(item.shop_order_number));
                changed = true;
            }

            if (!wasLocallyPaid || (isCompleted && job.status !== 'COMPLETED' && job.status !== 'PRINTED')) {
                this._clearUnpaidExpiryTimer(job.id);
                job.paidAt = job.paidAt || now;
                if (job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING') {
                    job._preAppendStatus = nextStatus;
                } else {
                    job.status = nextStatus;
                }
                job.updatedAt = now;
                changed = true;
            }
        }

        if (changed) {
            for (const item of paidJobs) {
                const updatedJob = item?.id ? this.jobs.get(item.id) : null;
                if (updatedJob) {
                    this._recordJobInSharedFilesHistory(updatedJob, { silent: true });
                    let parsedRecipe = item.recipe;
                    if (typeof parsedRecipe === 'string') {
                        try { parsedRecipe = JSON.parse(parsedRecipe); } catch { parsedRecipe = null; }
                    }
                    const splitRem = parsedRecipe?.splitRemainder;
                    if (splitRem && Number(splitRem.remainingAmount) > 0 && !updatedJob._splitRemainderNotified) {
                        updatedJob._splitRemainderNotified = true;
                        const remText = updatedJob.lang === 'hi'
                            ? `✓ आपका पहला पेमेंट (Rs ${Number(item.total_cost || splitRem.paidAmount || 0).toFixed(2)}) प्राप्त हो गया है।\nबाकी जोड़ी गई फ़ाइलों के लिए कृपया Rs ${Number(splitRem.remainingAmount).toFixed(2)} अलग से पे करें या नया ऑर्डर पूरा करें।`
                            : `✓ Your earlier payment (Rs ${Number(item.total_cost || splitRem.paidAmount || 0).toFixed(2)}) succeeded for the original file.\nTo print the remaining newly-added file(s), please pay Rs ${Number(splitRem.remainingAmount).toFixed(2)} separately at the counter or start a fresh order for them.\n\n────────────\n\nतुमचे आधीच्या फाईलचे पेमेंट (Rs ${Number(item.total_cost || splitRem.paidAmount || 0).toFixed(2)}) पूर्ण झाले आहे. नंतर जोडलेल्या फाईल्ससाठी कृपया उर्वरित Rs ${Number(splitRem.remainingAmount).toFixed(2)} वेगळे भरा.`;
                        if (updatedJob.senderJid) {
                            this.sendMessageWithTyping(updatedJob.senderJid, { text: remText }, 800).catch(() => {});
                        }
                    }
                }
            }
            this.saveSharedFilesHistory();
            this.broadcastSharedFilesHistory();
            this.saveJobs();
            this.broadcastJobs();
        }
        return changed;
    }

    async _syncPaidStatusesFromSupabase() {
        this._lastPaidSyncAt = Date.now();
        if (!this.shopConfig?.shopId) return false;

        const candidates = [];
        for (const job of this.jobs.values()) {
            if (!job?.id || job.status === 'CANCELLED' || this._isLocallyPaid(job)) continue;
            if (job.status === 'READY' || job.status === 'CONFIGURING' || job.status === 'WAITING_FILES'
                || job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING') {
                candidates.push(job.id);
            }
        }
        if (candidates.length === 0) return false;

        try {
            const { data, error } = await supabase
                .from('print_jobs')
                .select('id, payment_status, job_status, shop_order_number, total_cost, recipe')
                .in('id', candidates);
            if (error || !Array.isArray(data)) return false;

            const paidRows = data.filter(row => row.payment_status === 'paid' || row.job_status === 'completed');
            return this.applyPaidJobUpdates(paidRows);
        } catch (err) {
            console.warn('[WA] Paid sync skipped:', err?.message || err);
            return false;
        }
    }

    // ── Per-Account Session & One-Email-One-Phone Policy Helpers ───────────────

    _sanitizeAccountDirKey(accountKey) {
        const clean = String(accountKey || '').trim().replace(/[^a-zA-Z0-9._-]/g, '_');
        return clean || 'local';
    }

    _getAccountSessionRoot(accountKey) {
        const safe = this._sanitizeAccountDirKey(accountKey);
        return path.join(this.userDataPath, 'wa-sessions', safe);
    }

    _getAuthDirForAccount(accountKey) {
        if (!accountKey || accountKey === 'local') return this.legacyAuthDir;
        return path.join(this._getAccountSessionRoot(accountKey), 'whatsapp-auth');
    }

    _getJobsFilePathForAccount(accountKey) {
        if (!accountKey || accountKey === 'local') return this.legacyJobsFilePath;
        return path.join(this._getAccountSessionRoot(accountKey), 'wa-jobs.json');
    }

    _isExplicitlySignedOutOnDisk() {
        try {
            if (!this.shopConfigPath) return false;
            const saved = this._readJsonWithBackup(this.shopConfigPath);
            return Boolean(saved && saved.signedOut === true);
        } catch {
            return false;
        }
    }

    _copyDirRecursiveSync(srcDir, dstDir) {
        if (!fs.existsSync(srcDir)) return;
        if (!fs.existsSync(dstDir)) fs.mkdirSync(dstDir, { recursive: true });
        for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
            const srcPath = path.join(srcDir, entry.name);
            const dstPath = path.join(dstDir, entry.name);
            if (entry.isDirectory()) {
                this._copyDirRecursiveSync(srcPath, dstPath);
            } else {
                try { fs.copyFileSync(srcPath, dstPath); } catch {}
            }
        }
    }

    _migrateLegacySessionToAccount(targetAccountKey) {
        if (!targetAccountKey || targetAccountKey === 'local') return;
        if (fs.existsSync(this.legacyMigratedMarkerPath)) return;

        const targetRoot = this._getAccountSessionRoot(targetAccountKey);
        const targetAuth = this._getAuthDirForAccount(targetAccountKey);
        const targetJobs = this._getJobsFilePathForAccount(targetAccountKey);

        try {
            if (!fs.existsSync(targetRoot)) fs.mkdirSync(targetRoot, { recursive: true });

            if (fs.existsSync(this.legacyJobsFilePath) && !fs.existsSync(targetJobs)) {
                fs.copyFileSync(this.legacyJobsFilePath, targetJobs);
                const bak = `${this.legacyJobsFilePath}.bak`;
                if (fs.existsSync(bak)) {
                    try { fs.copyFileSync(bak, `${targetJobs}.bak`); } catch {}
                }
            }

            if (fs.existsSync(this.legacyAuthDir) && !fs.existsSync(targetAuth)) {
                // Only migrate legacy creds if phone isn't already bound to a different account
                let legacyPhone = null;
                try {
                    const credsPath = path.join(this.legacyAuthDir, 'creds.json');
                    if (fs.existsSync(credsPath)) {
                        const parsed = JSON.parse(fs.readFileSync(credsPath, 'utf8'));
                        legacyPhone = this._normalizeBareId(parsed?.me?.id);
                    }
                } catch {}
                const existingOwner = legacyPhone ? this.phoneBindings?.byPhone?.[legacyPhone] : null;
                const matchesThis = !existingOwner || this._bindingMatchesCurrentAccount(existingOwner);
                if (matchesThis) {
                    this._copyDirRecursiveSync(this.legacyAuthDir, targetAuth);
                }
            }

            fs.writeFileSync(this.legacyMigratedMarkerPath, JSON.stringify({ migratedTo: targetAccountKey, at: Date.now() }), 'utf8');
        } catch (err) {
            console.warn('[WA] Legacy account migration skipped:', err?.message || err);
        }
    }

    loadPhoneBindings() {
        try {
            if (!this.phoneBindingsPath) return;
            const data = this._readJsonWithBackup(this.phoneBindingsPath);
            if (data && typeof data === 'object') {
                this.phoneBindings = {
                    byPhone: data.byPhone && typeof data.byPhone === 'object' ? data.byPhone : {},
                    byAccount: data.byAccount && typeof data.byAccount === 'object' ? data.byAccount : {},
                };
            }
        } catch (err) {
            console.error('[WA] Failed to load phone bindings:', err.message);
        }
    }

    savePhoneBindings() {
        try {
            if (!this.phoneBindingsPath) return;
            this._writeJsonAtomic(this.phoneBindingsPath, this.phoneBindings);
        } catch (err) {
            console.error('[WA] Failed to save phone bindings:', err.message);
        }
    }

    _bindingMatchesCurrentAccount(binding) {
        if (!binding) return true;
        const curOwner = String(this.shopConfig?.ownerId || '').trim();
        const curShop = String(this.shopConfig?.shopId || '').trim();
        const curAccount = this._getConnectHistoryKey();

        if (curOwner && binding.ownerId) return binding.ownerId === curOwner;
        if (curShop && binding.shopId) return binding.shopId === curShop;
        if (binding.accountKey) return binding.accountKey === curAccount;
        return false;
    }

    _syncPhoneLockToSupabaseAsync(phoneDigitsOrNull) {
        const shopId = this.shopConfig?.shopId;
        if (!shopId) return;
        Promise.resolve().then(async () => {
            try {
                const { data: existing } = await supabase
                    .from('shops')
                    .select('business_details')
                    .eq('id', shopId)
                    .maybeSingle();
                const baseDetails = existing?.business_details && typeof existing.business_details === 'object'
                    ? existing.business_details
                    : {};
                const lockPayload = phoneDigitsOrNull
                    ? {
                        phone: String(phoneDigitsOrNull).replace(/\D/g, ''),
                        ownerId: this.shopConfig?.ownerId || '',
                        userEmail: this.shopConfig?.userEmail || '',
                        lockedAt: Date.now(),
                    }
                    : null;
                await supabase
                    .from('shops')
                    .update({
                        business_details: {
                            ...baseDetails,
                            whatsappPhoneLock: lockPayload,
                        },
                        updated_at: new Date().toISOString(),
                    })
                    .eq('id', shopId);
            } catch (err) {
                console.warn('[WA-POLICY] Cloud phone lock sync skipped:', err?.message || err);
            }
        }).catch(() => {});
    }

    async _checkPhoneBindingPolicy(phoneDigits) {
        const digits = String(phoneDigits || '').replace(/\D/g, '');
        if (!digits) return { allowed: true };

        const curOwner = String(this.shopConfig?.ownerId || '').trim();
        const curShop = String(this.shopConfig?.shopId || '').trim();
        const curEmail = String(this.shopConfig?.userEmail || '').trim();
        const curAccount = this._getConnectHistoryKey();

        if (this._isSignedOut || curAccount === 'local') {
            return {
                allowed: false,
                reason: 'Please sign in to a PrintGet shop account before linking a WhatsApp number.',
            };
        }

        // 1a. Local check: is this phone number already bound to a different email account?
        const existingPhoneBinding = this.phoneBindings?.byPhone?.[digits];
        if (existingPhoneBinding && !this._bindingMatchesCurrentAccount(existingPhoneBinding)) {
            const ownerLabel = existingPhoneBinding.userEmail || existingPhoneBinding.ownerId || existingPhoneBinding.shopId || 'another email';
            return {
                allowed: false,
                conflictingEmail: ownerLabel,
                reason: `WhatsApp number +${digits} is already linked to ${ownerLabel}. Only one email per phone number is allowed. Unlink it from that account first ("Remove Number & Fresh QR") before connecting here.`,
            };
        }

        // 1b. Local check: does this email account already hold a different bound phone number?
        const existingAccountPhone = this.phoneBindings?.byAccount?.[curAccount];
        if (existingAccountPhone && existingAccountPhone !== digits) {
            return {
                allowed: false,
                conflictingPhone: existingAccountPhone,
                reason: `This account (${curEmail || curAccount}) is already bound to +${existingAccountPhone}. Click "Remove Number & Fresh QR" to unlink it before linking +${digits}.`,
            };
        }

        // 2. Cloud check (Supabase shops): block if another shop/owner currently locks this phone number
        if (curShop) {
            try {
                const res = await Promise.race([
                    supabase
                        .from('shops')
                        .select('id, owner_id, email, name, business_details')
                        .neq('id', curShop),
                    new Promise(r => setTimeout(() => r(null), 3500)),
                ]);
                const rows = Array.isArray(res?.data) ? res.data : [];
                for (const row of rows) {
                    const lock = row?.business_details?.whatsappPhoneLock;
                    const lockPhone = String(lock?.phone || '').replace(/\D/g, '');
                    if (!lockPhone || lockPhone !== digits) continue;
                    // Same owner across shops? Keep strict one-email rule: check owner_id/email
                    const sameOwner = Boolean(curOwner && row.owner_id && row.owner_id === curOwner);
                    if (!sameOwner) {
                        const conflictLabel = lock?.userEmail || row.email || row.name || 'another PrintGet account';
                        return {
                            allowed: false,
                            conflictingEmail: conflictLabel,
                            reason: `WhatsApp number +${digits} is already active on another account (${conflictLabel}). Only one email per phone number is allowed to prevent order mismatches. Unlink it from that account first.`,
                        };
                    }
                }
            } catch (err) {
                console.warn('[WA-POLICY] Cloud binding check skipped:', err?.message || err);
            }
        }

        return { allowed: true };
    }

    _claimPhoneBinding(phoneDigits) {
        const digits = String(phoneDigits || '').replace(/\D/g, '');
        const accountKey = this._getConnectHistoryKey();
        if (!digits || !accountKey || accountKey === 'local') return;

        if (!this.phoneBindings || typeof this.phoneBindings !== 'object') {
            this.phoneBindings = { byPhone: {}, byAccount: {} };
        }
        const prevPhoneForAccount = this.phoneBindings.byAccount[accountKey];
        if (prevPhoneForAccount && prevPhoneForAccount !== digits) {
            if (this._bindingMatchesCurrentAccount(this.phoneBindings.byPhone[prevPhoneForAccount])) {
                delete this.phoneBindings.byPhone[prevPhoneForAccount];
            }
        }

        this.phoneBindings.byPhone[digits] = {
            phone: digits,
            accountKey,
            ownerId: this.shopConfig?.ownerId || '',
            shopId: this.shopConfig?.shopId || '',
            userEmail: this.shopConfig?.userEmail || '',
            boundAt: Date.now(),
        };
        this.phoneBindings.byAccount[accountKey] = digits;
        this.savePhoneBindings();
        this._syncPhoneLockToSupabaseAsync(digits);
    }

    _releasePhoneBinding(phoneDigits = null) {
        const accountKey = this._getConnectHistoryKey();
        if (!this.phoneBindings || typeof this.phoneBindings !== 'object') return;
        const digits = String(phoneDigits || this.phoneBindings.byAccount?.[accountKey] || '').replace(/\D/g, '');

        let changed = false;
        if (digits && this.phoneBindings.byPhone?.[digits]) {
            const owner = this.phoneBindings.byPhone[digits];
            if (this._bindingMatchesCurrentAccount(owner)) {
                delete this.phoneBindings.byPhone[digits];
                changed = true;
            }
        }
        if (accountKey && accountKey !== 'local' && this.phoneBindings.byAccount?.[accountKey]) {
            delete this.phoneBindings.byAccount[accountKey];
            changed = true;
        }
        if (changed) {
            this.savePhoneBindings();
        }
        this._syncPhoneLockToSupabaseAsync(null);
    }

    _clearRuntimeTimersAndBatches() {
        for (const t of this._waitingFilesTimers.values()) { try { clearTimeout(t); } catch {} }
        this._waitingFilesTimers.clear();
        for (const t of this._mergeNotifyTimers.values()) { try { clearTimeout(t); } catch {} }
        this._mergeNotifyTimers.clear();
        for (const t of this._unpaidExpiryTimers.values()) { try { clearTimeout(t); } catch {} }
        this._unpaidExpiryTimers.clear();
        for (const b of this.pendingBatches.values()) {
            try { if (b.timer) clearTimeout(b.timer); } catch {}
        }
        this.pendingBatches.clear();
        for (const b of this.inFlightBatches.values()) {
            try { b._cancelled = true; } catch {}
        }
        this.inFlightBatches.clear();
    }

    _suspendSocketOnly() {
        this._connectionGen++;
        this._clearConnectionTimers();
        this._reconnectAttempts405 = 0;
        this._qrRetryCount = 0;
        this._safeCloseSocket();
        this._clearRuntimeTimersAndBatches();
        this.status = 'DISCONNECTED';
        this.qrCode = null;
        this.user = null;
        this.ownPhone = null;
        this.ownLid = null;
        this.statusDetail = null;
        this.lastError = null;
        this.botSentMessageIds.clear();
        this._presenceStates.clear();
        this._senderGapStats.clear();
    }

    /** Called on user Sign Out: closes active WhatsApp socket & hides previous email's orders cleanly without deleting its saved session. */
    suspendForLogout() {
        console.log('[WA] Suspending active session for logout/account switch...');
        this._suspendSocketOnly();
        this._isSignedOut = true;
        this.shopConfig = { shopId: '', ownerId: '', userEmail: '', printers: [], costs: [] };
        this.saveShopConfig({ signedOut: true });
        this.jobs.clear();
        this.jobsFilePath = null;
        this.authDir = this.signedOutAuthDir;
        this.broadcastStatus();
        this.broadcastJobs();
        this.broadcastConnectHistory();
        this.broadcastSharedFilesHistory();
        return { success: true };
    }

    saveShopConfig(extra = {}) {
        try {
            if (!this.shopConfigPath) return;
            // Persist shopId, ownerId, userEmail, printers (paper sizes), and costs
            const toSave = {
                shopId: this.shopConfig?.shopId || '',
                ownerId: this.shopConfig?.ownerId || '',
                userEmail: this.shopConfig?.userEmail || '',
                printers: Array.isArray(this.shopConfig?.printers) ? this.shopConfig.printers : [],
                costs: this.shopConfig?.costs || [],
                ...(extra.signedOut ? { signedOut: true } : {}),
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
                if (saved && !saved.signedOut && (saved.shopId || saved.ownerId)) {
                    this.shopConfig = {
                        shopId: saved.shopId || '',
                        ownerId: saved.ownerId || '',
                        userEmail: saved.userEmail || '',
                        printers: Array.isArray(saved.printers) ? saved.printers : [],
                        costs: Array.isArray(saved.costs)
                            ? saved.costs.map(c => this._normalizeCostConfig(c)).filter(Boolean)
                            : []
                    };
                    console.log(`[WA] Loaded shopConfig from disk (shopId: ${saved.shopId}, printers: ${(this.shopConfig.printers || []).length}, costs: ${(saved.costs || []).length})`);
                }
            }
        } catch(e) {
            console.error('[WA] Failed to load shopConfig:', e.message);
        }
    }

    _normalizePaperSizeName(rawSize) {
        const raw = String(rawSize || '').trim();
        if (!raw || /single\s*sided|double\s*sided/i.test(raw)) return 'A4';
        const compact = raw.toLowerCase().replace(/[\s_-]+/g, '');
        const map = {
            isoa0: 'A0', a0: 'A0',
            isoa1: 'A1', a1: 'A1',
            isoa2: 'A2', a2: 'A2',
            isoa3: 'A3', a3: 'A3',
            isoa4: 'A4', isoa4rotated: 'A4', a4: 'A4',
            isoa5: 'A5', isoa5rotated: 'A5', a5: 'A5',
            isoa6: 'A6', isoa6rotated: 'A6', a6: 'A6',
            northamericaletter: 'Letter', letter: 'Letter',
            northamericalegal: 'Legal', legal: 'Legal',
            northamericaexecutive: 'Executive', executive: 'Executive',
            northamericatabloid: 'Tabloid', tabloid: 'Tabloid',
            jisb4: 'B4', b4: 'B4',
            jisb5: 'B5', b5: 'B5',
        };
        return map[compact] || raw;
    }

    _getRealShopPaperSizes() {
        const collected = new Set();
        const printerRows = Array.isArray(this.shopConfig?.printers) ? this.shopConfig.printers : [];

        for (const entry of printerRows) {
            if (!entry || typeof entry !== 'object') continue;
            if (entry.is_available === false) continue;

            const sizeField = entry.paperSize || entry.paper_size;
            if (sizeField) {
                const assignedList = Array.isArray(entry.printers) ? entry.printers : null;
                if (!assignedList || assignedList.length > 0) {
                    collected.add(this._normalizePaperSizeName(sizeField));
                }
            }

            const supported = entry.supported_paper_sizes || entry.supportedPaperSizes;
            if (Array.isArray(supported)) {
                supported.forEach((s) => {
                    if (s) collected.add(this._normalizePaperSizeName(s));
                });
            }
        }

        // Infer from configured cost rows if printer sizes are empty
        if (collected.size === 0 && Array.isArray(this.shopConfig?.costs)) {
            for (const cost of this.shopConfig.costs) {
                const pSize = cost?.paperSize || cost?.paper_size;
                if (pSize) collected.add(this._normalizePaperSizeName(pSize));
            }
        }

        if (collected.size === 0) {
            return ['A4'];
        }

        const PRIORITY_ORDER = ['A4', 'A5', 'A3', 'Letter', 'Legal', 'Executive', 'B4', 'B5'];
        return Array.from(collected).sort((a, b) => {
            const idxA = PRIORITY_ORDER.indexOf(a);
            const idxB = PRIORITY_ORDER.indexOf(b);
            if (idxA !== -1 && idxB !== -1) return idxA - idxB;
            if (idxA !== -1) return -1;
            if (idxB !== -1) return 1;
            return a.localeCompare(b);
        });
    }

    async _syncRealPrinterConfigsFromSupabase(shopId) {
        if (!shopId) return;
        try {
            const { data, error } = await supabase
                .from('printer_configs')
                .select('paper_size, printers, is_available')
                .eq('shop_id', shopId)
                .eq('is_available', true);
            if (!error && Array.isArray(data) && data.length > 0) {
                const hasAssigned = data.some(d => Array.isArray(d.printers) && d.printers.length > 0);
                if (hasAssigned || !Array.isArray(this.shopConfig?.printers) || this.shopConfig.printers.length === 0) {
                    this.shopConfig.printers = data;
                    this.saveShopConfig();
                }
            }
        } catch {}
    }

    async _syncCostConfigsFromSupabase(shopId) {
        if (!shopId) return;
        try {
            const { data, error } = await supabase
                .from('cost_configs')
                .select('*')
                .eq('shop_id', shopId);
            if (!error && Array.isArray(data) && data.length > 0) {
                const normalized = data.map(c => this._normalizeCostConfig(c)).filter(Boolean);
                if (normalized.length > 0) {
                    this.shopConfig.costs = normalized;
                    this.saveShopConfig();
                    console.log(`[WA] Loaded ${normalized.length} cost configs directly from Supabase`);
                }
            }
        } catch (e) {
            console.warn('[WA] Cloud cost config sync skipped:', e?.message || e);
        }
    }

    /**
     * Called from main.js IPC handler instead of directly assigning shopConfig.
     * Enforces strict per-account session/job isolation when switching accounts.
     */
    async setShopConfig(config = {}) {
        const prev = this.shopConfig || {};
        const prevAccountKey = this._getConnectHistoryKey();
        const prevSignedOut = this._isSignedOut;
        const shopSwitched = Boolean(config.shopId && prev.shopId && config.shopId !== prev.shopId);
        const ownerSwitched = Boolean(config.ownerId && prev.ownerId && config.ownerId !== prev.ownerId);
        const accountSwitched = shopSwitched || ownerSwitched;

        if (config.authSession?.access_token && config.authSession?.refresh_token) {
            try {
                await supabase.auth.setSession({
                    access_token: config.authSession.access_token,
                    refresh_token: config.authSession.refresh_token
                });
            } catch (authErr) {
                console.warn('[WA] Auth session sync skipped:', authErr?.message || authErr);
            }
        }

        this.shopConfig = {
            shopId: config.shopId || (accountSwitched ? '' : (prev.shopId || '')),
            ownerId: accountSwitched ? (config.ownerId || '') : (config.ownerId || prev.ownerId || ''),
            userEmail: accountSwitched ? (config.userEmail || '') : (config.userEmail || prev.userEmail || ''),
            printers: Array.isArray(config.printers) ? config.printers : (accountSwitched ? [] : (prev.printers || [])),
            costs: Array.isArray(config.costs) && config.costs.length > 0
                ? config.costs.map(c => this._normalizeCostConfig(c)).filter(Boolean)
                : (accountSwitched ? [] : (prev.costs || [])),
        };

        if (this.shopConfig.shopId && (!Array.isArray(config.printers) || config.printers.length === 0)) {
            this._syncRealPrinterConfigsFromSupabase(this.shopConfig.shopId).catch(() => {});
        }
        if (this.shopConfig.shopId && (!Array.isArray(this.shopConfig.costs) || this.shopConfig.costs.length === 0)) {
            this._syncCostConfigsFromSupabase(this.shopConfig.shopId).catch(() => {});
        }

        const targetKey = this._getConnectHistoryKey();
        const hasAccount = targetKey !== 'local';
        if (hasAccount) {
            this._isSignedOut = false;
        }
        this.saveShopConfig();

        const targetAuthDir = this._getAuthDirForAccount(targetKey);
        const targetJobsPath = this._getJobsFilePathForAccount(targetKey);

        // Migrate any pre-existing in-memory jobs from an initial boot / legacy install (never across real account switches!)
        if (hasAccount && (prevAccountKey === 'local' && !prevSignedOut)) {
            if (this.jobs.size > 0 && this.jobsFilePath === this.legacyJobsFilePath) {
                this.saveJobs();
            }
            this._migrateLegacySessionToAccount(targetKey);
        }

        if (accountSwitched || prevSignedOut || this.jobsFilePath !== targetJobsPath || this.authDir !== targetAuthDir) {
            if (accountSwitched || prevSignedOut) {
                this._suspendSocketOnly();
            }
            this.authDir = targetAuthDir;
            this.jobsFilePath = targetJobsPath;
            this.jobs.clear();
            this.loadJobs();
            // Always reconcile paid statuses from Supabase BEFORE running/scheduling 2h unpaid expiry!
            if (this.shopConfig.shopId) {
                await Promise.race([
                    this._syncPaidStatusesFromSupabase().catch(() => {}),
                    new Promise((resolve) => setTimeout(resolve, 4000))
                ]);
            }
            this._rescheduleAllUnpaidExpiries();
            this.broadcastStatus();
            this.broadcastJobs();
        }

        if (hasAccount) {
            this._migrateHistoryBucketIfNeeded('local', targetKey);
            this._migrateSharedFilesBucketIfNeeded('local', targetKey);
            if (this.shopConfig.shopId && this.shopConfig.ownerId && this.shopConfig.shopId !== this.shopConfig.ownerId) {
                this._migrateHistoryBucketIfNeeded(this.shopConfig.shopId, this.shopConfig.ownerId);
                this._migrateSharedFilesBucketIfNeeded(this.shopConfig.shopId, this.shopConfig.ownerId);
            }
        }
        this._syncCurrentJobsToSharedFilesHistory();
        this.broadcastSharedFilesHistory();

        if (this.status === 'CONNECTED' && (this.ownPhone || this.user?.id)) {
            this._recordConnectHistory(
                this.ownPhone || this._normalizeBareId(this.user?.id),
                this.sock?.user?.name || this.sock?.authState?.creds?.me?.name || null,
                'CONNECTED',
                { onlyIfMissingAndNotDeleted: true, skipCountIncrement: true }
            );
        } else {
            this.broadcastConnectHistory();
            // On cold start or login/account switch, always reconnect any paired session cleanly so
            // shop owners never have to re-link their WhatsApp number the next day.
            if (hasAccount && this.status !== 'CONNECTED' && this.hasRegisteredSession()) {
                this.connect().catch(() => {});
            }
        }

        if (this.shopConfig.shopId) {
            this._syncPaidStatusesFromSupabase().catch(() => {});
        }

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
        if (this._policyCheckingPromise) {
            try { await this._policyCheckingPromise; } catch {}
        }
        if (this.status !== 'CONNECTED' || this._isSignedOut) {
            return;
        }
        if (this.isPaused) {
            return;
        }
        const sender = msg.key.remoteJid;
        
        // CRITICAL: NEVER reply to Group Chats, Status Broadcasts, or Newsletters
        if (sender && sender.endsWith('@g.us')) {
            console.log('[WA] Ignoring message from group chat:', sender);
            return;
        }
        if (sender === 'status@broadcast' || (sender && sender.endsWith('@newsletter'))) {
            return;
        }

        // UNWRAP MESSAGE (DeviceSent, Ephemeral, View Once, Captions)
        let actualMsg = msg.message;
        if (actualMsg?.deviceSentMessage) actualMsg = actualMsg.deviceSentMessage.message;
        if (actualMsg?.ephemeralMessage) actualMsg = actualMsg.ephemeralMessage.message;
        if (actualMsg?.viewOnceMessage) actualMsg = actualMsg.viewOnceMessage.message;
        if (actualMsg?.viewOnceMessageV2) actualMsg = actualMsg.viewOnceMessageV2.message;
        if (actualMsg?.documentWithCaptionMessage) actualMsg = actualMsg.documentWithCaptionMessage.message;

        // DEDUPLICATION: WhatsApp Multi-Device can deliver the same message twice (Standard JID & LID) or during append catchup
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
            this._scheduleSaveProcessedIds();
        }

        const isSelfChat = this._isSelfChatJid(sender);

        // Track poll creations sent by bot, block outbound messages to other contacts,
        // and allow self-chat ("Message Yourself") messages not generated by this bot.
        if (msg.key.fromMe) {
            if (actualMsg?.pollCreationMessage) {
                this.pollMessages.set(msg.key.id, msg);
                return;
            }
            if (!isSelfChat || (msg.key?.id && this.botSentMessageIds.has(msg.key.id))) {
                return;
            }
        }

        // Extra guard: if a synced echo has ownPhone in sender outside self-chat, ignore it
        if (!isSelfChat && this._getOwnPhone() && sender && sender.includes(this._getOwnPhone())) {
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
                let phoneNumber = isSelfChat
                    ? (this._getOwnPhone() ? `+${this._getOwnPhone()}` : 'Self Chat')
                    : null;
                let altJid = msg.key.remoteJidAlt || msg.key.participantAlt;
                // Fix WhatsApp bug: remoteJidAlt sometimes has double suffix like 917028478136@s.whatsapp.net@s.whatsapp.net
                if (altJid && altJid.includes('@s.whatsapp.net@s.whatsapp.net')) {
                    altJid = altJid.replace('@s.whatsapp.net@s.whatsapp.net', '@s.whatsapp.net');
                }
                if (!phoneNumber && altJid && altJid.includes('@s.whatsapp.net')) {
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

                const expectedBytes = this._toSafeInt(mediaMsg.fileLength);
                const reportedPages = this._toSafeInt(actualDocument?.pageCount) || (isImgToPdf ? 1 : 0);

                // Subscribe to presence updates so we can detect if the customer is typing a caption or 'wait'
                if (!sender.endsWith('@g.us') && sender !== 'status@broadcast') {
                    this.sock?.presenceSubscribe?.(sender)?.catch?.(() => {});
                }

                // Batching Logic - Initialize Batch if needed
                let currentBatch = this._getPendingBatchForSender(sender);
                
                if (currentBatch && currentBatch.locked) {
                    // Keep reference in inFlightBatches until job creation finishes so slow/large uploads
                    // arriving right after the grouping window attach to the same job instead of splitting.
                    for (const [s, b] of Array.from(this.pendingBatches.entries())) {
                        if (b === currentBatch) this.pendingBatches.delete(s);
                    }
                    currentBatch = null;
                }

                if (!currentBatch) {
                    // Pick active configuring job first; otherwise pick settled job within 2h follow-up window
                    const activeJob = this._getActiveIntakeJobForSender(sender);
                    const inFlight = this._getInFlightBatchForSender(sender);
                    
                    let resolveBatchJob;
                    const batchDonePromise = new Promise(r => { resolveBatchJob = r; });
                    const earlyJobId = activeJob ? null : require('crypto').randomUUID();

                    const newBatch = {
                        files: [],
                        timer: null,
                        firstFileAt: Date.now(),
                        lastFileAt: null,
                        senderJid: sender,
                        senderName,
                        phoneNumber: phoneNumber || 'Resolving...',
                        locked: false,
                        _isInitialOrderBatch: !activeJob || (activeJob.status === 'DOWNLOADING' || activeJob.status === 'CONFIGURING' || activeJob.status === 'WAITING_FILES'),
                        _waitingHold: Boolean(activeJob && (activeJob.status === 'WAITING_FILES' || activeJob.status === 'APPEND_WAITING')),
                        _baseFilesCount: activeJob ? (activeJob.filesCount || 1) : 0,
                        earlyJobId,
                        targetJobId: activeJob ? activeJob.id : null,
                        waitForParentBatch: inFlight ? inFlight.donePromise : null,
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
                const abortController = new AbortController();
                const fileRecord = {
                    msg,
                    isDocument,
                    isImage,
                    originalFileName,
                    tempFilePath: null,
                    expectedBytes,
                    downloadedBytes: 0,
                    reportedPages,
                    abortController,
                    status: 'downloading'
                };
                currentBatch.files.push(fileRecord);

                // Make new or active job IMMEDIATELY visible on Desktop Dashboard while downloading
                const visibleJobId = currentBatch.earlyJobId || currentBatch.targetJobId;
                if (visibleJobId) {
                    let visibleJob = this.jobs.get(visibleJobId);
                    if (!visibleJob && currentBatch.earlyJobId) {
                        visibleJob = {
                            id: currentBatch.earlyJobId,
                            sender: currentBatch.senderName,
                            phoneNumber: currentBatch.phoneNumber,
                            senderJid: sender,
                            dpUrl: null,
                            fileName: fileName,
                            originalFileNames: [originalFileName],
                            filePath: null,
                            status: 'DOWNLOADING',
                            isDownloading: true,
                            downloadProgress: 0,
                            downloadBytes: 0,
                            totalBytes: expectedBytes,
                            pollStep: 0,
                            settings: {},
                            totalPages: reportedPages || 0,
                            filesCount: 1,
                            _mergedFilesCount: 0,
                            _trackMidChatExpiry: true,
                            timestamp: Date.now(),
                            updatedAt: Date.now()
                        };
                        this.jobs.set(visibleJob.id, visibleJob);
                    } else if (visibleJob) {
                        visibleJob.isDownloading = true;
                        const isFollowUpState = visibleJob.status === 'READY'
                            || visibleJob.status === 'PAID'
                            || visibleJob.status === 'COMPLETED'
                            || visibleJob.status === 'PRINTED'
                            || visibleJob.status === 'APPEND_CONFIRMATION'
                            || visibleJob.status === 'APPEND_WAITING';
                        if (!isFollowUpState) {
                            visibleJob.originalFileNames = this._appendUniqueFileNames(visibleJob.originalFileNames, [originalFileName]);
                            visibleJob.filesCount = this._recalcJobFilesCount(visibleJob);
                        }
                        if (visibleJob.status === 'DOWNLOADING' && visibleJob.filesCount > 1) {
                            visibleJob.fileName = `${visibleJob.filesCount}_Files_Receiving.pdf`;
                        }
                        if (visibleJob.status === 'WAITING_FILES' || visibleJob.status === 'APPEND_WAITING') {
                            currentBatch._waitingHold = true;
                        }
                        visibleJob.updatedAt = Date.now();
                    }
                    this._updateBatchDownloadProgress(currentBatch, true);
                    this._recordJobInSharedFilesHistory(visibleJob);
                    this.saveJobs();
                    this.broadcastJobs();
                }

                // Dynamic adaptive multi-file grouping timer (extends on large files, upload gaps, or composing presence)
                const nowTs = Date.now();
                const adaptiveDelayMs = this._computeAdaptiveBatchDelayMs(currentBatch, expectedBytes);
                if (currentBatch.lastFileAt) {
                    const senderKey = this._normalizeBareId(sender) || sender;
                    this._senderGapStats.set(senderKey, { lastGapMs: Math.max(0, nowTs - currentBatch.lastFileAt), at: nowTs });
                }
                currentBatch.lastFileAt = nowTs;
                this._scheduleBatchTimer(currentBatch, adaptiveDelayMs);

                // --- BACKGROUND PROCESSING (Stream Download, Convert, USYNC, DP) ---
                (async () => {
                    const bot = this;
                    try {
                        const downloadCtx = {
                            logger: createSilentPinoLogger(),
                            ...(this.sock?.updateMediaMessage ? { reuploadRequest: this.sock.updateMediaMessage } : {})
                        };

                        if (isImgToPdf) {
                            let buffer = await downloadMediaMessage(msg, 'buffer', {}, downloadCtx);
                            if (currentBatch._cancelled) return;
                            fileRecord.downloadedBytes = expectedBytes || buffer.length;
                            this._updateBatchDownloadProgress(currentBatch, true);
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
                            const { Transform } = require('stream');
                            const { pipeline } = require('stream/promises');
                            const mediaStream = await downloadMediaMessage(msg, 'stream', {}, downloadCtx);
                            const progressCounter = new Transform({
                                transform(chunk, _enc, cb) {
                                    fileRecord.downloadedBytes += chunk.length;
                                    bot._updateBatchDownloadProgress(currentBatch);
                                    cb(null, chunk);
                                }
                            });
                            await pipeline(
                                mediaStream,
                                progressCounter,
                                fs.createWriteStream(stagingPath),
                                { signal: abortController.signal }
                            );
                            fileRecord.tempFilePath = stagingPath;
                        }

                        if (currentBatch._cancelled) {
                            this._safeUnlink(stagingPath, 'cancelled download');
                            return;
                        }

                        fileRecord.status = 'ready';
                        this._updateBatchDownloadProgress(currentBatch, true);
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
                                            const jid = currentBatch.earlyJobId || currentBatch.targetJobId;
                                            if (jid && this.jobs.has(jid)) {
                                                this.jobs.get(jid).phoneNumber = `+${phoneNumber}`;
                                                this.broadcastJobs();
                                            }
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
                        if (err?.name === 'AbortError' || currentBatch._cancelled) {
                            this._safeUnlink(stagingPath, 'aborted download');
                            return;
                        }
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

        const text = (actualMsg?.conversation || actualMsg?.extendedTextMessage?.text || '').trim();
        if (text && !isDocument && !isImage) {
            const lowerText = text.toLowerCase();
            if (lowerText === 'reset' || lowerText === 'cancel') {
                await this._flushOrQueuePendingBatch(sender);
                const allSenderJobs = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender));
                const activeJob = allSenderJobs.reverse().find(j =>
                    j.status === 'DOWNLOADING'
                    || j.status === 'CONFIGURING'
                    || j.status === 'WAITING_FILES'
                    || j.status === 'APPEND_WAITING'
                    || j.status === 'APPEND_CONFIRMATION'
                    || j.status === 'READY'
                );
                if (activeJob) {
                    const paid = await this._isJobPaid(activeJob);
                    if (paid) {
                        // Never delete an already-paid job; only discard pending follow-up files if any
                        if (activeJob.pendingAppendPath) {
                            this._safeUnlink(activeJob.pendingAppendPath, 'cancelled follow-up');
                        }
                        delete activeJob.pendingAppendPath;
                        delete activeJob.pendingPagesCount;
                        delete activeJob.pendingFilesCount;
                        delete activeJob.pendingOriginalFileNames;
                        activeJob.status = activeJob._preAppendStatus || 'PAID';
                        delete activeJob._preAppendStatus;
                        this.saveJobs();
                        this.broadcastJobs();
                        const paidNote = activeJob.lang === 'hi'
                            ? "आपका पिछला ऑर्डर पहले ही पेड हो चुका है, इसलिए अतिरिक्त फ़ाइलें रद्द कर दी गई हैं।"
                            : "✓ *Extra Files Cancelled*\n\nYour earlier order is already paid; removed only the extra waiting files.\n\nतुमची आधीची ऑर्डर आधीच पेड आहे; फक्त नवीन अतिरिक्त फाईल्स रद्द केल्या आहेत.";
                        await this.sendMessageWithTyping(sender, { text: paidNote });
                        return;
                    }

                    // If customer had new staged files waiting on an unpaid order, promote them into a fresh order
                    const promotedJob = (activeJob.pendingAppendPath && fs.existsSync(activeJob.pendingAppendPath))
                        ? this._buildNewJobFromPendingAppend(activeJob, { reuseSettings: false, status: 'CONFIGURING', pollStep: 0 })
                        : null;

                    this._abortBatchesForSenderOrJob(sender, activeJob.id);
                    this._deleteJobFiles(activeJob, activeJob.id, 'user reset');
                    this._deleteUnpaidSupabaseJobAsync(activeJob.id);
                    activeJob.status = 'CANCELLED';
                    activeJob.cancelledAt = Date.now();
                    activeJob.updatedAt = Date.now();
                    this._recordJobInSharedFilesHistory(activeJob);
                    this.saveJobs();
                    this.broadcastJobs();

                    if (promotedJob) {
                        this._upsertJobToSupabaseAsync(promotedJob);
                        const promoteMsg = promotedJob.lang === 'hi'
                            ? `✓ *पिछला अनपेड ऑर्डर रद्द*\n\nआपकी नई ${promotedJob.filesCount} फ़ाइल (${promotedJob.totalPages} पेज) के लिए नया ऑर्डर शुरू किया जा रहा है:`
                            : `✓ *Previous Unpaid Order Cancelled*\n\nStarting a fresh order with your new ${promotedJob.filesCount === 1 ? 'file' : 'files'} (${promotedJob.filesCount} ${promotedJob.filesCount === 1 ? 'file' : 'files'}, ${promotedJob.totalPages} ${promotedJob.totalPages === 1 ? 'page' : 'pages'}).\n\nआधीची न भरलेली ऑर्डर रद्द केली आहे. तुमच्या नवीन फाईल्ससह नवीन ऑर्डर सुरू करत आहे.`;
                        await this.sendMessageWithTyping(sender, { text: promoteMsg });
                        await this.sendNextPoll(sender, promotedJob.id);
                        console.log(`[WA] Cancelled unpaid job ${activeJob.id} and promoted new job ${promotedJob.id}`);
                        return;
                    }

                    const cancelReply = activeJob.lang === 'hi'
                        ? "✓ *ऑर्डर रद्द हुआ*\n\nआपका पेंडिंग ऑर्डर हटा दिया गया है। नया ऑर्डर शुरू करने के लिए कभी भी फ़ाइल भेजें।"
                        : "✓ *Order Cancelled*\n\nYour pending order has been cleared. Send a PDF or image anytime to start a fresh order.\n\nतुमची प्रलंबित ऑर्डर रद्द झाली आहे. नवीन ऑर्डरसाठी कधीही फाईल पाठवा.";
                    await this.sendMessageWithTyping(sender, { text: cancelReply });
                    console.log(`[WA] Cancelled job ${activeJob.id} via user reset command`);
                    return;
                }
            }

            // Hold order open when customer is slowly uploading multiple files and types 'wait'
            const isWaitCommand = /^(wait|wait please|wait pls|ruk|ruko|thamba|more|add more|sending|sending more|uploading|1 min|2 min|रुकें|रुको|थांबा)$/i.test(text)
                || (lowerText.startsWith('wait ') && lowerText.length <= 32);
            if (isWaitCommand) {
                const pendingBatch = this._getPendingBatchForSender(sender);
                const allSenderJobs = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender));
                const activeJob = allSenderJobs.reverse().find(j =>
                    j.status === 'DOWNLOADING'
                    || j.status === 'CONFIGURING'
                    || j.status === 'WAITING_FILES'
                    || j.status === 'APPEND_CONFIRMATION'
                    || j.status === 'APPEND_WAITING'
                );
                if (pendingBatch) {
                    pendingBatch._waitingHold = true;
                }
                if (activeJob) {
                    const isFollowUp = activeJob.status === 'APPEND_CONFIRMATION' || activeJob.status === 'APPEND_WAITING';
                    activeJob.status = isFollowUp ? 'APPEND_WAITING' : 'WAITING_FILES';
                    activeJob.updatedAt = Date.now();
                    this.saveJobs();
                    this.broadcastJobs();
                    const waitReply = activeJob.lang === 'hi'
                        ? "✓ *ऑर्डर होल्ड पर है*\n\nआराम से अपनी बाकी फ़ाइलें भेजें — सभी फ़ाइलें इसी ऑर्डर में जुड़ जाएँगी।\n\nसभी फ़ाइलें भेजने के बाद *done* लिखें।"
                        : "✓ *Order Held — Send Remaining Files*\n\nSend all your remaining files calmly — they will be merged safely.\n\nOnce every upload finishes, type *done* to continue.\n\n────────────\n\nतुमच्या बाकी फाईल्स आरामात पाठवा.\n\nसर्व पाठवून झाल्यावर *done* लिहून पाठवा.";
                    await this.sendMessageWithTyping(sender, { text: waitReply });
                    console.log(`[WA] Job ${activeJob.id} placed on ${activeJob.status} hold by user 'wait' command`);
                    return;
                }
            }

            // Resume order immediately when customer finishes slow multi-file upload and types 'done'
            const isDoneCommand = /^(done|finish|finished|all sent|all done|complete|completed|ho gaya|hogaya|zale|zala|झाले|हो गया|डन)$/i.test(text);
            if (isDoneCommand) {
                const allSenderJobs = Array.from(this.jobs.values()).filter(j => this.isSameSender(j.senderJid, sender));
                const activeJob = allSenderJobs.reverse().find(j =>
                    j.status === 'WAITING_FILES'
                    || j.status === 'APPEND_WAITING'
                    || j.status === 'APPEND_CONFIRMATION'
                    || j.status === 'DOWNLOADING'
                    || j.status === 'CONFIGURING'
                );
                if (activeJob) {
                    this._clearMergeNotifyTimer(activeJob.id);
                    const wasAppendHold = activeJob.status === 'APPEND_WAITING' || activeJob.status === 'APPEND_CONFIRMATION';
                    if (wasAppendHold) {
                        activeJob.status = 'APPEND_CONFIRMATION';
                    } else {
                        activeJob.status = 'CONFIGURING';
                    }
                    const { hadDownloading } = await this._flushOrQueuePendingBatch(sender);
                    const stillBusy = hadDownloading || activeJob.isDownloading || this._hasOtherDownloadingBatchForJob(activeJob.id);

                    if (wasAppendHold) {
                        if (stillBusy) {
                            activeJob._pendingDoneAfterDownload = true;
                            this.saveJobs();
                            this.broadcastJobs();
                            await this.sendMessageWithTyping(sender, {
                                text: activeJob.lang === 'hi'
                                    ? "✓ *फ़ाइलें डाउनलोड हो रही हैं*\n\nबाकी फ़ाइलें मिलते ही अगले विकल्प दिखेंगे।"
                                    : "✓ *Finishing Remaining Downloads*\n\nYour options will appear automatically once all files finish downloading.\n\nउरलेल्या फाईल्स डाउनलोड होताच पुढील पर्याय दिसतील."
                            });
                            return;
                        }
                        activeJob._pendingDoneAfterDownload = false;
                        activeJob.updatedAt = Date.now();
                        this.saveJobs();
                        this.broadcastJobs();
                        await this._sendFollowUpPoll(activeJob, sender);
                        return;
                    }

                    if (activeJob.settings?.copies > 0 && activeJob.pollStep === 0) {
                        activeJob.pollStep = 'CONFIRM';
                    }
                    this._refreshLiveJobMetrics(activeJob);
                    const pageReadiness = this._getLiveJobPagesState(activeJob);
                    const canAdvanceWhileDownloading = !stillBusy || pageReadiness.knownPagesReady;
                    if (!canAdvanceWhileDownloading) {
                        if (activeJob.pollStep === 'CONFIRM') {
                            activeJob._awaitingDownloadForConfirm = true;
                        } else {
                            activeJob.earlyPollSent = true;
                        }
                    } else {
                        activeJob._awaitingDownloadForConfirm = false;
                        if (stillBusy) activeJob.earlyPollSent = true;
                    }
                    activeJob.updatedAt = Date.now();
                    this.saveJobs();
                    this.broadcastJobs();
                    console.log(`[WA] Resuming job ${activeJob.id} via user 'done' command (pollStep=${activeJob.pollStep}, busy=${stillBusy}, knownPagesReady=${pageReadiness.knownPagesReady})`);
                    if (!canAdvanceWhileDownloading && activeJob.pollStep === 'CONFIRM') {
                        await this.sendMessageWithTyping(sender, {
                            text: activeJob.lang === 'hi'
                                ? "✓ *फ़ाइलें डाउनलोड हो रही हैं*\n\nडाउनलोड पूरा होते ही ऑर्डर सारांश अपने आप दिखेगा।"
                                : "✓ *Finishing Downloads*\n\nYour order summary will appear automatically once all files finish downloading.\n\nफाईल डाउनलोड पूर्ण होताच ऑर्डर सारांश आपोआप दिसेल."
                        });
                    } else {
                        await this.sendNextPoll(sender, activeJob.id);
                    }
                    return;
                }
            }

            const allConfiguring = Array.from(this.jobs.values()).filter(j =>
                this.isSameSender(j.senderJid, sender) && (j.status === 'CONFIGURING' || j.status === 'WAITING_FILES')
            );
            const job = allConfiguring.length > 0 ? allConfiguring[allConfiguring.length - 1] : null;
            // Accept copies at step 0 (quick default flow) AND step 4 (custom full flow)
            if (job && (job.pollStep === 0 || job.pollStep === 4)) {
                const copies = parseInt(text);
                if (!isNaN(copies) && copies > 0) {
                    this._clearMergeNotifyTimer(job.id);
                    const wasWaitingHold = job.status === 'WAITING_FILES';
                    const { hadDownloading } = await this._flushOrQueuePendingBatch(sender);
                    job.settings.copies = copies;
                    job.updatedAt = Date.now();
                    this._refreshLiveJobMetrics(job);

                    if (wasWaitingHold) {
                        // Stay in WAITING_FILES hold: save copies + flush ready files + remind to type 'done'
                        job.status = 'WAITING_FILES';
                        job._copiesSavedWhileWaiting = true;
                        this.saveJobs();
                        this.broadcastJobs();
                        const holdSavedMsg = job.lang === 'hi'
                            ? `✓ *कॉपी की संख्या सेव हुई (${copies})*\n\nऑर्डर अभी होल्ड पर है। बाकी फ़ाइलें भेजते रहें, और सभी अपलोड होने पर *done* लिखें।`
                            : `✓ *Copies Saved (${copies})*\n\nStill holding your order for more files. Keep sending files, and type *done* once all uploads finish.\n\n────────────\n\n*कॉपीज जतन केल्या (${copies})*\n\nअजून फाईल्स पाठवायच्या असल्यास पाठवत राहा, आणि सर्व पाठवून झाल्यावर *done* लिहून पाठवा.`;
                        await this.sendMessageWithTyping(sender, { text: holdSavedMsg });
                        console.log(`[WA] Saved copies=${copies} while job ${job.id} remains in WAITING_FILES hold`);
                        return;
                    }

                    job.status = 'CONFIGURING';
                    job.pollStep = 'CONFIRM';
                    const stillBusy = hadDownloading || job.isDownloading || this._hasOtherDownloadingBatchForJob(job.id);
                    const pageReadiness = this._getLiveJobPagesState(job);
                    if (stillBusy && !pageReadiness.knownPagesReady) {
                        job._awaitingDownloadForConfirm = true;
                        this.saveJobs();
                        this.broadcastJobs();
                        const waitConfirmMsg = job.lang === 'hi'
                            ? `✓ *कॉपी की संख्या सेव हुई (${copies})*\n\nबाकी फ़ाइलें अभी डाउनलोड हो रही हैं। सभी फ़ाइलें जुड़ते ही आपका ऑर्डर सारांश अपने आप दिखेगा।`
                            : `✓ *Copies Saved (${copies})*\n\nReceiving and merging your remaining files. Your order summary will appear automatically once all files are ready.\n\n────────────\n\nतुमच्या बाकी फाईल्स डाउनलोड होत आहेत. सर्व मिळाल्यानंतर ऑर्डर सारांश आपोआप दिसेल.`;
                        await this.sendMessageWithTyping(sender, { text: waitConfirmMsg });
                        console.log(`[WA] Copies=${copies} saved for job ${job.id}, waiting for unknown-page downloads before CONFIRM poll`);
                    } else {
                        job._awaitingDownloadForConfirm = false;
                        if (stillBusy) job.earlyPollSent = true;
                        this.saveJobs();
                        this.broadcastJobs();
                        console.log(`[WA] Copies set to ${copies}, advancing to CONFIRM poll for job ${job.id} (stillBusy=${stillBusy}, pages=${job.totalPages})`);
                        await this.sendNextPoll(sender, job.id);
                    }
                } else if (job.status === 'CONFIGURING') {
                    const d = DICT[job.lang || 'en_mr'] || DICT['en_mr'];
                    await this.sendMessageWithTyping(sender, { text: d.invalidNumber });
                }
            } else if (isSelfChat && !job && /^(hi|hello|hey|test|ping|help|start|print)$/i.test(text)) {
                await this.sendMessageWithTyping(sender, {
                    text: "✓ *PrintGet Bot Active*\n\nSend any PDF or image here to create a test print order and try the steps."
                });
                return;
            }
        }

        // Handle Poll Updates Manually (to bypass Baileys LID decryption bug)
        const pollUpdate = actualMsg?.pollUpdateMessage || msg.message?.pollUpdateMessage;
        if (pollUpdate) {
            console.log('[WA-DEBUG] Received pollUpdateMessage, attempting manual robust decryption');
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

                    // Also try own identities when voting inside "Message Yourself" self-chat
                    if (isSelfChat) {
                        const ownPhone = this._getOwnPhone();
                        const ownLid = this._getOwnLid();
                        if (ownPhone) {
                            possibleVoterJids.push(`${ownPhone}@s.whatsapp.net`, `${ownPhone}@lid`);
                        }
                        if (ownLid) {
                            possibleVoterJids.push(`${ownLid}@lid`, `${ownLid}@s.whatsapp.net`);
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
                                (j.status === 'CONFIGURING'
                                    || j.status === 'WAITING_FILES'
                                    || j.status === 'READY'
                                    || j.status === 'APPEND_CONFIRMATION'
                                    || j.status === 'APPEND_WAITING')
                                && this.isSameSender(j.senderJid, sender)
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
            if (batch._cancelled) {
                cleanupTempFiles(batch.files || []);
                batch.resolveDone?.(null);
                return;
            }

            // If an earlier batch from this sender was still finishing download when this batch started,
            // wait briefly for its jobId so rapid multi-file bursts merge cleanly, but cap wait so a
            // stalled/orphaned batch can never permanently deadlock future uploads.
            if (batch.waitForParentBatch && batch.waitForParentBatch !== batch.donePromise) {
                try {
                    const parentJobId = await Promise.race([
                        batch.waitForParentBatch,
                        new Promise((resolve) => setTimeout(() => resolve(null), PARENT_BATCH_WAIT_CAP_MS))
                    ]);
                    if (!batch.targetJobId && parentJobId) {
                        const parentJob = this.jobs.get(parentJobId);
                        if (parentJob && (parentJob.status === 'DOWNLOADING' || parentJob.status === 'CONFIGURING' || parentJob.status === 'WAITING_FILES')) {
                            batch.targetJobId = parentJobId;
                        }
                    }
                } catch {}
            }

            const validFiles = batch.files.filter(f => f.status === 'ready' && f.tempFilePath && fs.existsSync(f.tempFilePath));
            if (validFiles.length === 0) {
                cleanupTempFiles(batch.files);
                const failedJobId = batch.earlyJobId || batch.targetJobId;
                const existingFailedJob = failedJobId ? this.jobs.get(failedJobId) : null;
                if (existingFailedJob && this._isLocallyPaid(existingFailedJob)) {
                    existingFailedJob.isDownloading = false;
                    existingFailedJob.downloadError = 'File download failed or PDF was corrupted/locked. Ask customer to resend an unlocked copy without repaying.';
                    existingFailedJob.updatedAt = Date.now();
                    this._recordJobInSharedFilesHistory(existingFailedJob);
                    this.saveJobs();
                    this.broadcastJobs();
                    const dLabel = existingFailedJob.shopOrderNumber ? `WA - ${existingFailedJob.shopOrderNumber}` : `WA - ${existingFailedJob.id.slice(0, 8).toUpperCase()}`;
                    await this.sendMessageWithTyping(batch.senderJid, {
                        text: existingFailedJob.lang === 'hi'
                            ? `✓ *पेमेंट मिल चुका है (${dLabel})*\n\nक्षमा करें, आपकी फ़ाइल डाउनलोड/ओपन नहीं हो सकी (पासवर्ड लॉक या अधूरी फ़ाइल)।\n\nकृपया बिना दोबारा पेमेंट किए अपनी अनलॉक PDF यहाँ फिर से भेजें।`
                            : `✓ *Payment Received (${dLabel})*\n\nYour PDF could not be opened after download (corrupted or password-locked).\n\nPlease resend an unlocked copy here — *you do not need to pay again*.\n\n────────────\n\nतुमचे पेमेंट मिळाले आहे, पण फाईल ओपन होऊ शकली नाही. कृपया पुन्हा पेमेंट न करता अनलॉक फाईल पाठवा.`
                    });
                    batch.resolveDone?.(failedJobId);
                    return;
                }
                if (existingFailedJob && existingFailedJob.status === 'READY') {
                    this._markOrderExpiredAndClean(existingFailedJob, existingFailedJob.id, { reason: 'download_failed', notifyCustomer: false });
                    this.saveJobs();
                    this.broadcastJobs();
                } else if (batch.earlyJobId && this.jobs.has(batch.earlyJobId)) {
                    this.jobs.delete(batch.earlyJobId);
                    this.broadcastJobs();
                }
                await this.sendMessageWithTyping(batch.senderJid, { text: 'Unable to process your uploaded files. Please send unlocked PDFs or images and try again.' });
                batch.resolveDone?.(null);
                return;
            }

            const { PDFDocument } = require('pdf-lib');
            const skippedFiles = [];
            
            if (batch.targetJobId) {
                const job = this.jobs.get(batch.targetJobId);
                if (job) {
                    const isFollowUpTarget = !batch._isInitialOrderBatch && (
                        job.status === 'READY'
                        || job.status === 'PAID'
                        || job.status === 'COMPLETED'
                        || job.status === 'PRINTED'
                        || job.status === 'APPEND_CONFIRMATION'
                        || job.status === 'APPEND_WAITING'
                    );
                    if (isFollowUpTarget) {
                        if (!fs.existsSync(this.stagingDir)) fs.mkdirSync(this.stagingDir, { recursive: true });
                        const incomingBytes = validFiles.reduce((sum, f) => {
                            try { return sum + (fs.statSync(f.tempFilePath).size || 0); } catch { return sum; }
                        }, 0);
                        let existingPendingBytes = 0;
                        if (Array.isArray(job.pendingBundledFiles)) {
                            existingPendingBytes = job.pendingBundledFiles.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
                        } else if (job.pendingAppendPath && fs.existsSync(job.pendingAppendPath)) {
                            try { existingPendingBytes = fs.statSync(job.pendingAppendPath).size || 0; } catch {}
                        }

                        const useLargeBundleMode =
                            (Array.isArray(job.pendingBundledFiles) && job.pendingBundledFiles.length > 0) ||
                            (Array.isArray(job.bundledFiles) && job.bundledFiles.length > 0) ||
                            (existingPendingBytes + incomingBytes > LARGE_PDF_MERGE_LIMIT_BYTES);

                        let additionalPages = 0;
                        let mergedCount = 0;
                        const mergedNames = [];
                        const lockedSkippedFiles = [];

                        if (useLargeBundleMode) {
                            if (!Array.isArray(job.pendingBundledFiles)) {
                                job.pendingBundledFiles = [];
                                if (job.pendingAppendPath && fs.existsSync(job.pendingAppendPath)) {
                                    job.pendingBundledFiles.push({
                                        fileName: (job.pendingOriginalFileNames?.[0]) || path.basename(job.pendingAppendPath),
                                        filePath: job.pendingAppendPath,
                                        totalPages: job.pendingPagesCount || 1,
                                        fileSizeBytes: existingPendingBytes,
                                        fileSizeMB: (existingPendingBytes / (1024 * 1024)).toFixed(1)
                                    });
                                    delete job.pendingAppendPath;
                                }
                            }
                            for (let fIdx = 0; fIdx < validFiles.length; fIdx++) {
                                const file = validFiles[fIdx];
                                try {
                                    const entry = await this._saveFileIntoBundle(this.stagingDir, job.id, file, job.pendingBundledFiles.length);
                                    job.pendingBundledFiles.push(entry);
                                    additionalPages += entry.totalPages;
                                    mergedCount++;
                                    mergedNames.push(entry.fileName);
                                } catch (e) {
                                    console.error('[WA] Failed to stage large bundle file:', e);
                                    this._safeUnlink(file.tempFilePath, 'locked or invalid staged bundle file');
                                    if (this._isEncryptedPdfError(e)) lockedSkippedFiles.push(file.originalFileName);
                                    else skippedFiles.push(file.originalFileName);
                                }
                            }
                            cleanupTempFiles(validFiles);
                        } else {
                            let targetPdf;
                            job.pendingAppendPath = job.pendingAppendPath || require('path').join(this.stagingDir, `pending_${job.id}.pdf`);
                            if (fs.existsSync(job.pendingAppendPath)) {
                                const existingBytes = fs.readFileSync(job.pendingAppendPath);
                                targetPdf = await this._loadUnlockedPdfDoc(existingBytes);
                            } else {
                                targetPdf = await PDFDocument.create();
                            }

                            for (const file of validFiles) {
                                try {
                                    const fileBytes = fs.readFileSync(file.tempFilePath);
                                    const srcDoc = await this._loadUnlockedPdfDoc(fileBytes);
                                    const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                                    copiedPages.forEach(p => targetPdf.addPage(p));
                                    additionalPages += srcDoc.getPageCount();
                                    mergedCount++;
                                    mergedNames.push(file.originalFileName);
                                } catch (e) {
                                    console.error('[WA] Failed to merge file into pending batch PDF:', e);
                                    if (this._isEncryptedPdfError(e)) lockedSkippedFiles.push(file.originalFileName);
                                    else skippedFiles.push(file.originalFileName);
                                }
                            }
                            cleanupTempFiles(validFiles);

                            if (mergedCount > 0) {
                                const finalBuffer = await targetPdf.save();
                                fs.writeFileSync(job.pendingAppendPath, finalBuffer);
                            } else if (!fs.existsSync(job.pendingAppendPath)) {
                                delete job.pendingAppendPath;
                            }
                        }

                        job.isDownloading = this._hasOtherDownloadingBatchForJob(job.id, batch);
                        if (lockedSkippedFiles.length > 0) {
                            await this._sendLockedPdfRejection(batch.senderJid, lockedSkippedFiles, job.lang || 'en_mr');
                        }
                        if (skippedFiles.length > 0) {
                            await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Skipped unreadable file(s): ${skippedFiles.join(', ')}. Please resend a valid PDF.` });
                        }

                        if (mergedCount === 0) {
                            this.saveJobs();
                            this.broadcastJobs();
                            batch.resolveDone?.(job.id);
                            return;
                        }

                        job.pendingFilesCount = (job.pendingFilesCount || 0) + mergedCount;
                        job.pendingPagesCount = (job.pendingPagesCount || 0) + additionalPages;
                        job.pendingOriginalFileNames = this._appendUniqueFileNames(job.pendingOriginalFileNames, mergedNames);
                        job.updatedAt = Date.now();

                        if (!job._preAppendStatus && (job.status === 'READY' || job.status === 'PAID' || job.status === 'COMPLETED' || job.status === 'PRINTED')) {
                            job._preAppendStatus = job.status;
                        }

                        if (job.status === 'APPEND_WAITING') {
                            this.saveJobs();
                            this.broadcastJobs();
                            if (job._pendingDoneAfterDownload && !job.isDownloading && !this._getPendingBatchForSender(batch.senderJid)) {
                                job._pendingDoneAfterDownload = false;
                                job.status = 'APPEND_CONFIRMATION';
                                this.saveJobs();
                                this.broadcastJobs();
                                await this._sendFollowUpPoll(job, batch.senderJid);
                            } else {
                                this._scheduleMergeNoticeUpdate(job, batch.senderJid, { refreshConfirmPoll: false, delayMs: 1800 });
                            }
                        } else {
                            const wasAlreadyConfirming = job.status === 'APPEND_CONFIRMATION';
                            job.status = 'APPEND_CONFIRMATION';
                            this.saveJobs();
                            this.broadcastJobs();
                            if (!wasAlreadyConfirming) {
                                await this._sendFollowUpPoll(job, batch.senderJid);
                            } else {
                                this._scheduleMergeNoticeUpdate(job, batch.senderJid, { refreshConfirmPoll: false, delayMs: 1500 });
                            }
                        }
                        batch.resolveDone?.(job.id);
                        return;
                    }

                    // Append to active job (keep >25 MB bundles separate on disk with shared edit support!)
                    const hasExistingFile = Boolean(job.filePath && fs.existsSync(job.filePath));
                    const incomingBytes = validFiles.reduce((sum, f) => {
                        try { return sum + (fs.statSync(f.tempFilePath).size || 0); } catch { return sum; }
                    }, 0);
                    let existingSize = 0;
                    if (Array.isArray(job.bundledFiles) && job.bundledFiles.length > 0) {
                        existingSize = job.bundledFiles.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
                    } else if (hasExistingFile) {
                        try { existingSize = fs.statSync(job.filePath).size || 0; } catch {}
                    }

                    const appendAsSeparateBundle =
                        (Array.isArray(job.bundledFiles) && job.bundledFiles.length > 0) ||
                        (hasExistingFile && (existingSize + incomingBytes > LARGE_PDF_MERGE_LIMIT_BYTES));

                    let mergedCount = 0;
                    const mergedNames = [];
                    const lockedSkippedFiles = [];

                    if (appendAsSeparateBundle) {
                        if (!Array.isArray(job.bundledFiles) || job.bundledFiles.length === 0) {
                            const basePages = hasExistingFile
                                ? (job._finalizedPages || job.totalPages || await this._countPdfPagesFast(job.filePath).catch(() => 1))
                                : 0;
                            job.bundledFiles = hasExistingFile
                                ? [{
                                    fileName: (job.originalFileNames?.[0]) || job.fileName || 'Document_1.pdf',
                                    filePath: job.filePath,
                                    totalPages: Math.max(1, Number(basePages) || 1),
                                    fileSizeBytes: existingSize,
                                    fileSizeMB: (existingSize / (1024 * 1024)).toFixed(1)
                                }]
                                : [];
                        }
                        for (let fIdx = 0; fIdx < validFiles.length; fIdx++) {
                            const file = validFiles[fIdx];
                            try {
                                const entry = await this._saveFileIntoBundle(this.tempDir, job.id, file, job.bundledFiles.length);
                                job.bundledFiles.push(entry);
                                mergedCount++;
                                mergedNames.push(entry.fileName);
                            } catch (e) {
                                console.error('[WA] Failed to add file to active bundle:', e);
                                this._safeUnlink(file.tempFilePath, 'locked/invalid bundle file');
                                if (this._isEncryptedPdfError(e)) lockedSkippedFiles.push(file.originalFileName);
                                else skippedFiles.push(file.originalFileName);
                            }
                        }
                        cleanupTempFiles(validFiles);
                        if (mergedCount > 0 && job.bundledFiles.length > 0) {
                            job._finalizedPages = job.bundledFiles.reduce((sum, f) => sum + (Number(f.totalPages) || 1), 0);
                            job._mergedFilesCount = job.bundledFiles.length;
                            job.originalFileNames = this._appendUniqueFileNames(job.originalFileNames, mergedNames);
                            job.filePath = job.bundledFiles[0].filePath;
                            job.fileName = job.bundledFiles.length > 1
                                ? `${job.bundledFiles[0].fileName} (+${job.bundledFiles.length - 1} Combined)`
                                : job.bundledFiles[0].fileName;
                            const totalBundleBytes = job.bundledFiles.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
                            job.downloadBytes = totalBundleBytes;
                            job.totalBytes = totalBundleBytes;
                        }
                    } else {
                        let targetPdf;
                        if (hasExistingFile) {
                            const existingBytes = fs.readFileSync(job.filePath);
                            targetPdf = await this._loadUnlockedPdfDoc(existingBytes);
                        } else {
                            targetPdf = await PDFDocument.create();
                        }

                        for (const file of validFiles) {
                            try {
                                const fileBytes = fs.readFileSync(file.tempFilePath);
                                const srcDoc = await this._loadUnlockedPdfDoc(fileBytes);
                                const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                                copiedPages.forEach(p => targetPdf.addPage(p));
                                mergedCount++;
                                mergedNames.push(file.originalFileName);
                            } catch (e) {
                                console.error('[WA] Failed to merge file into active batch PDF:', e);
                                if (this._isEncryptedPdfError(e)) lockedSkippedFiles.push(file.originalFileName);
                                else skippedFiles.push(file.originalFileName);
                            }
                        }
                        cleanupTempFiles(validFiles);

                        if (mergedCount > 0) {
                            job._finalizedPages = targetPdf.getPageCount();
                            const prevMerged = hasExistingFile ? (job._mergedFilesCount ?? job.filesCount ?? 1) : 0;
                            job._mergedFilesCount = prevMerged + mergedCount;
                            job.originalFileNames = this._appendUniqueFileNames(job.originalFileNames, mergedNames);
                            job.fileName = `${job._mergedFilesCount}_Files_Merged.pdf`;
                            if (!job.filePath) {
                                job.filePath = require('path').join(this.tempDir, `${job.id}_${job.fileName}`);
                            }
                            const finalBuffer = await targetPdf.save();
                            fs.writeFileSync(job.filePath, finalBuffer);
                        }
                    }

                    if (lockedSkippedFiles.length > 0) {
                        await this._sendLockedPdfRejection(batch.senderJid, lockedSkippedFiles, job.lang || 'en_mr');
                    }

                    if (mergedCount === 0) {
                        job.isDownloading = this._hasOtherDownloadingBatchForJob(job.id, batch);
                        this.saveJobs();
                        this.broadcastJobs();
                        if (skippedFiles.length > 0) {
                            await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Could not read ${skippedFiles.join(', ')}. Please send a valid, unlocked PDF.` });
                        }
                        batch.resolveDone?.(job.id);
                        return;
                    }

                    job.isDownloading = this._hasOtherDownloadingBatchForJob(job.id, batch);
                    if (!job.isDownloading && (!Array.isArray(job.bundledFiles) || job.bundledFiles.length === 0)) {
                        let mergedSize = 0;
                        try { mergedSize = fs.statSync(job.filePath).size || 0; } catch {}
                        job.downloadProgress = 100;
                        job.downloadBytes = mergedSize;
                        job.totalBytes = mergedSize;
                    } else if (!job.isDownloading) {
                        job.downloadProgress = 100;
                    }
                    this._refreshLiveJobMetrics(job);
                    job.updatedAt = Date.now();

                    const alreadyPaidJob = this._isLocallyPaid(job);
                    if (this.shopConfig && this.shopConfig.shopId) {
                        const recipeJson = this._buildSupabaseRecipeJson(job);
                        const patchPayload = alreadyPaidJob
                            ? { filename: job.fileName }
                            : { total_pages: job.totalPages, filename: job.fileName, ...(recipeJson ? { recipe: recipeJson } : {}) };
                        this._enqueueSupabaseJobOp(job.id, () =>
                            supabase.from('print_jobs').update(patchPayload).eq('id', job.id)
                        ).catch(() => {});
                    }

                    if (skippedFiles.length > 0) {
                        await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Skipped unreadable file(s): ${skippedFiles.join(', ')}` });
                    }
                    
                    const stillReceiving = job.isDownloading || Boolean(this._getPendingBatchForSender(batch.senderJid));
                    if (job.status === 'WAITING_FILES') {
                        // Hold stays open (no 5-minute cutoff) and updates one single status bubble cleanly
                        this.saveJobs();
                        this.broadcastJobs();
                        this._scheduleMergeNoticeUpdate(job, batch.senderJid, { refreshConfirmPoll: false });
                    } else if (job.status === 'CONFIGURING') {
                        if (job.awaitingDownloadForReady && !stillReceiving) {
                            job.awaitingDownloadForReady = false;
                            if (job.pendingConfirmAction === 'NEED_EDIT') {
                                job.settings.needsEdit = true;
                            }
                            delete job.pendingConfirmAction;
                            job.status = 'READY';
                            job.forcePaymentResend = Date.now();
                            this.saveJobs();
                            this.broadcastJobs();
                            this._sendPaymentLinkDirect(job, batch.senderJid).catch(err => console.error('[WA] Direct payment error:', err));
                        } else if (job._awaitingDownloadForConfirm && !stillReceiving) {
                            job._awaitingDownloadForConfirm = false;
                            this.saveJobs();
                            this.broadcastJobs();
                            this._scheduleMergeNoticeUpdate(job, batch.senderJid, { refreshConfirmPoll: true, delayMs: 800 });
                        } else {
                            this.saveJobs();
                            this.broadcastJobs();
                            this._scheduleMergeNoticeUpdate(job, batch.senderJid, { refreshConfirmPoll: job.pollStep === 'CONFIRM' });
                        }
                    } else {
                        this.saveJobs();
                        this.broadcastJobs();
                    }
                    console.log(`[WA] Appended ${mergedCount} files to job ${job.id} (merged=${job._mergedFilesCount}, total=${job.filesCount})`);
                    this._recordJobInSharedFilesHistory(job);
                    batch.resolveDone?.(job.id);
                    return;
                }
            }

            // Create or finalize job (reusing earlyJobId when created at intake)
            const jobId = batch.earlyJobId || require('crypto').randomUUID();
            let finalFileName = validFiles[0].originalFileName.replace(/\.[^.]+$/, '.pdf');
            let filePath = require('path').join(this.tempDir, `${jobId}_${finalFileName.replace(/[^a-zA-Z0-9._-]/g, '_')}`);
            let totalPages = 1;
            let mergedCount = 0;
            const finalizedNames = [];

            let bundledEntries = null;
            const lockedSkippedFiles = [];

            if (validFiles.length === 1) {
                // Move streamed single file directly and count pages cleanly (strictly rejecting locked PDFs)
                const singlePath = validFiles[0].tempFilePath;
                try {
                    totalPages = await this._countPdfPagesFast(singlePath, validFiles[0].reportedPages || 0);
                    mergedCount = 1;
                    finalizedNames.push(validFiles[0].originalFileName);
                } catch (e) {
                    console.error('[WA] Failed to parse single PDF:', e);
                    cleanupTempFiles(validFiles);
                    if (batch.earlyJobId && this.jobs.has(batch.earlyJobId)) {
                        this.jobs.delete(batch.earlyJobId);
                        this.broadcastJobs();
                    }
                    if (this._isEncryptedPdfError(e)) {
                        await this._sendLockedPdfRejection(batch.senderJid, [validFiles[0].originalFileName], 'en_mr');
                    } else {
                        await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Could not read "${validFiles[0].originalFileName}". Please send an unlocked, valid PDF.` });
                    }
                    batch.resolveDone?.(null);
                    return;
                }
                fs.renameSync(singlePath, filePath);
            } else {
                const incomingBytes = validFiles.reduce((sum, f) => {
                    try { return sum + (fs.statSync(f.tempFilePath).size || 0); } catch { return sum; }
                }, 0);

                if (incomingBytes > LARGE_PDF_MERGE_LIMIT_BYTES) {
                    // Keep large multi-PDF batches separate on disk to prevent RAM exhaustion, priced together
                    bundledEntries = [];
                    for (let fIdx = 0; fIdx < validFiles.length; fIdx++) {
                        const file = validFiles[fIdx];
                        try {
                            const entry = await this._saveFileIntoBundle(this.tempDir, jobId, file, fIdx);
                            bundledEntries.push(entry);
                            mergedCount++;
                            finalizedNames.push(entry.fileName);
                            totalPages += entry.totalPages;
                        } catch (e) {
                            console.error('[WA] Failed to prepare large bundle PDF:', e);
                            this._safeUnlink(file.tempFilePath, 'locked/invalid bundle file');
                            if (this._isEncryptedPdfError(e)) lockedSkippedFiles.push(file.originalFileName);
                            else skippedFiles.push(file.originalFileName);
                        }
                    }
                    cleanupTempFiles(validFiles);

                    if (lockedSkippedFiles.length > 0) {
                        await this._sendLockedPdfRejection(batch.senderJid, lockedSkippedFiles, 'en_mr');
                    }

                    if (mergedCount === 0) {
                        if (batch.earlyJobId && this.jobs.has(batch.earlyJobId)) {
                            this.jobs.delete(batch.earlyJobId);
                            this.broadcastJobs();
                        }
                        if (skippedFiles.length > 0) {
                            await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Could not read your PDF files (${skippedFiles.join(', ')}).` });
                        }
                        batch.resolveDone?.(null);
                        return;
                    }

                    filePath = bundledEntries[0].filePath;
                    finalFileName = bundledEntries.length > 1
                        ? `${bundledEntries[0].fileName} (+${bundledEntries.length - 1} Combined)`
                        : bundledEntries[0].fileName;
                } else {
                    finalFileName = `${validFiles.length}_Files_Merged.pdf`;
                    filePath = require('path').join(this.tempDir, `${jobId}_${finalFileName}`);
                    const mergedPdf = await PDFDocument.create();

                    for (const file of validFiles) {
                        try {
                            const fileBytes = fs.readFileSync(file.tempFilePath);
                            const srcDoc = await this._loadUnlockedPdfDoc(fileBytes);
                            const copiedPages = await mergedPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                            copiedPages.forEach(p => mergedPdf.addPage(p));
                            mergedCount++;
                            finalizedNames.push(file.originalFileName);
                        } catch (e) {
                            console.error('[WA] Failed to merge a file into batch PDF:', e);
                            if (this._isEncryptedPdfError(e)) lockedSkippedFiles.push(file.originalFileName);
                            else skippedFiles.push(file.originalFileName);
                        }
                    }
                    cleanupTempFiles(validFiles);

                    if (lockedSkippedFiles.length > 0) {
                        await this._sendLockedPdfRejection(batch.senderJid, lockedSkippedFiles, 'en_mr');
                    }

                    if (mergedCount === 0) {
                        if (batch.earlyJobId && this.jobs.has(batch.earlyJobId)) {
                            this.jobs.delete(batch.earlyJobId);
                            this.broadcastJobs();
                        }
                        if (skippedFiles.length > 0) {
                            await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Could not read your PDF files (${skippedFiles.join(', ')}). Please send unlocked PDFs.` });
                        }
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
            }

            if (skippedFiles.length > 0) {
                await this.sendMessageWithTyping(batch.senderJid, { text: `Note: Skipped unreadable file(s): ${skippedFiles.join(', ')}` });
            }

            let actualSize = 0;
            if (Array.isArray(bundledEntries) && bundledEntries.length > 0) {
                actualSize = bundledEntries.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
            } else {
                try { actualSize = fs.statSync(filePath).size || 0; } catch {}
            }

            const existingEarlyJob = this.jobs.get(jobId);
            const alreadyPolledEarly = Boolean(existingEarlyJob?.earlyPollSent);
            const wasHeldWaiting = existingEarlyJob?.status === 'WAITING_FILES';
            const wasSettledOrReady = Boolean(existingEarlyJob && (this._isLocallyPaid(existingEarlyJob) || existingEarlyJob.status === 'READY'));

            const job = existingEarlyJob ? existingEarlyJob : {
                id: jobId,
                sender: batch.senderName,
                phoneNumber: batch.phoneNumber,
                senderJid: batch.senderJid,
                dpUrl: null,
                pollStep: 0,
                settings: {},
                _trackMidChatExpiry: true,
                timestamp: Date.now()
            };

            const priorPagesEstimate = Number(job.totalPages || 0);
            if (batch.phoneNumber && batch.phoneNumber !== 'Resolving...') {
                job.phoneNumber = batch.phoneNumber;
            }
            job.fileName = finalFileName;
            job.originalFileNames = this._appendUniqueFileNames(job.originalFileNames, finalizedNames);
            job.filePath = filePath;
            if (Array.isArray(bundledEntries) && bundledEntries.length > 1) {
                job.bundledFiles = bundledEntries;
            }
            job._finalizedPages = totalPages;
            job._mergedFilesCount = mergedCount;
            job.isDownloading = this._hasOtherDownloadingBatchForJob(jobId, batch);
            job.downloadProgress = job.isDownloading ? (job.downloadProgress || 50) : 100;
            job.downloadBytes = actualSize;
            job.totalBytes = actualSize;
            this._refreshLiveJobMetrics(job);
            if (job.totalPages <= 0) job.totalPages = totalPages;
            job.updatedAt = Date.now();
            if (wasSettledOrReady) {
                // Keep READY / PAID / COMPLETED / PRINTED status intact when background download finishes
            } else if (wasHeldWaiting) {
                job.status = 'WAITING_FILES';
            } else if (!alreadyPolledEarly && !job._awaitingDownloadForConfirm && job.pollStep !== 'CONFIRM') {
                job.status = 'CONFIGURING';
                job.pollStep = 0;
            } else if (job.status === 'DOWNLOADING') {
                job.status = 'CONFIGURING';
            }
            
            this.jobs.set(jobId, job);
            this._recordJobInSharedFilesHistory(job);
            this.saveJobs();
            this.broadcastJobs();
            batch.resolveDone?.(jobId);

            if (!job.dpUrl && typeof this.sock?.profilePictureUrl === 'function') {
                Promise.resolve(this.sock.profilePictureUrl(batch.senderJid, 'image')).then((url) => {
                    if (url) {
                        job.dpUrl = url;
                        this.broadcastJobs();
                    }
                }).catch(() => {});
            }

            // SUPABASE INITIAL INSERT / UPDATE (serialized per job ID; never overwrite settled paid totals)
            if (wasSettledOrReady) {
                if (this.shopConfig && this.shopConfig.shopId) {
                    const patchPayload = this._isLocallyPaid(job)
                        ? { filename: job.fileName }
                        : { filename: job.fileName, total_pages: job.totalPages };
                    this._enqueueSupabaseJobOp(job.id, () =>
                        supabase.from('print_jobs').update(patchPayload).eq('id', job.id)
                    ).catch(() => {});
                }
            } else {
                this._upsertJobToSupabaseAsync(job);
            }

            const stillDownloadingMore = job.isDownloading || Boolean(this._getPendingBatchForSender(batch.senderJid));
            const confirmAlreadyShownAccurate = Boolean(
                job.pollStep === 'CONFIRM'
                && job._confirmSentWithExactPages
                && priorPagesEstimate === totalPages
            );
            if (wasSettledOrReady) {
                // Payment link already sent or order already paid; desktop card is now unlocked to print
            } else if (wasHeldWaiting) {
                this._scheduleMergeNoticeUpdate(job, batch.senderJid, { refreshConfirmPoll: false, delayMs: 1200 });
            } else if (alreadyPolledEarly || job.awaitingDownloadForReady || job._awaitingDownloadForConfirm || confirmAlreadyShownAccurate) {
                if (job.awaitingDownloadForReady && !stillDownloadingMore) {
                    job.awaitingDownloadForReady = false;
                    if (job.pendingConfirmAction === 'NEED_EDIT') {
                        job.settings.needsEdit = true;
                    }
                    delete job.pendingConfirmAction;
                    job.status = 'READY';
                    job.forcePaymentResend = Date.now();
                    this.saveJobs();
                    this.broadcastJobs();
                    console.log(`[WA] Download finished for early-confirmed job ${job.id}, sending payment link now.`);
                    this._sendPaymentLinkDirect(job, batch.senderJid).catch(err => console.error('[WA] Direct payment error:', err));
                } else if ((job._awaitingDownloadForConfirm || (job.pollStep === 'CONFIRM' && (!job._confirmSentWithExactPages || priorPagesEstimate !== totalPages))) && job.status === 'CONFIGURING' && !stillDownloadingMore) {
                    job._awaitingDownloadForConfirm = false;
                    this.saveJobs();
                    console.log(`[WA] Download finished while customer on CONFIRM step — updating summary with ${totalPages} pages.`);
                    this.sendNextPoll(batch.senderJid, jobId);
                }
            } else {
                this.sendNextPoll(batch.senderJid, jobId);
            }
            
        } catch (err) {
            console.error('[WA] Failed to finalize batch merge:', err);
            cleanupTempFiles(batch.files || []);
            batch.resolveDone?.(null);
            await this.sendMessageWithTyping(batch.senderJid, { text: 'Unable to combine your uploaded files. Please try sending them again.' });
        } finally {
            for (const [s, b] of Array.from(this.inFlightBatches.entries())) {
                if (b === batch) this.inFlightBatches.delete(s);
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

        if (job.status === 'APPEND_CONFIRMATION' || job.status === 'APPEND_WAITING') {
            const voteAction = mapOptionToStandard(selectedOption);
            const isMergeChoice = voteAction === 'FOLLOWUP_MERGE' || voteAction === 'Yes';
            const isWaitChoice = voteAction === 'FOLLOWUP_WAIT';
            const isNewOrderChoice = voteAction === 'FOLLOWUP_NEW' || voteAction === 'No';

            if (isWaitChoice) {
                job.status = 'APPEND_WAITING';
                this.saveJobs();
                this.broadcastJobs();
                const holdMsg = job.lang === 'hi'
                    ? "✓ *नई फ़ाइलें होल्ड पर हैं*\n\nआराम से अपनी बाकी फ़ाइलें भेजें। सभी अपलोड होने पर *done* लिखें।"
                    : "✓ *Holding New Files — Take Your Time*\n\nSend all your remaining files calmly.\nWhen every upload finishes, type *done* to continue.\n\n────────────\n\nतुमच्या बाकी फाईल्स आरामात पाठवा.\n\nसर्व पाठवून झाल्यावर *done* लिहून पाठवा.";
                await this.sendMessageWithTyping(sender, { text: holdMsg });
                return;
            }

            const { hadDownloading } = await this._flushOrQueuePendingBatch(sender);
            if (hadDownloading || job.isDownloading || this._hasOtherDownloadingBatchForJob(job.id)) {
                const waitMoreMsg = job.lang === 'hi'
                    ? "कुछ फ़ाइलें अभी डाउनलोड हो रही हैं। डाउनलोड पूरा होते ही कृपया दोबारा चुनें।"
                    : "Some files are still downloading — please wait a few seconds for them to finish, then select an option.\n\nकाही फाईल्स अद्याप डाउनलोड होत आहेत — कृपया थोडा वेळ थांबून पुन्हा पर्याय निवडा.";
                await this.sendMessageWithTyping(sender, { text: waitMoreMsg });
                return;
            }

            const paid = await this._isJobPaid(job);
            const baseStatus = job._preAppendStatus || (paid ? 'PAID' : 'READY');

            if (isMergeChoice) {
                if (!paid) {
                    // Unpaid order -> merge staged files (or combine as separate bundle entries if >25 MB) & issue updated link
                    try {
                        const pendingBundled = Array.isArray(job.pendingBundledFiles) ? job.pendingBundledFiles.filter(f => f?.filePath && fs.existsSync(f.filePath)) : [];
                        const hasPendingSingle = Boolean(job.pendingAppendPath && fs.existsSync(job.pendingAppendPath));
                        const hasExistingFile = Boolean(job.filePath && fs.existsSync(job.filePath));
                        let existingSize = 0;
                        if (Array.isArray(job.bundledFiles) && job.bundledFiles.length > 0) {
                            existingSize = job.bundledFiles.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
                        } else if (hasExistingFile) {
                            try { existingSize = fs.statSync(job.filePath).size || 0; } catch {}
                        }
                        let pendingSize = pendingBundled.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
                        if (hasPendingSingle) {
                            try { pendingSize += fs.statSync(job.pendingAppendPath).size || 0; } catch {}
                        }

                        const combineAsBundle =
                            pendingBundled.length > 0 ||
                            (Array.isArray(job.bundledFiles) && job.bundledFiles.length > 0) ||
                            (existingSize + pendingSize > LARGE_PDF_MERGE_LIMIT_BYTES);

                        if (combineAsBundle) {
                            if (!Array.isArray(job.bundledFiles) || job.bundledFiles.length === 0) {
                                job.bundledFiles = hasExistingFile
                                    ? [{
                                        fileName: (job.originalFileNames?.[0]) || job.fileName || 'Document_1.pdf',
                                        filePath: job.filePath,
                                        totalPages: job.totalPages || 1,
                                        fileSizeBytes: existingSize,
                                        fileSizeMB: (existingSize / (1024 * 1024)).toFixed(1)
                                    }]
                                    : [];
                            }
                            if (pendingBundled.length > 0) {
                                for (let i = 0; i < pendingBundled.length; i++) {
                                    const bf = pendingBundled[i];
                                    const safeBase = path.basename(bf.fileName || `Part_${i + 1}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
                                    const destPath = path.join(this.tempDir, `${job.id}_b${Date.now().toString(36)}_${i}_${safeBase}`);
                                    try { fs.renameSync(bf.filePath, destPath); } catch {
                                        fs.copyFileSync(bf.filePath, destPath);
                                        this._safeUnlink(bf.filePath, 'merged pending bundle');
                                    }
                                    job.bundledFiles.push({
                                        fileName: bf.fileName,
                                        filePath: destPath,
                                        totalPages: bf.totalPages || 1,
                                        fileSizeBytes: bf.fileSizeBytes || 0,
                                        fileSizeMB: bf.fileSizeMB || ((bf.fileSizeBytes || 0) / (1024 * 1024)).toFixed(1)
                                    });
                                }
                                delete job.pendingBundledFiles;
                            } else if (hasPendingSingle) {
                                const safeBase = path.basename((job.pendingOriginalFileNames?.[0]) || `Added_${job.bundledFiles.length + 1}.pdf`).replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 60);
                                const destPath = path.join(this.tempDir, `${job.id}_b${Date.now().toString(36)}_${safeBase}`);
                                try { fs.renameSync(job.pendingAppendPath, destPath); } catch {
                                    fs.copyFileSync(job.pendingAppendPath, destPath);
                                    this._safeUnlink(job.pendingAppendPath, 'merged pending into bundle');
                                }
                                delete job.pendingAppendPath;
                                job.bundledFiles.push({
                                    fileName: (job.pendingOriginalFileNames?.[0]) || safeBase,
                                    filePath: destPath,
                                    totalPages: job.pendingPagesCount || 1,
                                    fileSizeBytes: pendingSize,
                                    fileSizeMB: (pendingSize / (1024 * 1024)).toFixed(1)
                                });
                            }

                            job.filePath = job.bundledFiles[0].filePath;
                            job.totalPages = job.bundledFiles.reduce((s, f) => s + (Number(f.totalPages) || 1), 0);
                            job._mergedFilesCount = job.bundledFiles.length;
                            job.filesCount = job.bundledFiles.length;
                            job.fileName = job.bundledFiles.length > 1
                                ? `${job.bundledFiles[0].fileName} (+${job.bundledFiles.length - 1} Combined)`
                                : job.bundledFiles[0].fileName;
                            const totalBytes = job.bundledFiles.reduce((s, f) => s + (Number(f.fileSizeBytes) || 0), 0);
                            job.downloadBytes = totalBytes;
                            job.totalBytes = totalBytes;
                        } else {
                            let targetPdf;
                            if (hasExistingFile) {
                                const existingBytes = fs.readFileSync(job.filePath);
                                targetPdf = await this._loadUnlockedPdfDoc(existingBytes);
                            } else {
                                targetPdf = await PDFDocument.create();
                            }

                            if (hasPendingSingle) {
                                const existingPendingBytes = fs.readFileSync(job.pendingAppendPath);
                                const srcDoc = await this._loadUnlockedPdfDoc(existingPendingBytes);
                                const copiedPages = await targetPdf.copyPages(srcDoc, srcDoc.getPageIndices());
                                copiedPages.forEach(p => targetPdf.addPage(p));
                                this._safeUnlink(job.pendingAppendPath, 'merged into unpaid job');
                                delete job.pendingAppendPath;
                            }

                            const addedFiles = job.pendingFilesCount || 1;
                            const prevMerged = job._mergedFilesCount ?? job.filesCount ?? 1;
                            job._mergedFilesCount = prevMerged + addedFiles;
                            job.filesCount = job._mergedFilesCount;
                            job.fileName = `${job.filesCount}_Files_Merged.pdf`;
                            job.totalPages = targetPdf.getPageCount();
                            if (!job.filePath) {
                                job.filePath = path.join(this.tempDir, `${job.id}_${job.fileName}`);
                            }

                            const finalBuffer = await targetPdf.save();
                            fs.writeFileSync(job.filePath, finalBuffer);
                            job.downloadBytes = finalBuffer.length;
                            job.totalBytes = finalBuffer.length;
                        }

                        delete job.pendingPagesCount;
                        delete job.pendingFilesCount;
                        job.originalFileNames = this._appendUniqueFileNames(job.originalFileNames, job.pendingOriginalFileNames);
                        delete job.pendingOriginalFileNames;
                        delete job._preAppendStatus;

                        job.status = 'READY';
                        job.forcePaymentResend = Date.now();
                        this._recordJobInSharedFilesHistory(job);
                        this.saveJobs();
                        this.broadcastJobs();
                        console.log(`[WA] Combined follow-up files into unpaid job ${job.id}, sending updated payment link`);
                        await this._sendPaymentLinkDirect(job, sender);
                    } catch (err) {
                        console.error('[WA] Failed to process unpaid follow-up merge:', err);
                        if (this._isEncryptedPdfError(err)) {
                            await this._sendLockedPdfRejection(sender, job.pendingOriginalFileNames || [], job.lang || 'en_mr');
                        } else {
                            await this.sendMessageWithTyping(sender, { text: "Unable to add files to the order right now. Please try again." });
                        }
                    }
                } else {
                    // Already Paid -> preserve paid job untouched; create new order with same print settings and send new bill
                    const newJob = this._buildNewJobFromPendingAppend(job, {
                        reuseSettings: true,
                        status: 'READY',
                        pollStep: 'CONFIRM'
                    });
                    if (!newJob) {
                        job.status = baseStatus;
                        delete job._preAppendStatus;
                        this.saveJobs();
                        this.broadcastJobs();
                        await this.sendMessageWithTyping(sender, { text: "Unable to locate the uploaded file. Please send it again to start a new order." });
                        return;
                    }
                    this.saveJobs();
                    this.broadcastJobs();
                    this._upsertJobToSupabaseAsync(newJob);

                    const paidNotice = newJob.lang === 'hi'
                        ? "✓ *पिछला ऑर्डर पहले से पेड है*\n\nपिछले ऑर्डर में अब फ़ाइलें नहीं जुड़ सकतीं, इसलिए उन्हीं प्रिंट सेटिंग के साथ नया ऑर्डर बनाया गया है।\n\nनीचे नया पेमेंट लिंक देखें:"
                        : "✓ *Previous Order Already Paid*\n\nYour earlier order was already paid, so a *separate new order* has been created using your same print settings.\n\n────────────\n\nतुमची आधीची ऑर्डर आधीच पेड आहे, त्यामुळे त्याच प्रिंट सेटिंग्जसह नवीन स्वतंत्र ऑर्डर तयार केली आहे.";
                    await this.sendMessageWithTyping(sender, { text: paidNotice });
                    await this._sendPaymentLinkDirect(newJob, sender);
                }
                return;
            }

            if (isNewOrderChoice) {
                if (paid) {
                    const newJob = this._buildNewJobFromPendingAppend(job, {
                        reuseSettings: false,
                        status: 'CONFIGURING',
                        pollStep: 0
                    });
                    this.saveJobs();
                    this.broadcastJobs();
                    if (newJob) {
                        this._upsertJobToSupabaseAsync(newJob);
                        await this.sendNextPoll(sender, newJob.id);
                    }
                } else {
                    // Keep staged files safe; remind customer to pay previous order, merge above, or type cancel
                    job.status = 'APPEND_CONFIRMATION';
                    this.saveJobs();
                    this.broadcastJobs();
                    const unpaidReminder = job.lang === 'hi'
                        ? "*पिछला ऑर्डर अभी अनपेड है*\n\nनया ऑर्डर शुरू करने के लिए पहले पिछले ऑर्डर का पेमेंट करें — या ऊपर *पिछले ऑर्डर में जोड़ें* चुनें।\n\nपिछला ऑर्डर रद्द करने के लिए *cancel* लिखें।"
                        : "*Previous Order Not Paid Yet*\n\nYour previous order is still unpaid. Please complete its payment first to start a new order — or select *Merge with previous order* above.\n\nTo delete the previous unpaid order and start fresh with these files, type *cancel*.\n\n────────────\n\nतुमच्या आधीच्या ऑर्डरचे पेमेंट अद्याप बाकी आहे. नवीन ऑर्डरसाठी आधी ती पे करा, वरचा *Merge* पर्याय निवडा, किंवा आधीची ऑर्डर रद्द करण्यासाठी *cancel* लिहा.";
                    await this.sendMessageWithTyping(sender, { text: unpaidReminder });
                }
                return;
            }
            return;
        }

        if (this._isLocallyPaid(job) || job.status === 'PAID' || job.status === 'COMPLETED' || job.status === 'PRINTED') {
            await this.sendMessageWithTyping(sender, { text: "This order has already been paid and finalized. Send a new file anytime for a new order." });
            return;
        }

        if (selectedOption.includes('Start again') || selectedOption.includes('पुन्हा सुरू करा') || selectedOption.includes('फिर से शुरू करें')) {
            this._abortBatchesForSenderOrJob(sender);
            // Delete all active unpaid jobs for this sender to prevent ghost jobs from eating new files
            for (const [id, j] of Array.from(this.jobs.entries())) {
                if (this.isSameSender(j.senderJid, sender)) {
                    if (!this._isLocallyPaid(j) && j.status !== 'CANCELLED') {
                        this._clearUnpaidExpiryTimer(id);
                        this._deleteJobFiles(j, id, 'start again');
                        this._deleteUnpaidSupabaseJobAsync(id);
                        j.status = 'CANCELLED';
                        j.cancelledAt = Date.now();
                    }
                }
            }
            this.saveJobs();
            this.broadcastJobs();
            await this.sendMessageWithTyping(sender, { text: "Order Cancelled. Send ONLY the files that need the same settings, finish the order, and then send the next file.\n\nआधीची ऑर्डर रद्द केली आहे. नवीन फाईल्स कधीही पाठवा." });
            return;
        }

        if (selectedOption.includes('Add more files') || selectedOption.includes('आणखी फाईल्स जोडा') || selectedOption.includes('और फ़ाइलें जोड़ें')) {
            this._clearMergeNotifyTimer(job.id);
            job.status = 'WAITING_FILES';
            this.saveJobs();
            this.broadcastJobs();
            const addMoreMsg = job.lang === 'hi'
                ? "✓ *और फ़ाइलें जोड़ने के लिए तैयार*\n\nअपनी अतिरिक्त फ़ाइलें अभी भेजें। सभी अपलोड होने पर *done* लिखें।"
                : "✓ *Ready for More Files*\n\nSend your additional files now. Once all uploads finish, type *done* to continue.\n\n────────────\n\nकृपया तुमचे अतिरिक्त दस्तऐवज आता पाठवा.\n\nसर्व पाठवून झाल्यावर *done* लिहा.";
            await this.sendMessageWithTyping(sender, { text: addMoreMsg });
            return;
        }

        // If user answered any poll option while on WAITING_FILES, flush pending files first cleanly
        if (job.status === 'WAITING_FILES') {
            this._clearWaitingFilesTimer(job.id);
            this._clearMergeNotifyTimer(job.id);
            await this._flushOrQueuePendingBatch(sender);
            job.status = 'CONFIGURING';
        }

        // --- NEW: Handle confirmation poll responses ---
        const standardValue = mapOptionToStandard(selectedOption);

        if (standardValue === 'CONFIRM_PAY' || standardValue === 'NEED_EDIT') {
            if (standardValue === 'NEED_EDIT') {
                job.settings.needsEdit = true;
            }
            const { hadDownloading } = await this._flushOrQueuePendingBatch(sender);
            this._refreshLiveJobMetrics(job);
            const stillDownloading = hadDownloading || job.isDownloading || this._hasOtherDownloadingBatchForJob(job.id);
            const pageReadiness = this._getLiveJobPagesState(job);
            // Hold payment link ONLY when a downloading file has 0/unknown page metadata
            if (stillDownloading && !pageReadiness.knownPagesReady) {
                job.awaitingDownloadForReady = true;
                job.pendingConfirmAction = standardValue;
                this.saveJobs();
                this.broadcastJobs();
                const pct = job.downloadProgress || 0;
                const sizeText = job.totalBytes ? ` (${this._formatBytesMB(job.downloadBytes)} / ${this._formatBytesMB(job.totalBytes)})` : '';
                const waitMsg = job.lang === 'hi'
                    ? `✓ *प्रिंट सेटिंग सेव हो गई*\n\nआपकी फ़ाइल अभी डाउनलोड हो रही है (${pct}%${sizeText})।\nडाउनलोड पूरा होते ही आपका ऑर्डर सारांश और पेमेंट लिंक अपने आप भेज दिया जाएगा।`
                    : `✓ *Print Settings Saved*\n\nYour file is still downloading (${pct}%${sizeText}).\nYour order summary and payment link will be sent automatically as soon as download completes.\n\n────────────\n\nतुमची फाईल डाउनलोड होताच पेमेंट लिंक आपोआप पाठवली जाईल.`;
                await this.sendMessageWithTyping(sender, { text: waitMsg });
                return;
            }
            // Pages known (or download finished) — fire payment link immediately while large file streams in background
            job.awaitingDownloadForReady = false;
            delete job.pendingConfirmAction;
            job.status = 'READY';
            job.forcePaymentResend = Date.now();
            this.saveJobs();
            this.broadcastJobs();
            console.log(`[WA] Customer ${standardValue === 'NEED_EDIT' ? 'requested edits' : 'confirmed order'} for job ${job.id} (downloading=${stillDownloading}, pages=${job.totalPages}), sending payment link immediately.`);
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
            await this.sendMessageWithTyping(sender, { text: job.lang === 'hi' ? "ठीक है, कृपया नीचे अपनी प्रिंट सेटिंग चुनें:" : "Got it — please choose your print options below.\n\nठीक आहे, खालील प्रिंट सेटिंग्ज निवडा." });
            return this.sendNextPoll(sender, job.id);
        }

        if (standardValue === 'ADD_MORE_DOCS') {
            // Customer wants to add more documents to this order
            this._clearMergeNotifyTimer(job.id);
            job.status = 'WAITING_FILES';
            // Keep pollStep at 'CONFIRM' so when files arrive & user types 'done', confirm poll is re-sent
            this.saveJobs();
            this.broadcastJobs();
            await this.sendMessageWithTyping(sender, {
                text: job.lang === 'hi'
                    ? "✓ *और दस्तावेज़ जोड़ने के लिए तैयार*\n\nकृपया अपनी अतिरिक्त फ़ाइलें अभी भेजें।\nसभी फ़ाइलें भेजने के बाद *done* लिखें।"
                    : "✓ *Ready for Additional Files*\n\nPlease send your extra documents now.\nOnce all uploads finish, type *done* to review your updated order total.\n\n────────────\n\nकृपया तुमचे अतिरिक्त दस्तऐवज आता पाठवा.\n\nसर्व पाठवून झाल्यावर *done* लिहा."
            });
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
        } else if (standardValue === 'SHOW_MORE_SIZES') {
            job.pollStep = 3.5;
            this.saveJobs();
            this.broadcastJobs();
            return this.sendNextPoll(sender, job.id);
        } else if (standardValue === 'Yes' || standardValue === 'No') {
            job.settings.needsEdit = standardValue === 'Yes';
            job.status = 'READY';
            job.forcePaymentResend = Date.now();
            job.pollStep = 5;
            updatedPoll = true;
        } else {
            const realSizes = this._getRealShopPaperSizes();
            const normalizedVote = this._normalizePaperSizeName(standardValue);
            const matchedSize = realSizes.find(s => s.toLowerCase() === normalizedVote.toLowerCase());
            if (matchedSize || ((job.pollStep === 3 || job.pollStep === 3.5) && selectedOption)) {
                job.settings.size = matchedSize || normalizedVote;
                if (job.pollStep <= 3.5) job.pollStep = 4;
                updatedPoll = true;
            }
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

    _normalizeCostConfig(cfg) {
        if (!cfg || typeof cfg !== 'object') return null;
        const basePrice = Number(cfg.base_price ?? cfg.price_per_page ?? cfg.basePricePerPage ?? 0) || 0;
        const rawTiers = Array.isArray(cfg.bulk_tiers)
            ? cfg.bulk_tiers
            : (Array.isArray(cfg.tiers) ? cfg.tiers : []);
        const tiers = rawTiers
            .filter(t => t && typeof t === 'object')
            .map(t => {
                const rawMin = t.minQuantity ?? t.min_pages ?? null;
                const rawMax = t.maxQuantity ?? t.max_pages ?? null;
                const explicitPrice = Number(t.pricePerPage ?? t.price_per_page ?? 0);
                const discountRate = Number(t.discount) || 0;
                let resolvedPrice = 0;
                if (Number.isFinite(explicitPrice) && explicitPrice > 0) {
                    resolvedPrice = this._roundCurrency(explicitPrice);
                } else if (basePrice > 0 && discountRate > 0 && discountRate < 1) {
                    resolvedPrice = this._roundCurrency(basePrice * (1 - Math.min(0.8, discountRate)));
                }
                return {
                    id: t.id,
                    name: t.name,
                    minQuantity: rawMin !== null && rawMin !== undefined && rawMin !== '' ? Number(rawMin) : 0,
                    maxQuantity: rawMax !== null && rawMax !== undefined && rawMax !== '' ? Number(rawMax) : null,
                    min_copies: t.min_copies,
                    max_copies: t.max_copies,
                    pricePerPage: resolvedPrice,
                    discount: discountRate
                };
            })
            .filter(t => Number.isFinite(t.pricePerPage) && t.pricePerPage > 0);
        const rawColor = String(cfg.color_mode || cfg.colorMode || 'BW');
        const colorMode = rawColor.toLowerCase() === 'color' ? 'Color' : 'BW';
        const rawType = String(cfg.print_type || cfg.printType || 'Single');
        const printType = rawType.toLowerCase() === 'double' ? 'Double' : 'Single';
        const adv = cfg.advancedPricing || cfg.advanced_pricing || null;
        return {
            ...cfg,
            paper_size: cfg.paper_size || cfg.paperSize || 'A4',
            paperSize: cfg.paperSize || cfg.paper_size || 'A4',
            color_mode: colorMode,
            colorMode,
            print_type: printType,
            printType,
            base_price: basePrice,
            basePricePerPage: basePrice,
            bulk_tiers: tiers,
            tiers,
            advancedPricing: adv && typeof adv === 'object' ? adv : undefined
        };
    }

    _roundCurrency(val) {
        return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
    }

    _getBulkCommissionPerPage(basePrice, tierPricePerPage) {
        const base = Number(basePrice) || 0;
        const tier = Number(tierPricePerPage) || 0;
        if (base <= 0 || tier <= 0 || tier >= base) return 0;

        const dropPct = (base - tier) / base;
        let commission = 0;
        if (dropPct <= 0.15) commission = 0.05;
        else if (dropPct <= 0.30) commission = 0.10;
        else if (dropPct <= 0.45) commission = 0.15;
        else if (dropPct <= 0.60) commission = 0.20;
        else commission = 0.25;

        // Guard high-ticket Color bulk rates (>= ₹4/page) against 2.5% PG fee erosion
        if (tier >= 4) {
            const pgFloor = Math.round(tier * 0.04 * 20) / 20;
            commission = Math.max(commission, pgFloor);
        }

        return this._roundCurrency(Math.min(commission, Math.max(0, base - tier)));
    }

    _calculateOrderCost(job) {
        const costs = (this.shopConfig?.costs || [])
            .map(c => this._normalizeCostConfig(c))
            .filter(Boolean);
        const paperSize = (job.settings?.size && job.settings.size !== 4 && job.settings.size !== '4')
            ? String(job.settings.size)
            : 'A4';
        const normReqSize = this._normalizePaperSizeName(paperSize);
        const rawColor = String(job.settings?.color || '');
        const colorMode = rawColor.toLowerCase() === 'color' ? 'Color' : 'BW';
        const rawSides = String(job.settings?.sides || '');
        const sides = rawSides.toLowerCase().includes('double') ? 'Double' : 'Single';
        const pagesPerSheet = Math.max(1, parseInt(job.settings?.pages_per_sheet) || 1);
        const totalPages = Math.max(1, Number(job.totalPages) || 1);
        const copies = Math.max(1, parseInt(job.settings?.copies) || 1);
        // For N-up (2/4/6/9 pages per sheet), bill per printed sheet-side
        const totalSheetPages = Math.ceil(totalPages / pagesPerSheet) * copies;

        if (costs.length === 0) {
            return {
                matched: false,
                finalCost: 0,
                shopCost: 0,
                commissionCost: 0,
                commissionPerPage: 0,
                pricePerPage: 0,
                basePrice: 0,
                appliedTier: null,
                totalSheetPages,
                paperSize,
                colorMode,
                sides,
                pagesPerSheet
            };
        }

        const sameSizeColor = costs.filter(c =>
            this._normalizePaperSizeName(c.paper_size) === normReqSize && c.color_mode === colorMode
        );
        const matchingConfig =
            sameSizeColor.find(c => c.print_type === sides) ||
            sameSizeColor.find(c => c.print_type === 'Single') ||
            sameSizeColor[0] ||
            costs.find(c => this._normalizePaperSizeName(c.paper_size) === 'A4' && c.color_mode === colorMode && c.print_type === sides) ||
            costs.find(c => this._normalizePaperSizeName(c.paper_size) === 'A4' && c.color_mode === colorMode) ||
            costs[0];

        if (!matchingConfig) {
            return {
                matched: false,
                finalCost: 0,
                shopCost: 0,
                commissionCost: 0,
                commissionPerPage: 0,
                pricePerPage: 0,
                basePrice: 0,
                appliedTier: null,
                totalSheetPages,
                paperSize,
                colorMode,
                sides,
                pagesPerSheet
            };
        }

        const advConfig = matchingConfig.advancedPricing?.mode === 'separate'
            ? matchingConfig.advancedPricing
            : (sameSizeColor.find(c => c.advancedPricing?.mode === 'separate')?.advancedPricing || null);

        const basePrice = Math.max(0, Number(matchingConfig.base_price || 0));
        let pricePerPage = basePrice;
        let appliedSeparateNup = false;
        let appliedTier = null;

        if (advConfig && advConfig.mode === 'separate') {
            if (pagesPerSheet > 1) {
                const nupMap = advConfig.nupPrices || {};
                const explicitNup = Number(nupMap[pagesPerSheet] ?? nupMap[String(pagesPerSheet)] ?? advConfig.nupPrice ?? 0);
                if (Number.isFinite(explicitNup) && explicitNup > 0) {
                    pricePerPage = explicitNup;
                    appliedSeparateNup = true;
                }
            } else if (sides === 'Double' && !sameSizeColor.some(c => c.print_type === 'Double') && Number(advConfig.doublePrice) > 0) {
                pricePerPage = Number(advConfig.doublePrice);
            } else if (sides === 'Single' && Number(advConfig.singlePrice) > 0) {
                pricePerPage = Number(advConfig.singlePrice);
            }
        }

        // Apply matching bulk pricing tier (only when rate is genuinely discounted below shop basePrice)
        if (!appliedSeparateNup && Array.isArray(matchingConfig.bulk_tiers) && matchingConfig.bulk_tiers.length > 0) {
            const discountingTiers = matchingConfig.bulk_tiers.filter(t =>
                Number(t.pricePerPage) > 0 && Number(t.pricePerPage) < basePrice
            );
            const pageTier = discountingTiers
                .filter(t => Number(t.minQuantity) > 0 && totalSheetPages >= Number(t.minQuantity))
                .filter(t => t.maxQuantity === null || t.maxQuantity === undefined || totalSheetPages <= Number(t.maxQuantity))
                .sort((a, b) => Number(b.minQuantity) - Number(a.minQuantity))[0];

            const copyTier = discountingTiers
                .filter(t => (!t.minQuantity || Number(t.minQuantity) <= 0) && Number.isFinite(Number(t.min_copies)) && copies >= Number(t.min_copies))
                .filter(t => !t.max_copies || copies <= Number(t.max_copies))
                .sort((a, b) => Number(b.min_copies) - Number(a.min_copies))[0];

            const matchedTier = pageTier || copyTier;
            if (matchedTier) {
                pricePerPage = Number(matchedTier.pricePerPage);
                appliedTier = matchedTier;
            }
        }

        const shopCost = this._roundCurrency(pricePerPage * totalSheetPages);
        const commissionPerPage = appliedTier ? this._getBulkCommissionPerPage(basePrice, pricePerPage) : 0;
        const commissionCost = this._roundCurrency(commissionPerPage * totalSheetPages);
        const finalCost = this._roundCurrency(shopCost + commissionCost);

        return {
            matched: true,
            finalCost,
            shopCost,
            commissionCost,
            commissionPerPage,
            pricePerPage,
            basePrice,
            appliedTier,
            totalSheetPages,
            paperSize,
            colorMode,
            sides,
            pagesPerSheet
        };
    }

    _getCheckoutBannerBuffers() {
        if (this._cachedBannerBuffers) return this._cachedBannerBuffers;
        try {
            const bannerPath = path.join(__dirname, 'assets', 'wa-pay-banner.png');
            const thumbPath = path.join(__dirname, 'assets', 'wa-pay-thumb.jpg');
            const banner = fs.existsSync(bannerPath) ? fs.readFileSync(bannerPath) : null;
            const thumb = fs.existsSync(thumbPath) ? fs.readFileSync(thumbPath) : null;
            if (!banner && !thumb) return null;
            this._cachedBannerBuffers = { banner, thumb };
            return this._cachedBannerBuffers;
        } catch {
            return null;
        }
    }

    async _warmCheckoutBannerMedia(force = false) {
        const buffers = this._getCheckoutBannerBuffers();
        if (!buffers?.banner || typeof prepareWAMessageMedia !== 'function' || typeof this.sock?.waUploadToServer !== 'function') {
            return null;
        }
        const MEDIA_TTL_MS = 4 * 60 * 60 * 1000;
        if (!force && this._cachedBannerMedia && (Date.now() - this._cachedBannerMediaAt < MEDIA_TTL_MS)) {
            return this._cachedBannerMedia;
        }
        try {
            const uploadPromise = prepareWAMessageMedia(
                {
                    image: buffers.banner,
                    jpegThumbnail: buffers.thumb || undefined,
                    width: 1200,
                    height: 628
                },
                {
                    upload: this.sock.waUploadToServer,
                    mediaTypeOverride: 'thumbnail-link'
                }
            );
            const prepared = await Promise.race([
                uploadPromise,
                new Promise((resolve) => setTimeout(() => resolve(null), 8000))
            ]);
            if (prepared?.imageMessage) {
                this._cachedBannerMedia = prepared.imageMessage;
                this._cachedBannerMediaAt = Date.now();
                return this._cachedBannerMedia;
            }
        } catch (err) {
            console.warn('[WA-PAY] Banner media warm-up skipped:', err?.message || err);
        }
        return null;
    }

    async _buildPaymentBannerLinkPreview(rUrl, displayId, finalCost, lang = 'en_mr') {
        const buffers = this._getCheckoutBannerBuffers();
        if (!buffers) return null;

        let highQualityThumbnail = null;
        const MEDIA_TTL_MS = 4 * 60 * 60 * 1000;
        if (this._cachedBannerMedia && (Date.now() - this._cachedBannerMediaAt < MEDIA_TTL_MS)) {
            highQualityThumbnail = this._cachedBannerMedia;
        } else if (buffers.banner && typeof prepareWAMessageMedia === 'function' && typeof this.sock?.waUploadToServer === 'function') {
            try {
                const uploadPromise = prepareWAMessageMedia(
                    {
                        image: buffers.banner,
                        jpegThumbnail: buffers.thumb || undefined,
                        width: 1200,
                        height: 628
                    },
                    {
                        upload: this.sock.waUploadToServer,
                        mediaTypeOverride: 'thumbnail-link'
                    }
                );
                const prepared = await Promise.race([
                    uploadPromise,
                    new Promise((resolve) => setTimeout(() => resolve(null), 6000))
                ]);
                if (prepared?.imageMessage) {
                    highQualityThumbnail = prepared.imageMessage;
                    this._cachedBannerMedia = highQualityThumbnail;
                    this._cachedBannerMediaAt = Date.now();
                }
            } catch (thumbErr) {
                console.warn('[WA-PAY] Rich banner upload skipped, using fast embedded thumbnail:', thumbErr?.message || thumbErr);
            }
        }

        return {
            'canonical-url': rUrl,
            'matched-text': rUrl,
            title: lang === 'hi'
                ? `Pay Rs ${finalCost.toFixed(2)} · PhonePe`
                : `Pay Rs ${finalCost.toFixed(2)} via PhonePe`,
            description: `PrintGet · ${displayId}`,
            jpegThumbnail: buffers.thumb || undefined,
            ...(highQualityThumbnail ? { highQualityThumbnail } : {})
        };
    }

    _recoverPricePerPage() {
        let best = null;
        for (const job of this.jobs.values()) {
            const pages = Math.max(1, Number(job.totalPages) || 0);
            const copies = Math.max(1, parseInt(job.settings?.copies, 10) || 1);
            const pagesPerSheet = Math.max(1, parseInt(job.settings?.pages_per_sheet, 10) || 1);
            const sheets = Math.ceil(pages / pagesPerSheet) * copies;
            const cost = Number(job.totalCost);
            if (!(cost > 0) || !(sheets > 0)) continue;
            const at = job.paidAt || job.paymentLinkSentAt || job.updatedAt || job.timestamp || 0;
            if (!best || at > best.at) {
                best = { rate: this._roundCurrency(cost / sheets), at };
            }
        }
        return best ? best.rate : 1;
    }

    async _ensureCostConfigs() {
        if (Array.isArray(this.shopConfig?.costs) && this.shopConfig.costs.length > 0) {
            return this.shopConfig.costs;
        }
        if (this.shopConfig?.shopId) {
            await this._syncCostConfigsFromSupabase(this.shopConfig.shopId);
        }
        if (Array.isArray(this.shopConfig?.costs) && this.shopConfig.costs.length > 0) {
            return this.shopConfig.costs;
        }
        const rate = this._recoverPricePerPage();
        const seeded = ['BW', 'Color'].flatMap((color) => ['Single', 'Double'].map((printType) =>
            this._normalizeCostConfig({
                paper_size: 'A4',
                color_mode: color,
                print_type: printType,
                base_price: rate,
                bulk_tiers: []
            })
        )).filter(Boolean);
        this.shopConfig.costs = seeded;
        this.saveShopConfig();
        console.log(`[WA-PAY] No saved price list. Using Rs ${rate.toFixed(2)} per page so the order can be priced and the payment link can be sent.`);
        return seeded;
    }

    async _retryUnsentPaymentLinks() {
        if (this._retriedUnsentPayments) return;
        this._retriedUnsentPayments = true;
        const now = Date.now();
        for (const job of this.jobs.values()) {
            if (!job?.senderJid || this._isLocallyPaid(job)) continue;
            if (now - (job.updatedAt || job.timestamp || 0) > 6 * 60 * 60 * 1000) continue;
            if (job.status === 'CONFIGURING' && job.pollStep === 'CONFIRM') {
                console.log(`[WA-PAY] Resending order summary with a price for job ${job.id}`);
                await this.sendNextPoll(job.senderJid, job.id);
                continue;
            }
            if (job.paymentLinkSentAt || job.status !== 'READY') continue;
            console.log(`[WA-PAY] Retrying payment link for job ${job.id}`);
            await this._sendPaymentLinkDirect(job, job.senderJid);
        }
    }

    /**
     * Sends payment link directly from the Electron main process using pre-stored
     * pricing (from shopConfig.costs) and order number (from jobOrderNumbers).
     * Works seamlessly even while large known-page PDFs continue streaming in background.
     */
    async _sendPaymentLinkDirect(job, sender) {
        const startTime = Date.now();
        console.log(`[WA-PAY] 🕒 Initiating payment link generation for job: ${job.id}`);
        if (this._isLocallyPaid(job)) {
            console.log(`[WA-PAY] Job ${job.id} is already paid, skipping duplicate link.`);
            return;
        }
        
        await this._ensureCostConfigs();
        const costs = this.shopConfig?.costs || [];
        if (costs.length === 0) {
            console.warn(`[WA-PAY] ⚠️ No cost configs in shopConfig (time: ${Date.now() - startTime}ms). Price was not set and no payment link was sent.`);
            return;
        }

        const quote = this._calculateOrderCost(job);
        const { paperSize, colorMode, sides, totalSheetPages, finalCost } = quote;

        console.log(`[WA-PAY] 🔍 Searching pricing for: ${paperSize}-${colorMode}-${sides} (${quote.pagesPerSheet}-up)`);

        if (!quote.matched) {
            console.warn(`[WA-PAY] ❌ No pricing found for ${paperSize}/${colorMode}/${sides} (time: ${Date.now() - startTime}ms). Price was not set and no payment link was sent.`);
            return;
        }

        const filesCountFinal = job._mergedFilesCount || job.filesCount || 1;
        const quoteId = 'q' + Date.now().toString(36) + require('crypto').randomUUID().slice(0, 4);
        if (!job.waQuotes || typeof job.waQuotes !== 'object') {
            job.waQuotes = {};
        }
        job.waQuotes[quoteId] = {
            quoteId,
            expectedCost: finalCost,
            amount: finalCost,
            pages: job.totalPages || 1,
            totalPages: job.totalPages || 1,
            totalSheetPages,
            filesCount: filesCountFinal,
            fileName: job.fileName || 'image.pdf',
            coveredFiles: Array.isArray(job.bundledFiles) && job.bundledFiles.length > 1
                ? job.bundledFiles.map(bf => ({ fileName: bf.fileName, filename: bf.fileName, totalPages: bf.totalPages }))
                : [{ fileName: job.fileName || 'image.pdf', filename: job.fileName || 'image.pdf', totalPages: job.totalPages || 1 }],
            ...(Array.isArray(job.bundledFiles) && job.bundledFiles.length > 1
                ? { bundledFiles: job.bundledFiles.map(bf => ({ fileName: bf.fileName, totalPages: bf.totalPages })) }
                : {}),
            createdAt: Date.now()
        };

        job.totalCost = finalCost;
        job.updatedAt = Date.now();
        this.broadcastJobs();
        console.log(`[WA-PAY] 💰 Cost calculated: Rs ${finalCost.toFixed(2)} (quote ${quoteId}, time: ${Date.now() - startTime}ms)`);

        const recipeJson = this._buildSupabaseRecipeJson(job);

        // Serialized SUPABASE UPSERT so quote snapshots + bundled files match payment verification & dashboard cleanly
        if (this.shopConfig && this.shopConfig.shopId) {
            try {
                const upsertPayload = {
                    id: job.id,
                    shop_id: this.shopConfig.shopId,
                    filename: job.fileName || 'image.pdf',
                    customer_name: job.sender?.substring(0, 50) || 'Unknown',
                    customer_phone: job.phoneNumber?.replace(/\D/g, '').substring(0, 15) || null,
                    file_url: '__whatsapp__',
                    job_status: 'pending',
                    total_cost: finalCost,
                    paper_size: paperSize,
                    color_mode: colorMode,
                    print_type: sides,
                    copies: parseInt(job.settings?.copies) || 1,
                    pages_per_sheet: job.settings?.pages_per_sheet || 1,
                    has_edits: job.settings?.needsEdit === true,
                    total_pages: job.totalPages || 1,
                    ...(recipeJson ? { recipe: recipeJson } : {})
                };
                const { data, error } = await this._enqueueSupabaseJobOp(job.id, () =>
                    supabase.from('print_jobs').upsert(upsertPayload).select('shop_order_number').single()
                );
                if (!error && data?.shop_order_number) {
                    if (!this.jobOrderNumbers) this.jobOrderNumbers = new Map();
                    this.jobOrderNumbers.set(job.id, String(data.shop_order_number));
                    job.shopOrderNumber = String(data.shop_order_number);
                    this.broadcastJobs();
                } else if (error) {
                    console.error('[WA-PAY] Supabase upsert warning:', error.message || error);
                }
            } catch (err) {
                console.error('[WA-PAY] Failed to sync final cost in Supabase:', err);
            }
        }

        let orderNum = this.jobOrderNumbers?.get(job.id);
        if (!orderNum) {
            console.log(`[WA-PAY] ⏳ Waiting for order number from Dashboard... (time: ${Date.now() - startTime}ms)`);
            for (let i = 0; i < 4; i++) {
                await new Promise(r => setTimeout(r, 400));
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
        const isHindi = job.lang === 'hi';
        const editNote = needsEdit
            ? (isHindi ? "नोट: एडिट रिक्वेस्ट दुकान तक भेज दी गई है।\n\n" : "Note: Your edit request has been shared with the shop.\n\n")
            : "";
        const rUrl = `https://printget.in/api/wa-pay?jobId=${job.id}&q=${quoteId}&t=${Date.now()}`;

        // WhatsApp hides the payment card unless this exact address is inside the text.
        const msg = isHindi
            ? `✓ *ऑर्डर कन्फर्म*   ·   ${displayId}\n\n${editNote}*ऑर्डर विवरण*\n• फ़ाइलें: ${filesCountFinal}\n• कुल पेज: ${totalSheetPages}\n• कुल राशि: *Rs ${finalCost.toFixed(2)}*\n\nपेमेंट लिंक:\n${rUrl}\n\nपेमेंट होते ही आपका प्रिंट शुरू हो जाएगा और आप पेमेंट पेज पर लाइव स्टेटस देख सकते हैं।`
            : `✓ *Order Confirmed*   ·   ${displayId}\n\n${editNote}*Order Details*\n• Files: ${filesCountFinal}\n• Pages: ${totalSheetPages}\n• Total Cost: *Rs ${finalCost.toFixed(2)}*\n\nPayment Link:\n${rUrl}\n\nAfter payment, your printing will start and you can track your live print status on the payment page.\n\nपेमेंट पूर्ण होताच तुमची प्रिंटिंग सुरू होईल आणि पेमेंट पेजवर लाईव्ह स्टेटस पाहता येईल.`;
        const linkPreview = await this._buildPaymentBannerLinkPreview(rUrl, displayId, finalCost, job.lang || 'en_mr');

        console.log(`[WA-PAY] 🚀 Dispatching verified payment link message for ${displayId} (time: ${Date.now() - startTime}ms, banner=${Boolean(linkPreview)}, hq=${Boolean(linkPreview && linkPreview.highQualityThumbnail)})`);
        await this.sendMessageWithTyping(
            sender,
            { text: msg, ...(linkPreview ? { linkPreview } : {}) },
            800
        );
        job.paymentLinkSentAt = Date.now();
        job._trackUnpaidExpiry = true;
        this._recordJobInSharedFilesHistory(job);
        this.saveJobs();
        this._scheduleUnpaidExpiry(job);
        console.log(`[WA-PAY] ✅ Payment link sent successfully! (Total duration: ${Date.now() - startTime}ms)`);
    }

    /**
     * Resolves a @lid JID to its corresponding @s.whatsapp.net JID.
     * WhatsApp rejects (error 463) any message sent TO a @lid address.
     * We can receive FROM @lid but must always send TO @s.whatsapp.net.
     */
    resolveSendJid(jid) {
        if (!jid || !jid.includes('@lid')) return jid; // Already @s.whatsapp.net or other, pass through
        if (this._isSelfChatJid(jid) && this._getOwnPhone()) {
            return `${this._getOwnPhone()}@s.whatsapp.net`;
        }
        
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
        
        const sendWithTrackedId = async (targetJid) => {
            const messageId = typeof generateMessageIDV2 === 'function'
                ? generateMessageIDV2(this.sock?.user?.id)
                : undefined;
            if (messageId) this._trackBotMessageId(messageId);
            const sentMsg = await this.sock.sendMessage(targetJid, message, messageId ? { messageId } : {});
            if (sentMsg?.key?.id) {
                this._trackBotMessageId(sentMsg.key.id);
                if (message?.poll) {
                    this.pollMessages.set(sentMsg.key.id, sentMsg);
                }
            }
            return sentMsg;
        };

        try {
            // Crucial: Try sending to the original JID first to reuse the active encryption session and avoid massive "Bad MAC" retry delays
            return await sendWithTrackedId(jid);
        } catch (err) {
            const errCode = err?.output?.statusCode || err?.statusCode || err?.data;
            
            // If error 463 (rejected @lid), fallback to resolved @s.whatsapp.net address
            if (jid.includes('@lid') && (errCode === 463 || errCode === 404 || String(err?.message).includes('463'))) {
                const sendJid = this.resolveSendJid(jid);
                console.log(`[WA] Direct send to ${jid} rejected, falling back to resolved JID: ${sendJid}`);
                if (sendJid !== jid) {
                    try {
                        return await sendWithTrackedId(sendJid);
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
                const realSizes = this._getRealShopPaperSizes();
                const defaultSize = realSizes.includes('A4') ? 'A4' : (realSizes[0] || 'A4');
                if (!job.settings.color) job.settings.color = 'B&W';
                if (!job.settings.pages_per_sheet) job.settings.pages_per_sheet = 1;
                if (!job.settings.sides) job.settings.sides = 'Single Sided';
                if (!job.settings.size) {
                    job.settings.size = defaultSize;
                }
                const displayDefaultSize = job.settings.size || defaultSize;
                this.saveJobs();
                const pageCount = job.totalPages || 0;
                const totalFiles = job._mergedFilesCount || job.filesCount || 1;
                const receivedSummary = pageCount > 0
                    ? `*${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}  ·  ${pageCount} ${pageCount === 1 ? 'page' : 'pages'}*`
                    : `*${totalFiles} ${totalFiles === 1 ? 'file' : 'files'}*`;
                const receivedSummaryHi = pageCount > 0
                    ? `*${totalFiles} फ़ाइल  ·  ${pageCount} पेज*`
                    : `*${totalFiles} फ़ाइल*`;
                const quickMsg = d.quickCopiesMsg
                    .replace('{defaultSize}', displayDefaultSize)
                    .replace('{receivedSummary}', job.lang === 'hi' ? receivedSummaryHi : receivedSummary);
                await this.sendMessageWithTyping(sender, { text: quickMsg });
                // pollStep stays at 0 — waiting for the customer to type a number

            } else if (job.pollStep === -1) {
                // CUSTOM SETTINGS entry point — send the Color poll
                const colorFallback = `${d.colorPoll.q}\n\n${d.colorPoll.opts.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
                await sendPollSafe(
                    { name: d.colorPoll.q, values: d.colorPoll.opts, selectableCount: 1 },
                    colorFallback
                );

            } else if (job.pollStep === 'CONFIRM') {
                // Build the dynamic order summary confirmation poll
                this._refreshLiveJobMetrics(job);
                const pageReadiness = this._getLiveJobPagesState(job);
                const copies = job.settings?.copies || 1;
                const hasKnownPages = pageReadiness.knownPagesReady;
                const totalPages = hasKnownPages ? pageReadiness.totalPages : 1;
                job._confirmSentWithExactPages = hasKnownPages;
                const size = job.settings?.size || 'A4';
                const colorRaw = job.settings?.color;
                const color = (colorRaw === 'Color' || colorRaw === 'color') ? 'Color' : 'B&W';
                const sidesRaw = job.settings?.sides || '';
                const sides = (sidesRaw.toLowerCase().includes('double')) ? 'Double Sided' : 'Single Sided';
                const pps = job.settings?.pages_per_sheet || 1;
                const layoutStr = pps > 1 ? ` · ${pps} Pages/Sheet` : '';
                let costStr = '—';
                if (hasKnownPages) {
                    try {
                        await this._ensureCostConfigs();
                        const quote = this._calculateOrderCost(job);
                        if (quote.matched && quote.finalCost > 0) {
                            costStr = quote.finalCost.toFixed(2);
                            job.totalCost = quote.finalCost;
                            this.saveJobs();
                            this.broadcastJobs();
                        }
                    } catch(e) {}
                } else {
                    costStr = 'Calculating...';
                }
                const pagesDisplay = hasKnownPages ? String(totalPages) : 'Calculating...';
                const filesCountVal = job._mergedFilesCount || job.filesCount || 1;
                const pollQ = d.confirmPoll.q
                    .replace('{files}', String(filesCountVal))
                    .replace('{fileWord}', filesCountVal === 1 ? 'file' : 'files')
                    .replace('{pages}', pagesDisplay)
                    .replace('{pageWord}', hasKnownPages && totalPages === 1 ? 'page' : 'pages')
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
                // CUSTOM flow: Paper size poll — strictly real sizes offered by this shop
                const sizes = this._getRealShopPaperSizes().slice(0, 12);
                if (sizes.length <= 1) {
                    job.settings.size = sizes[0] || 'A4';
                    job.pollStep = 4;
                    this.saveJobs();
                    return this.sendNextPoll(sender, jobId);
                }
                // Keep Poll 1 uncluttered: if shop offers > 3 sizes, show top 3 + 4th option "Show More"
                const pollOptions = sizes.length > 3
                    ? [sizes[0], sizes[1], sizes[2], d.showMoreSizeOpt]
                    : sizes;
                const sizeFallback = `${d.sizePoll.q}\n\n${pollOptions.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
                await sendPollSafe(
                    { name: d.sizePoll.q, values: pollOptions, selectableCount: 1 },
                    sizeFallback
                );
            } else if (job.pollStep === 3.5) {
                // CUSTOM flow: Full paper sizes poll triggered when customer taps "Show More"
                const allSizes = this._getRealShopPaperSizes().slice(0, 12);
                const sizeQuestion = d.allSizesPoll?.q || d.sizePoll.q;
                const allFallback = `${sizeQuestion}\n\n${allSizes.map((o, i) => `${i + 1}. ${o}`).join('\n')}`;
                await sendPollSafe(
                    { name: sizeQuestion, values: allSizes, selectableCount: 1 },
                    allFallback
                );
            } else if (job.pollStep === 4) {
                // CUSTOM flow: Copies text message (same as quick flow but shown after all polls)
                await this.sendMessageWithTyping(sender, { text: d.copiesMsg });
            } else if (job.pollStep === 5) {
                // Legacy step 5 (edit poll) — kept for backward compatibility with in-flight jobs
                const editQ = d.editPoll.q
                    .replace('{files}', String(job._mergedFilesCount || job.filesCount || 1))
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

    hasRegisteredSession() {
        try {
            const credsFile = path.join(this.authDir, 'creds.json');
            if (!fs.existsSync(credsFile)) return false;
            const parsed = JSON.parse(fs.readFileSync(credsFile, 'utf8'));
            // A finished link has me.id. requestPairingCode also writes me.id before the
            // phone confirms, together with pairingCode, so that file is not linked yet.
            if (parsed.registered === true) return true;
            if (parsed.pairingCode) return false;
            return Boolean(parsed.me?.id);
        } catch {
            return false;
        }
    }

    async disconnect() {
        this._connectionGen++;
        this._clearConnectionTimers();
        this._reconnectAttempts405 = 0;

        const existingSock = this.sock;
        const prevPhone = this.ownPhone || this._normalizeBareId(this.user?.id);
        if (existingSock && this.status === 'CONNECTED') {
            try {
                await Promise.race([
                    existingSock.logout(),
                    new Promise((r) => setTimeout(r, 1500))
                ]);
            } catch {}
        }
        this._safeCloseSocket();

        // Clear auth folder safely even if Windows holds a transient file lock
        this._clearAuthDirSafely();
        if (prevPhone) {
            this._releasePhoneBinding(prevPhone);
        } else {
            this._releasePhoneBinding(null);
        }
        
        this.status = 'DISCONNECTED';
        this.qrCode = null;
        this._qrExpiresAt = null;
        this._qrPairingUntil = 0;
        this._qrRefreshCount = 0;
        this._qrIndexInBatch = 0;
        this._pairingCode = null;
        this._pairingCodePhone = null;
        this._pairingCodeAt = 0;
        this.user = null;
        this.ownPhone = null;
        this.ownLid = null;
        if (prevPhone) {
            this._updateCurrentConnectHistoryStatus('REMOVED', prevPhone);
        }
        this.botSentMessageIds.clear();
        this._presenceStates.clear();
        this._senderGapStats.clear();
        for (const t of this._waitingFilesTimers.values()) {
            try { clearTimeout(t); } catch {}
        }
        this._waitingFilesTimers.clear();
        for (const t of this._mergeNotifyTimers.values()) {
            try { clearTimeout(t); } catch {}
        }
        this._mergeNotifyTimers.clear();
        for (const t of this._unpaidExpiryTimers.values()) {
            try { clearTimeout(t); } catch {}
        }
        this._unpaidExpiryTimers.clear();
        this._qrRetryCount = 0;
        this.statusDetail = null;
        this.lastError = null;
        this.isPaused = false;
        this.saveBotState();
        this.broadcastStatus();
        this.broadcastJobs();
    }

    _formatPairingCode(code) {
        const raw = String(code || '').replace(/[^0-9A-Z]/gi, '').toUpperCase();
        if (raw.length <= 4) return raw;
        return `${raw.slice(0, 4)}-${raw.slice(4)}`;
    }

    async _waitForPairingOffer() {
        const started = Date.now();
        while (Date.now() - started < 20000) {
            const ws = this.sock?.ws;
            if (this._pairingOfferReady && ws && ws.isOpen) return true;
            await new Promise((resolve) => setTimeout(resolve, 200));
        }
        return false;
    }

    async requestPhonePairingCode(phoneNumber, customCode) {
        const digits = String(phoneNumber || '').replace(/\D/g, '');
        const providedCode = String(customCode || '').replace(/[^0-9A-Za-z]/g, '').toUpperCase();
        if (digits.length < 10 || digits.length > 15) {
            return { success: false, error: 'Use the WhatsApp number with country code, such as 919766908869.' };
        }
        if (customCode && providedCode.length !== 8) {
            return { success: false, error: 'The WhatsApp code must be 8 characters.' };
        }
        if (this.status !== 'DISCONNECTED') {
            await this.disconnect();
        }
        await this.connect(true, { forPairingCode: true });
        const ready = await this._waitForPairingOffer();
        if (!ready) {
            return { success: false, error: 'WhatsApp did not open a pairing session. Try again.' };
        }
        let code;
        try {
            code = await this._sendAcceptedPairingCode(digits, providedCode);
        } catch (err) {
            const message = err?.output?.payload?.message || err?.message || String(err);
            const detail = err?.data != null ? ` code=${err.data}` : '';
            this._logConnection(`Pairing code rejected for +${digits}: ${message}${detail}`);
            return { success: false, error: message };
        }
        this._pairingCode = String(code || '').toUpperCase();
        this._pairingCodePhone = digits;
        this._pairingCodeAt = Date.now();
        this._pairingCodeGen = this._connectionGen;
        this._pairingCodeBrowser = 'chrome';
        this._logConnection(`Pairing code accepted for +${digits}`);
        return { success: true, code: this._formatPairingCode(this._pairingCode) };
    }

    async _sendAcceptedPairingCode(digits, providedCode) {
        const { randomBytes } = require('crypto');
        const { derivePairingCodeKey, aesEncryptCTR } = require('@whiskeysockets/baileys/lib/Utils/crypto');
        const { bytesToCrockford } = require('@whiskeysockets/baileys/lib/Utils/generics');
        const creds = this.sock.authState.creds;
        const code = providedCode || bytesToCrockford(randomBytes(5)).toUpperCase();
        const asBuffer = (value) => Buffer.isBuffer(value) ? value : Buffer.from(value);
        const previousMe = creds.me;
        const previousCode = creds.pairingCode;
        creds.pairingCode = code;
        creds.me = { id: `${digits}@s.whatsapp.net`, name: '~' };
        this.sock.ev.emit('creds.update', creds);
        const salt = randomBytes(32);
        const iv = randomBytes(16);
        const key = await derivePairingCodeKey(code, salt);
        const wrapped = Buffer.concat([
            salt,
            iv,
            aesEncryptCTR(asBuffer(creds.pairingEphemeralKeyPair.public), key, iv)
        ]);
        try {
            await this.sock.query({
                tag: 'iq',
                attrs: {
                    to: '@s.whatsapp.net',
                    type: 'set',
                    xmlns: 'md'
                },
                content: [{
                    tag: 'link_code_companion_reg',
                    attrs: {
                        jid: creds.me.id,
                        stage: 'companion_hello',
                        should_show_push_notification: 'true'
                    },
                    content: [
                        { tag: 'link_code_pairing_wrapped_companion_ephemeral_pub', attrs: {}, content: wrapped },
                        { tag: 'companion_server_auth_key_pub', attrs: {}, content: asBuffer(creds.noiseKey.public) },
                        { tag: 'companion_platform_id', attrs: {}, content: '1' },
                        { tag: 'companion_platform_display', attrs: {}, content: 'Chrome (Windows)' },
                        { tag: 'link_code_pairing_nonce', attrs: {}, content: Buffer.alloc(1) }
                    ]
                }]
            }, 20000);
        } catch (err) {
            creds.me = previousMe;
            creds.pairingCode = previousCode;
            this.sock.ev.emit('creds.update', creds);
            throw err;
        }
        return code;
    }

    async resetAndGenerateQR() {
        console.log('[WA] Resetting session and generating fresh QR...');
        this._logConnection('User triggered resetAndGenerateQR');
        await this.disconnect();
        await this.connect(true, { forceVersionRefresh: true });
        return { success: true };
    }

    /** Safely triggers background reconnect if a paired session exists and the socket is disconnected. */
    ensureConnected() {
        if (this._isSignedOut) return { started: false, reason: 'signed_out' };
        if (this.status === 'CONNECTED' || this.status === 'CONNECTING') {
            return { started: false, reason: this.status.toLowerCase() };
        }
        if (!this.hasRegisteredSession()) {
            return { started: false, reason: 'no_saved_session' };
        }
        if (this.lastError && String(this.lastError).includes('linked to another')) {
            return { started: false, reason: 'policy_blocked' };
        }
        if (!this._reconnectTimer) {
            this.connect().catch((err) => {
                console.warn('[WA] ensureConnected retry failed:', err?.message || err);
            });
        }
        return { started: true };
    }

    /** Gracefully flushes jobs/bot/dedup state & closes socket without wiping paired session auth on app quit. */
    prepareForQuit() {
        try {
            this._connectionGen++;
            this._clearConnectionTimers();
            this._safeCloseSocket();
            this._saveProcessedMessageIds();
            this.saveJobs();
            this.saveBotState();
            this.saveShopConfig();
        } catch (err) {
            console.warn('[WA] prepareForQuit warning:', err?.message || err);
        }
    }

    getStatus() {
        return {
            status: this.status,
            qrCode: this.qrCode,
            user: this.user?.id ? this.user.id.split(':')[0] : null,
            isPaused: this.isPaused,
            hasSavedSession: this.hasRegisteredSession(),
            lastError: this.lastError,
            statusDetail: this.statusDetail,
            qrExpiresAt: this._qrExpiresAt || null
        };
    }

    // Note: getJobs() is defined below at line ~1378 with the filter logic.
    // Removed duplicate definition here.

    clearJobs() {
        let removedCount = 0;
        for (const [id, job] of Array.from(this.jobs.entries())) {
            if (!this._isPrintedJob(job)) continue;
            this._clearUnpaidExpiryTimer(id);
            this._clearMergeNotifyTimer(id);
            this._deleteJobFiles(job, id, 'clearPrinted');
            this.jobs.delete(id);
            removedCount++;
        }
        if (removedCount > 0) {
            this.broadcastJobs();
            this.sweepOrphanFiles();
        }
        return removedCount;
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
        return Array.from(this.jobs.values()).map(j => {
            if (j.status === 'CANCELLED') {
                return { id: j.id, status: 'CANCELLED', cancelledAt: j.cancelledAt, timestamp: j.timestamp };
            }
            const isPaid = this._isLocallyPaid(j);
            const mergedFilesCount = Math.max(1, Number(j._mergedFilesCount || j.filesCount || 1));
            const hasLocalFile = Boolean(j.filePath && fs.existsSync(j.filePath));
            return {
                ...j,
                isPaid,
                paymentStatus: isPaid ? 'paid' : 'pending',
                mergedFilesCount,
                hasLocalFile,
            };
        });
    }

    broadcastJobs() {
        this.saveJobs();
        if (this.sendEventToRenderer) {
            this.sendEventToRenderer('whatsapp-jobs-update', this.getJobs());
        }
    }
}

module.exports = WhatsAppBot;
