const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');

async function run() {
    const { state } = await useMultiFileAuthState('C:/Users/pro35/AppData/Roaming/PrintGet Shop Manager/whatsapp-auth');
    const sock = makeWASocket({
        auth: state,
        logger: pino({ level: 'silent' }),
    });

    sock.ev.on('connection.update', async (update) => {
        const { connection } = update;
        if (connection === 'open') {
            console.log('Connected!');
            
            try {
                const lid = "13671635927058@lid"; // The new test friend
                
                // Try profile picture
                console.log("Trying profile picture query...");
                const res1 = await sock.query({
                    tag: 'iq',
                    attrs: {
                        to: lid,
                        type: 'get',
                        xmlns: 'w:profile:picture'
                    },
                    content: [
                        { tag: 'picture', attrs: { type: 'image' } }
                    ]
                });
                console.log("Profile pic response attrs:", JSON.stringify(res1.attrs));
                
            } catch (err) {
                console.error('Query 1 failed:', err.message);
            }
            
            try {
                // Try getBusinessProfile
                const profile = await sock.getBusinessProfile("13671635927058@lid");
                console.log("Business Profile:", profile);
            } catch (err) {
                console.error("Query 2 failed:", err.message);
            }

            process.exit(0);
        }
    });
}
run();
