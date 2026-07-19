# WhatsApp Bot Rules

- **Group Chats**: NEVER allow the WhatsApp bot to reply in group chats. Group chat JIDs end with `@g.us`. Always explicitly filter out any message from `@g.us` in `whatsappBot.js` (`messages.upsert` / `handleMessage`). Replying in groups causes the bot to be flagged as spam and banned.

- **Anti-Spam / Anti-Ban**: 
  - Ensure typing delays (e.g., 800ms) are used before sending polls or messages.
  - Do not use 0ms instantaneous replies for automated behaviors.
