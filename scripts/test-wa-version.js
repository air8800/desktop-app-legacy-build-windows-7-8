const { fetchLatestBaileysVersion } = require('@whiskeysockets/baileys');
async function test() {
    try {
        const { version, isLatest } = await fetchLatestBaileysVersion();
        console.log('Version:', version);
        console.log('IsLatest:', isLatest);
    } catch (e) {
        console.error(e);
    }
}
test();
