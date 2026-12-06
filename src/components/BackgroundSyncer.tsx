import React from 'react';

/**
 * BackgroundSyncer
 * Previously handled syncing WhatsApp jobs to Supabase.
 * This has now been moved completely to the backend (whatsappBot.js) to avoid race conditions.
 * Keeping this component empty to avoid breaking existing imports.
 */
const BackgroundSyncer: React.FC = () => {
  return null;
};

export default BackgroundSyncer;
