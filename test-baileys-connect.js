const { default: makeWASocket, useMultiFileAuthState, fetchLatestBaileysVersion, Browsers } = require('@whiskeysockets/baileys');
const pino = require('pino');

async function testConnection() {
    const { version, isLatest } = await fetchLatestBaileysVersion();
    console.log(`Using WA v${version.join('.')}, isLatest: ${isLatest}`);
    
    const { state, saveCreds } = await useMultiFileAuthState('./temp-auth-debug');
    
    const sock = makeWASocket({
        version,
        auth: state,
        browser: Browsers.macOS('Desktop'),
        printQRInTerminal: true,
        logger: pino({ level: 'debug' })
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        console.log('Connection update:', { connection, qr: qr ? 'QR RECEIVED' : undefined });
        if (lastDisconnect) {
            console.log('Disconnect reason:', lastDisconnect.error);
        }
    });
}

testConnection().catch(console.error);
