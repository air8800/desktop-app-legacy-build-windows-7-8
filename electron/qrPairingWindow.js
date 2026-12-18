'use strict';

// WhatsApp issues each pairing QR for a short server window: about 60 seconds
// for the first code on a socket, then about 20 seconds for each follow-up.
// Holding one picture longer than that shows a code the phone will reject.
// A pairing attempt therefore keeps replacing the on-screen code until this
// window ends, or until the refresh cap is hit.
const QR_PAIRING_WINDOW_MS = 10 * 60 * 1000;
const QR_FIRST_CODE_MS = 60 * 1000;
const QR_NEXT_CODE_MS = 20 * 1000;
const QR_REFRESH_BACKOFF_MS = 500;
const QR_MAX_REFRESHES = 24;

function qrCodeLifetimeMs(indexInBatch) {
    const index = Number(indexInBatch) || 0;
    return index <= 1 ? QR_FIRST_CODE_MS : QR_NEXT_CODE_MS;
}

function pairingWindowDeadline(now = Date.now()) {
    return now + QR_PAIRING_WINDOW_MS;
}

function shouldRefreshQrSession({
    now = Date.now(),
    pairingUntil = 0,
    refreshCount = 0,
    registered = false
} = {}) {
    if (registered) return false;
    if (!pairingUntil || now >= pairingUntil) return false;
    if (refreshCount >= QR_MAX_REFRESHES) return false;
    return true;
}

module.exports = {
    QR_PAIRING_WINDOW_MS,
    QR_FIRST_CODE_MS,
    QR_NEXT_CODE_MS,
    QR_REFRESH_BACKOFF_MS,
    QR_MAX_REFRESHES,
    qrCodeLifetimeMs,
    pairingWindowDeadline,
    shouldRefreshQrSession
};
