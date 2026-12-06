# WhatsApp Bot Rules

- **Flow & Formatting Spec**: Follow the full ordering, 2-hour follow-up, expiry, and bilingual spacing rules in `.agents/WHATSAPP_FLOW_RULES.md`.
- **Group Chats**: NEVER allow the WhatsApp bot to reply in group chats. Group chat JIDs end with `@g.us`. Always explicitly filter out any message from `@g.us` in `whatsappBot.js` (`messages.upsert` / `handleMessage`). Replying in groups causes the bot to be flagged as spam and banned.

- **Anti-Spam / Anti-Ban**: 
  - Ensure typing delays (e.g., 800ms) are used before sending polls or messages.
  - Do not use 0ms instantaneous replies for automated behaviors.

# Communication & Explanation Rules

- **Plain-English Answers & Plans**: Always explain answers, diagnoses, and plans in simple, plain English without putting code snippets, function names, variable names, or internal identifiers inside the explanation.
- **Technical References Only at the Bottom in Brackets**: If technical references (such as file paths or function names) are helpful or needed, list them only at the very bottom of the response inside brackets `(like this)`, keeping the main explanation completely clean and non-technical.
