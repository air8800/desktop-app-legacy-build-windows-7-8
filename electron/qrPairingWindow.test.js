'use strict';

const assert = require('assert');
const {
    qrCodeLifetimeMs,
    pairingWindowDeadline,
    shouldRefreshQrSession,
    QR_FIRST_CODE_MS,
    QR_NEXT_CODE_MS,
    QR_PAIRING_WINDOW_MS,
    QR_MAX_REFRESHES
} = require('./qrPairingWindow');

assert.strictEqual(qrCodeLifetimeMs(1), QR_FIRST_CODE_MS);
assert.strictEqual(qrCodeLifetimeMs(2), QR_NEXT_CODE_MS);
assert.strictEqual(qrCodeLifetimeMs(6), QR_NEXT_CODE_MS);

const now = 1700000000000;
assert.strictEqual(pairingWindowDeadline(now), now + QR_PAIRING_WINDOW_MS);

assert.strictEqual(shouldRefreshQrSession({
    now,
    pairingUntil: now + 1000,
    refreshCount: 0,
    registered: false
}), true);
assert.strictEqual(shouldRefreshQrSession({
    now,
    pairingUntil: now,
    refreshCount: 0,
    registered: false
}), false);
assert.strictEqual(shouldRefreshQrSession({
    now,
    pairingUntil: now + 1000,
    refreshCount: QR_MAX_REFRESHES,
    registered: false
}), false);
assert.strictEqual(shouldRefreshQrSession({
    now,
    pairingUntil: now + 1000,
    refreshCount: 0,
    registered: true
}), false);
assert.strictEqual(shouldRefreshQrSession({
    now,
    pairingUntil: 0,
    refreshCount: 0,
    registered: false
}), false);

console.log('qrPairingWindow tests passed');
