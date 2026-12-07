# PrintGet WhatsApp Bot — Order & Merge Rules

Easy-to-maintain reference for the WhatsApp print ordering flow, timing windows, and message formatting standards.

---

## 1. Anti-Ban & Formatting Standards

- **No Group Replies:** Never respond in group chats (`@g.us`) or status broadcasts.
- **Natural Typing Delay:** Always use at least an `800ms` typing delay before sending or editing any automated message or poll.
- **Clean Typography (No Spam Style):**
  - Avoid cluttered or spammy emojis. Use clean, crisp symbols (`✓`, `•`, `›`, `·`) and subtle dividers (`────────────`).
  - **Marathi Line Spacing Rule:** Every Marathi line or section MUST always have **one empty blank line** separating it from the English message above it.
  - Keep Poll questions concise so WhatsApp never clips important instructions, and bold the key check lines.

---

## 2. Before Payment Link (Active Order & Multi-File Merging)

- **Automatic Merging:** All PDFs and images sent while an order is still active (receiving, configuring settings, or on hold) automatically merge into that same order. Images convert cleanly to 1-page PDFs first; any single corrupted or password-locked PDF is skipped with a clear warning while all valid files still merge.
- **No Premature Cutoffs:**
  - Do **not** end a `"wait"` hold with a 5-minute timer.
  - Abandoned mid-chat sessions (while downloading/configuring, before any payment link) inactive for **45 minutes** expire cleanly, delete temporary files + pending cloud record, and send the bilingual **Order Expired** WhatsApp message.
  - **Only `"done"` (plus confirming before print) or Payment `"Paid"` ends merging.**
- **Typing Copies While on `"wait"` Hold:**
  - If a customer is holding an order (`wait` / *Add more files*) and types a copy number (e.g. `2`), **merge any already-downloaded files right away**, **save `2` copies**, **keep the order on hold**, and reply:
    *"Copies saved (2). Still holding for your remaining files — keep sending files, and type **done** once all uploads finish."*
- **Queue Reliability:**
  - Never block future uploads behind a held or stalled batch (`inFlightBatches` / `waitForParentBatch` always clears cleanly and never waits indefinitely).
  - Never generate a payment link while any file for that order is still downloading or waiting to merge.
- **Pre-Payment File-Count Check:**
  - The final confirmation poll right before generating the payment link MUST start with a **bold instruction** telling the customer to verify that the displayed **total file/PDF count and page count** match all files they sent before tapping Send to Print.

---

## 3. Unified 2-Hour Follow-Up Window (Paid & Unpaid Orders)

Within **2 hours** after a customer receives a payment link (whether the order is **still unpaid** OR **already paid**), any new file(s) they send are staged safely and answered with **one unified 3-option poll**:

> Bold notice at top: These new file(s) are not yet billed in any completed payment.

### Poll Options & Exact Actions

1. **`✓ Merge with previous order`** *(check live payment status first)*
   - **If Unpaid:** Merge the new file(s) into the existing unpaid order, recalculate pages, file count, and total cost, update the dashboard order, and send **only a fresh updated payment-link message** (add-up bill; do not repeat settings polls).
   - **If Paid:** Do not modify the paid order. Create a **brand-new order** with these new files reusing the previous print settings, notify clearly that the previous order was already paid, and send a **new separate payment link** (new bill).

2. **`Start a new order`** *(check live payment status first)*
   - **If Paid:** Immediately turn the staged files into a **brand-new order** and start the normal copies/settings poll.
   - **If Unpaid:** Keep the new files staged safely and send a reminder:
     *"Your previous order is not paid yet. Please complete payment for your previous order before starting a new order, choose Merge with previous order above, or type **cancel** to delete the previous unpaid order."*

3. **`Wait — more files coming`**
   - Hold the staged files open cleanly (no 5-minute timeout) so the customer can keep uploading remaining files.
   - When the customer types **`done`**, finish merging all staged files together and re-present the unified options cleanly.

### Special Handling for `cancel` / Extra Uploads
- **Sending more files while on this 3-option poll:** Any extra files sent before picking an option append into the same staged holding batch without duplicating polls.
- **Typing `cancel` while previous order is unpaid & new files are waiting:** Delete/cancel only the old unpaid order and immediately promote the staged new files into a fresh order so the customer does not have to re-upload them.

---

## 4. Two-Hour Expiry for Unpaid Payment-Link Orders

- Once a payment link is generated, the unpaid order stays open for **2 hours**.
- If **2 hours** pass and live status confirms the order is still **unpaid**:
  1. Cancel the pending order on the desktop queue and delete its temporary PDFs.
  2. Send a polite WhatsApp message letting the customer know their order expired after 2 hours and they can resend their files anytime for a fresh order.
  3. *(Applies to orders created after this rule is deployed so older historical records do not trigger sudden messages on upgrade.)*

---

## 5. After 2 Hours

- Once more than **2 hours** have passed since the previous order's payment link / completion, any new file received from that customer automatically starts a fresh order with the normal opening prompt.
