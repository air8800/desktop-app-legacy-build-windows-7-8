import { supabase } from './supabase';

export type ShopUpdateStatus =
  | 'up_to_date'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'staging'
  | 'ready_to_install'
  | 'installing'
  | 'updated'
  | 'error';

export interface ShopUpdateTelemetryInput {
  shopId: string;
  appVersion: string;
  status: ShopUpdateStatus;
  targetVersion?: string | null;
  progress?: number;
  errorReason?: string | null;
  logEvent?: boolean;
}

let shopsColumnsMissingAt = 0;
let logTableMissingAt = 0;
const SCHEMA_RETRY_COOLDOWN_MS = 5 * 60 * 1000;

let lastReportedSignature = '';
let lastReportedAt = 0;

function isMissingColumnError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42703' ||
    code === 'PGRST204' ||
    (msg.includes('column') && (msg.includes('does not exist') || msg.includes('schema cache')))
  );
}

function isMissingTableError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    (msg.includes('relation') && msg.includes('does not exist')) ||
    msg.includes('could not find the table')
  );
}

export function mapUpdaterEventToStatus(eventName: string): ShopUpdateStatus | null {
  switch (eventName) {
    case 'checking':
      return 'checking';
    case 'available':
      return 'available';
    case 'progress':
      return 'downloading';
    case 'staging':
      return 'staging';
    case 'downloaded':
      return 'ready_to_install';
    case 'installing':
      return 'installing';
    case 'not-available':
      return 'up_to_date';
    case 'completed':
      return 'updated';
    case 'error':
      return 'error';
    default:
      return null;
  }
}

export async function reportShopUpdateTelemetry(input: ShopUpdateTelemetryInput): Promise<void> {
  const {
    shopId,
    appVersion,
    status,
    targetVersion = null,
    progress = 0,
    errorReason = null,
    logEvent = false,
  } = input;

  if (!shopId || !appVersion) return;

  const normalizedProgress = Math.max(0, Math.min(100, Math.round(Number(progress || 0))));
  const cleanError = status === 'error' ? (String(errorReason || 'Update failed').slice(0, 500)) : null;

  // Throttle repetitive 'downloading' ticks cleanly (emit only ~every 25% step or 15s, always flush milestones)
  const bucket = status === 'downloading' ? Math.floor(normalizedProgress / 25) * 25 : normalizedProgress;
  const sig = `${shopId}|${appVersion}|${status}|${targetVersion || ''}|${bucket}|${cleanError || ''}`;
  const now = Date.now();
  if (status === 'downloading' && sig === lastReportedSignature && now - lastReportedAt < 15000) {
    return;
  }
  if (status === 'checking' && sig === lastReportedSignature && now - lastReportedAt < 10000) {
    return;
  }
  lastReportedSignature = sig;
  lastReportedAt = now;

  const canWriteColumns = !shopsColumnsMissingAt || now - shopsColumnsMissingAt > SCHEMA_RETRY_COOLDOWN_MS;
  if (canWriteColumns) {
    try {
      const updatePayload: Record<string, any> = {
        app_version: appVersion,
        update_status: status,
        update_progress: status === 'ready_to_install' || status === 'up_to_date' || status === 'updated' ? 100 : normalizedProgress,
        update_error: cleanError,
        update_checked_at: new Date().toISOString(),
      };
      if (targetVersion) {
        updatePayload.update_target_version = targetVersion;
      } else if (status === 'up_to_date' || status === 'updated') {
        updatePayload.update_target_version = appVersion;
      }

      const { error } = await supabase
        .from('shops')
        .update(updatePayload)
        .eq('id', shopId);

      if (error) {
        if (isMissingColumnError(error)) {
          shopsColumnsMissingAt = Date.now();
        } else {
          console.warn('[updateTracker] shops update failed:', error.message);
        }
      } else {
        shopsColumnsMissingAt = 0;
      }
    } catch {
      /* non-fatal telemetry */
    }
  }

  const shouldInsertLog =
    logEvent ||
    status === 'available' ||
    status === 'ready_to_install' ||
    status === 'installing' ||
    status === 'updated' ||
    status === 'error';

  const canWriteLog = shouldInsertLog && (!logTableMissingAt || now - logTableMissingAt > SCHEMA_RETRY_COOLDOWN_MS);
  if (canWriteLog) {
    try {
      const { error } = await supabase.from('shop_update_logs').insert({
        shop_id: shopId,
        current_version: appVersion,
        target_version: targetVersion || appVersion,
        status,
        progress: normalizedProgress,
        reason: cleanError,
      });
      if (error) {
        if (isMissingTableError(error)) {
          logTableMissingAt = Date.now();
        }
      } else {
        logTableMissingAt = 0;
      }
    } catch {
      /* non-fatal telemetry */
    }
  }
}
