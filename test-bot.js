const WhatsAppBot = require('./electron/whatsappBot');
const bot = new WhatsAppBot('test_dir', (event, data) => {
    console.log('[EVENT]', event, data);
});
bot.connect().then(() => {
    console.log('Connect promise resolved');
    setTimeout(() => {
        console.log('Timeout reached');
        process.exit(0);
    }, 10000);
}).catch(err => {
    console.error('Connect promise rejected', err);
});
