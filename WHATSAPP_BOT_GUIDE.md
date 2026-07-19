# WhatsApp Bot Integration Guide

This application features a fully integrated WhatsApp Bot that allows shop owners to automatically receive PDF print jobs from their customers via WhatsApp.

## How It Works

The bot uses the `@whiskeysockets/baileys` library to connect to WhatsApp Web's Multi-Device API. 

1. **Authentication**: 
   When the user clicks "Connect WhatsApp" in the Dashboard, the app generates a QR code. The shop owner scans this with their WhatsApp mobile app to link the desktop app as a companion device.
   The session credentials are automatically saved in the `whatsapp-auth` folder in the user's AppData directory so they don't have to scan every time they open the app.

2. **Receiving Orders**:
   The bot listens for incoming messages (`messages.upsert` event). 
   When a customer sends a PDF Document or Image, the bot:
   - Downloads the media file to a temporary directory
   - Attempts to resolve the customer's real phone number
   - Attempts to fetch the customer's display name and profile picture (DP)
   - Creates a new Print Job in `CONFIGURING` state
   - Sends an automated reply back to the customer: *"📄 [filename] received! How many copies?"*

3. **Configuring the Order**:
   The bot uses a simple state machine to configure the order based on the customer's text replies:
   - **Step 1 (Copies)**: Customer replies with a number (e.g., "2"). Bot records copies and asks: *"✅ 2 copies noted. Color or B&W?"*
   - **Step 2 (Color)**: Customer replies with color choice (e.g., "Color"). Bot records color and asks: *"✅ Color noted. One side or Both sides?"*
   - **Step 3 (Sides)**: Customer replies with sides (e.g., "Both sides"). Bot records sides, marks the job as `READY`, and replies: *"✅ All set! 2 copies, Color, Both sides. We will print it shortly!"*

4. **Dashboard Integration**:
   Once a job reaches the `READY` state, it is automatically uploaded to Supabase Storage and inserted into the `print_jobs` table. This generates a standard `shop_order_number` and allows the order to appear in both the Desktop App and the Web App concurrently.

## Phone Number Resolution (LID Issue)

WhatsApp's Multi-Device architecture often hides real phone numbers behind "LID"s (Lid JIDs, like `123456789@lid`) for privacy, especially when receiving messages from strangers who aren't in the shop owner's contacts.

To reliably get the customer's real phone number, the bot employs several fallback strategies in order of priority:
1. **`remoteJidAlt`**: Checks if Baileys provides the real phone number JID in the alternate field.
2. **Local Cache (`lidToPhone`)**: Checks a persistent local cache built from `contacts.upsert` and history sync events.
3. **Direct Extraction**: If the sender is already a standard `@s.whatsapp.net` JID, it extracts it directly.
4. **USYNC Query**: As a last resort, it sends an active USYNC query to the WhatsApp server to forcefully resolve the LID to a real phone number.

If all methods fail, the number is temporarily shown as "Hidden Number".
