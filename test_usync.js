const { default: makeWASocket, useMultiFileAuthState } = require('@whiskeysockets/baileys');
const pino = require('pino');
const fs = require('fs');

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
                const result = await sock.query({
                    tag: 'iq',
                    attrs: {
                        to: '@s.whatsapp.net',
                        type: 'get',
                        xmlns: 'usync',
                    },
                    content: [
                        {
                            tag: 'usync',
                            attrs: {
                                sid: sock.generateMessageTag(),
                                mode: 'query',
                                last: 'true',
                                index: '0',
                                context: 'interactive',
                            },
                            content: [
                                {
                                    tag: 'query',
                                    attrs: {},
                                    content: [
                                        { tag: 'contact', attrs: {} }
                                    ]
                                },
                                {
                                    tag: 'list',
                                    attrs: {},
                                    content: [
                                        { tag: 'user', attrs: {}, content: [{ tag: 'contact', attrs: {}, content: "130683120955439@lid" }] }
                                    ]
                                }
                            ]
                        }
                    ],
                });
                console.log("SUCCESS:", JSON.stringify(result, null, 2));
            } catch (err) {
                console.log("ERROR:", err.message);
                console.log("ERROR DATA:", JSON.stringify(err.data, null, 2));
            }
            process.exit(0);
        }
    });
}
run();
