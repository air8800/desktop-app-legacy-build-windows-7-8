import type { PrintJob } from '../types';

export function getPickupOrderNumber(job: Pick<PrintJob, 'shop_order_number' | 'id'>): string {
  if (job.shop_order_number != null && job.shop_order_number > 0) {
    return String(job.shop_order_number);
  }
  return job.id.slice(0, 8);
}

export function formatPickupOrderLabel(job: Pick<PrintJob, 'shop_order_number' | 'id' | 'file_url'>): string {
  const num = getPickupOrderNumber(job);
  const isWa = job.file_url === '__whatsapp__' || (job.file_url && job.file_url.includes('local-pdf:'));
  return isWa ? `WA - ${num}` : `ID - ${num}`;
}

export function getJobDisplayLabel(job: Pick<PrintJob, 'shop_order_number' | 'id' | 'customer_name' | 'file_url'>): string {
  return formatPickupOrderLabel(job);
}

export function jobMatchesSearch(
  job: Pick<PrintJob, 'shop_order_number' | 'id' | 'customer_name' | 'filename' | 'customer_phone' | 'file_url'>,
  query: string
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;

  const label = formatPickupOrderLabel(job).toLowerCase();
  const orderNumber = job.shop_order_number != null ? String(job.shop_order_number) : '';
  const shortId = job.id.slice(0, 8).toLowerCase();

  return (
    label.includes(q) ||
    orderNumber.includes(q) ||
    shortId.includes(q) ||
    job.filename?.toLowerCase().includes(q) ||
    job.customer_name?.toLowerCase().includes(q) ||
    job.customer_phone?.toLowerCase().includes(q)
  );
}

export type SlipBrandingPayload = {
  shopName: string;
  shopWebUrl: string;
  qrImageUrl?: string | null;
};

export const PRINT_ORDER_ID_STORAGE_KEY = 'printget-print-order-id';
export const PRINT_ORDER_ID_UPDATED_EVENT = 'printget-print-order-id-updated';

export function loadPrintOrderIdSetting(): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return true;
  try {
    return localStorage.getItem(PRINT_ORDER_ID_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
}

export function savePrintOrderIdSetting(enabled: boolean): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    localStorage.setItem(PRINT_ORDER_ID_STORAGE_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent(PRINT_ORDER_ID_UPDATED_EVENT, { detail: { enabled } }));
  } catch {
    /* ignore */
  }
}

const IMPORTANT_DOCUMENT_PATTERN =
  /\b(aadhar|aadhaar|pan[\s_-]?card|pancard|passport|licen[cs]e|agreement|contract|certificate|marksheet|mark[\s_-]?sheet|degree|diploma|affidavit|deed|registry|voter|driving|rc[\s_-]?book|rcbook|birth|caste|domicile|legal|court|stamp[\s_-]?paper|id[\s_-]?proof|id[\s_-]?card|kyc|bond|offer[\s_-]?letter|appointment|insurance|tax[\s_-]?return|itr|bank[\s_-]?statement)\b/i;

export function isImportantOrOfficialDocument(filename?: string | null): boolean {
  if (!filename) return false;
  const normalized = String(filename).replace(/[_-]+/g, ' ').replace(/\.[^.]+$/, '');
  return IMPORTANT_DOCUMENT_PATTERN.test(normalized);
}

export type OrderMarkPayload = {
  enabled?: boolean;
  shopOrderNumber?: number | null;
  orderIdentification?: 'ON_PAGE' | 'SEPARATE_SLIP' | 'NONE' | string | null;
  orderUuid?: string;
  /** Used on SEPARATE_SLIP first page: shop name, web URL, optional shop QR image URL */
  slipBranding?: SlipBrandingPayload | null;
};

function readSlipBrandingFromBrowserStorage(): SlipBrandingPayload | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  const shopId = localStorage.getItem('shop-id');
  if (!shopId) return null;

  let shopName = 'Shop';
  let qrImageUrl: string | undefined;
  try {
    const raw = localStorage.getItem('shop-info');
    if (raw) {
      const j = JSON.parse(raw) as { name?: string; qr_code_url?: string };
      if (j.name?.trim()) shopName = j.name.trim();
      if (j.qr_code_url?.trim()) qrImageUrl = j.qr_code_url.trim();
    }
  } catch {
    /* ignore */
  }

  const base =
    (import.meta.env.VITE_PRINTGET_API_URL as string | undefined)?.replace(/\/$/, '') || 'https://printget.in';

  return {
    shopName,
    shopWebUrl: `${base}/shop/${shopId}`,
    qrImageUrl: qrImageUrl || undefined,
  };
}

export function buildOrderMarkPayload(
  job: Pick<PrintJob, 'shop_order_number' | 'order_identification' | 'id'> & { filename?: string | null },
  explicitPrintOrderId?: boolean
): OrderMarkPayload {
  const defaultEnabled = loadPrintOrderIdSetting();
  const autoProtected = isImportantOrOfficialDocument(job.filename);
  const jobForcedOff = job.order_identification === 'NONE';
  const enabled =
    typeof explicitPrintOrderId === 'boolean'
      ? explicitPrintOrderId
      : (!jobForcedOff && !autoProtected && defaultEnabled);

  if (!enabled) {
    return {
      enabled: false,
      shopOrderNumber: job.shop_order_number ?? null,
      orderIdentification: 'NONE',
      orderUuid: job.id,
    };
  }

  const orderIdentification =
    job.order_identification === 'SEPARATE_SLIP' ? 'SEPARATE_SLIP' : 'ON_PAGE';
  return {
    enabled: true,
    shopOrderNumber: job.shop_order_number ?? null,
    orderIdentification,
    orderUuid: job.id,
    slipBranding:
      orderIdentification === 'SEPARATE_SLIP'
        ? readSlipBrandingFromBrowserStorage() ?? { shopName: 'Shop', shopWebUrl: '' }
        : undefined,
  };
}
