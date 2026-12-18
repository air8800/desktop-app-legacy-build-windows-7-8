import { createClient } from '@supabase/supabase-js'
import { DEFAULT_SHOP_TIMING, type ShopTiming } from './defaultShopHours'
import { NOTIFICATION_ICON_URL } from './assetUrl'

// ✅ YOUR ACTUAL SUPABASE CREDENTIALS - NOW CONNECTED!
const supabaseUrl = 'https://nnqqdlrarfdjmyjsxxrw.supabase.co'
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5ucXFkbHJhcmZkam15anN4eHJ3Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3NDcwMDI2MDQsImV4cCI6MjA2MjU3ODYwNH0.5E4Mbxtl4VlsKk71o6usEfwGjpHAaE9QAegL9LYYsWw'

export const supabase = createClient(supabaseUrl, supabaseKey)

// Types for our database
export interface Shop {
  id: string
  name: string
  address: string
  phone: string
  email?: string
  owner_id?: string
  qr_code_url?: string
  google_maps_link?: string
  is_active?: boolean
  operating_hours?: any
  desktop_live?: boolean
  desktop_live_at?: string
  payment_info?: any
  business_details?: any
  latitude?: number | null
  longitude?: number | null
  created_at: string
  updated_at: string
}

export interface PrintJob {
  id: string
  shop_id: string
  filename: string
  file_url: string
  copies: number
  paper_size: string
  color_mode: string
  print_type: string
  nup_pages: number
  nup_orientation: string
  customer_name?: string | null
  customer_email?: string
  customer_phone?: string
  shop_order_number?: number | null
  order_identification?: 'ON_PAGE' | 'SEPARATE_SLIP' | string | null
  total_cost: number
  payment_status: 'pending' | 'paid' | 'failed'
  job_status: 'pending' | 'printing' | 'completed' | 'cancelled'
  notes?: string
  estimated_completion?: string
  created_at: string
  updated_at: string
  processing_time_seconds?: number
  completed_at?: string
}

export interface CostConfig {
  id: string
  shop_id: string
  paper_size: string
  color_mode: string
  print_type: string
  base_price: number
  bulk_tiers: any[]
  is_active?: boolean
  created_at: string
  updated_at: string
}

export interface PrinterConfig {
  id: string
  shop_id: string
  paper_size: string
  printers: string[]
  is_available?: boolean
  created_at: string
  updated_at: string
}

// ============================================================================
// SHOP MANAGEMENT FUNCTIONS
// ============================================================================

export const createShop = async (shopData: Partial<Shop>) => {
  const { data, error } = await supabase
    .from('shops')
    .insert(shopData)
    .select()
    .single()

  return { data, error }
}

export const getShop = async (shopId: string) => {
  const { data, error } = await supabase
    .from('shops')
    .select('*')
    .eq('id', shopId)
    .single()

  return { data, error }
}

export const updateShop = async (shopId: string, updates: Partial<Shop>) => {
  const { data, error } = await supabase
    .from('shops')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', shopId)
    .select()
    .single()

  return { data, error }
}

export const getShopByOwnerId = async (ownerId: string) => {
  const { data, error } = await supabase
    .from('shops')
    .select('*')
    .eq('owner_id', ownerId)
    .eq('is_active', true)
    .single()

  return { data, error }
}

export const getAllShops = async () => {
  const { data, error } = await supabase
    .from('shops')
    .select('*')
    .eq('is_active', true)
    .order('created_at', { ascending: false })

  return { data, error }
}

export interface LocalShopInfo {
  name: string
  address: string
  phone: string
  email: string
  googleMapsLink: string
  latitude: string
  longitude: string
  /** Public shop-page QR image URL (Supabase storage), when the shop has generated/uploaded one */
  qr_code_url?: string
}

export function shopRowToLocalInfo(shop: Partial<Shop> & Record<string, unknown>): LocalShopInfo {
  return {
    name: String(shop.name || ''),
    address: String(shop.address || ''),
    phone: String(shop.phone || ''),
    email: String(shop.email || ''),
    googleMapsLink: String(shop.google_maps_link || ''),
    latitude:
      shop.latitude != null && shop.latitude !== ''
        ? String(shop.latitude)
        : '',
    longitude:
      shop.longitude != null && shop.longitude !== ''
        ? String(shop.longitude)
        : '',
    qr_code_url:
      shop.qr_code_url != null && String(shop.qr_code_url).trim() !== ''
        ? String(shop.qr_code_url)
        : undefined,
  }
}

export interface StoredBusinessDetails {
  businessType: string
  gstNumber: string
  panNumber: string
  registrationNumber: string
  ownerName: string
  establishedYear: string
  businessTypeOther?: string
}

export function businessDetailsFromDb(raw: unknown): StoredBusinessDetails {
  const empty: StoredBusinessDetails = {
    businessType: '',
    gstNumber: '',
    panNumber: '',
    registrationNumber: '',
    ownerName: '',
    establishedYear: '',
  }
  if (!raw || typeof raw !== 'object') return empty
  const record = raw as Record<string, unknown>
  return {
    ...empty,
    businessType: String(record.businessType || ''),
    ownerName: String(record.ownerName || ''),
    gstNumber: String(record.gstNumber || ''),
    panNumber: String(record.panNumber || ''),
    registrationNumber: String(record.registrationNumber || ''),
    establishedYear: String(record.establishedYear || ''),
    ...(record.businessTypeOther
      ? { businessTypeOther: String(record.businessTypeOther) }
      : {}),
  }
}

export function shopTimingFromDb(raw: unknown): ShopTiming {
  if (raw && typeof raw === 'object' && 'monday' in (raw as object)) {
    return raw as ShopTiming
  }
  return DEFAULT_SHOP_TIMING
}

export async function fetchShopSettingsFromDatabase(shopId: string) {
  const { data, error } = await getShop(shopId)
  if (error || !data) {
    return { success: false as const, error: error?.message || 'Shop not found' }
  }
  return {
    success: true as const,
    shopInfo: shopRowToLocalInfo(data),
    businessDetails: businessDetailsFromDb(data.business_details),
    shopTiming: shopTimingFromDb(data.operating_hours),
    paymentInfo: data.payment_info && typeof data.payment_info === 'object' ? data.payment_info : null,
  }
}

/** @deprecated Use fetchShopSettingsFromDatabase */
export async function fetchShopInfoFromDatabase(shopId: string) {
  const result = await fetchShopSettingsFromDatabase(shopId)
  if (!result.success) return result
  return { success: true as const, shopInfo: result.shopInfo }
}

// ============================================================================
// PRINT JOB FUNCTIONS
// ============================================================================

export const createPrintJob = async (jobData: Partial<PrintJob>) => {
  const { data, error } = await supabase
    .from('print_jobs')
    .insert(jobData)
    .select()
    .single()

  return { data, error }
}

export const upsertPrintJob = async (jobData: Partial<PrintJob>) => {
  const { data, error } = await supabase
    .from('print_jobs')
    .upsert(jobData, { onConflict: 'id' })
    .select()
    .single()

  return { data, error }
}

const PRINT_FILES_PATH_RE = /\/storage\/v1\/object\/(?:public|authenticated)\/print-files\/([^?#]+)/i

const attachSignedUrlsToJobs = async (rows: any[]) => {
  if (!Array.isArray(rows) || rows.length === 0) return rows
  try {
    const pathToIndexes = new Map<string, number[]>()
    rows.forEach((row, idx) => {
      const url = typeof row?.file_url === 'string' ? row.file_url : ''
      if (!url || url.startsWith('__') || url.startsWith('local-pdf:')) return
      const match = url.match(PRINT_FILES_PATH_RE)
      if (!match || !match[1]) return
      const objectPath = decodeURIComponent(match[1])
      if (!objectPath) return
      const list = pathToIndexes.get(objectPath) || []
      list.push(idx)
      pathToIndexes.set(objectPath, list)
    })

    const uniquePaths = Array.from(pathToIndexes.keys())
    if (uniquePaths.length === 0) return rows

    const { data: signedList, error: signErr } = await supabase.storage
      .from('print-files')
      .createSignedUrls(uniquePaths, 3600)

    if (signErr || !Array.isArray(signedList)) return rows

    const upgraded = [...rows]
    signedList.forEach((entry: any) => {
      if (!entry?.signedUrl || !entry?.path) return
      const idxs = pathToIndexes.get(entry.path) || []
      for (const idx of idxs) {
        upgraded[idx] = { ...upgraded[idx], file_url: entry.signedUrl, original_file_url: upgraded[idx].file_url }
      }
    })
    return upgraded
  } catch {
    return rows
  }
}

export const getPrintJobs = async (shopId: string) => {
  const { data, error } = await supabase
    .from('print_jobs')
    .select('*')
    .eq('shop_id', shopId)
    .eq('payment_status', 'paid')
    .neq('file_url', '__uploading__')
    .order('created_at', { ascending: false })

  if (error || !Array.isArray(data)) {
    return { data, error }
  }

  const enriched = await attachSignedUrlsToJobs(data)
  return { data: enriched, error }
}

export const updatePrintJob = async (jobId: string, updates: Partial<PrintJob>) => {
  const { data, error } = await supabase
    .from('print_jobs')
    .update({ ...updates, updated_at: new Date().toISOString() })
    .eq('id', jobId)
    .select()
    .single()

  return { data, error }
}

export const getPrintJobById = async (jobId: string) => {
  const { data, error } = await supabase
    .from('print_jobs')
    .select('*')
    .eq('id', jobId)
    .single()

  return { data, error }
}

// Delete print job
export const deletePrintJob = async (jobId: string) => {
  const { data, error } = await supabase
    .from('print_jobs')
    .delete()
    .eq('id', jobId)

  return { data, error }
}

// ============================================================================
// 🔥 FIXED: ENHANCED COST CONFIGURATION FUNCTIONS WITH PROPER BULK TIERS
// ============================================================================

export const syncCostConfigs = async (shopId: string, configs: any[]) => {
  try {
    console.log('🔄 Starting cost config sync...', { shopId, configCount: configs.length })

    if (!Array.isArray(configs) || configs.length === 0) {
      console.warn('Refusing to replace shop prices with an empty list.')
      return { success: false, error: 'Refusing to delete prices when the new list is empty.' }
    }

    // First, delete existing configs for this shop
    const { error: deleteError } = await supabase
      .from('cost_configs')
      .delete()
      .eq('shop_id', shopId)

    if (deleteError) {
      console.error('❌ Error deleting existing configs:', deleteError)
      return { success: false, error: deleteError.message }
    }

    console.log('✅ Existing configs deleted')

    // Then insert new configs with properly formatted bulk tiers
    const configsToInsert = configs.map(config => {
      // 🔥 FIXED: Properly format bulk tiers for database
      const formattedBulkTiers = config.tiers ? config.tiers.map((tier: any) => ({
        id: tier.id,
        name: tier.name,
        minQuantity: tier.minQuantity,
        maxQuantity: tier.maxQuantity,
        pricePerPage: tier.pricePerPage
      })) : []

      console.log('📊 Formatting config:', {
        paperSize: config.paperSize,
        colorMode: config.colorMode,
        printType: config.printType,
        basePrice: config.basePricePerPage,
        tiersCount: formattedBulkTiers.length,
        tiers: formattedBulkTiers
      })

      return {
        shop_id: shopId,
        paper_size: config.paperSize,
        color_mode: config.colorMode,
        print_type: config.printType,
        base_price: config.basePricePerPage,
        bulk_tiers: formattedBulkTiers, // 🔥 FIXED: Properly formatted bulk tiers
        is_active: true
      }
    })

    console.log('📊 Configs to insert:', configsToInsert)

    if (configsToInsert.length > 0) {
      const { data, error } = await supabase
        .from('cost_configs')
        .insert(configsToInsert)
        .select()

      if (error) {
        console.error('❌ Error inserting new configs:', error)
        return { success: false, error: error.message }
      }

      console.log('✅ New configs inserted successfully:', data)
      clearCostConfigsCache()
      return { success: true, data }
    }

    console.log('✅ No configs to insert, sync complete')
    clearCostConfigsCache()
    return { success: true, data: [] }
  } catch (error) {
    console.error('❌ Error syncing cost configs:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

const costConfigsCache = new Map<string, { data: any; time: number }>();

export const clearCostConfigsCache = () => {
  costConfigsCache.clear();
};

export const getCostConfigs = async (shopId: string) => {
  const cached = costConfigsCache.get(shopId);
  if (cached && Date.now() - cached.time < 60000) {
    return { data: cached.data, error: null };
  }

  console.log('📊 Fetching cost configs for shop:', shopId)

  let data: any = null;
  let error: any = null;

  try {
    const res = await supabase
      .from('cost_configs')
      .select('*')
      .eq('shop_id', shopId)
      .eq('is_active', true)
    
    data = res.data;
    error = res.error;
  } catch (err) {
    error = err;
  }

  // 🔥 NEW: Fallback to localStorage if Supabase is empty or failed
  if (!data || data.length === 0 || error) {
    console.warn('⚠️ Supabase returned empty cost configs or error, attempting local storage fallback...', error);
    try {
      const localStr = localStorage.getItem('cost-configs');
      if (localStr) {
        const localConfigs = JSON.parse(localStr);
        if (Array.isArray(localConfigs) && localConfigs.length > 0) {
          data = localConfigs.map(c => ({
            shop_id: shopId,
            paper_size: c.paperSize,
            color_mode: c.colorMode,
            print_type: c.printType,
            base_price: c.basePricePerPage,
            bulk_tiers: c.tiers ? c.tiers.map((t: any) => ({
              id: t.id,
              name: t.name,
              minQuantity: t.minQuantity,
              maxQuantity: t.maxQuantity,
              pricePerPage: t.pricePerPage
            })) : [],
            is_active: true
          }));
          error = null;
          console.log('✅ Recovered cost configs from local storage:', data.length);
        }
      }
    } catch (e) {
      console.error('Failed to parse local cost configs fallback:', e);
    }
  }

  if (error) {
    console.error('❌ Error fetching cost configs:', error)
  } else {
    costConfigsCache.set(shopId, { data, time: Date.now() });
    console.log('✅ Cost configs fetched:', data?.length || 0, 'configs')
    // Log the bulk tiers to verify they're properly stored
    data?.forEach(config => {
      console.log(`📊 Config ${config.paper_size}-${config.color_mode}-${config.print_type}:`, {
        basePrice: config.base_price,
        bulkTiers: config.bulk_tiers
      })
    })
  }

  return { data, error }
}

// ============================================================================
// 🔥 ENHANCED PRINTER CONFIGURATION FUNCTIONS
// ============================================================================

export const syncPrinterConfigs = async (shopId: string, configs: any[]) => {
  try {
    console.log('🔄 Starting printer config sync...', { shopId, configCount: configs.length })

    // First, delete existing configs for this shop
    const { error: deleteError } = await supabase
      .from('printer_configs')
      .delete()
      .eq('shop_id', shopId)

    if (deleteError) {
      console.error('❌ Error deleting existing printer configs:', deleteError)
      return { success: false, error: deleteError.message }
    }

    console.log('✅ Existing printer configs deleted')

    // Then insert new configs
    const configsToInsert = configs.map(config => ({
      shop_id: shopId,
      paper_size: config.paperSize,
      printers: config.printers || [],
      is_available: true
    }))

    console.log('🖨️ Printer configs to insert:', configsToInsert)

    if (configsToInsert.length > 0) {
      const { data, error } = await supabase
        .from('printer_configs')
        .insert(configsToInsert)
        .select()

      if (error) {
        console.error('❌ Error inserting new printer configs:', error)
        return { success: false, error: error.message }
      }

      console.log('✅ New printer configs inserted successfully:', data)
      return { success: true, data }
    }

    console.log('✅ No printer configs to insert, sync complete')
    return { success: true, data: [] }
  } catch (error) {
    console.error('❌ Error syncing printer configs:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export const getPrinterConfigs = async (shopId: string) => {
  console.log('🖨️ Fetching printer configs for shop:', shopId)

  const { data, error } = await supabase
    .from('printer_configs')
    .select('*')
    .eq('shop_id', shopId)
    .eq('is_available', true)

  if (error) {
    console.error('❌ Error fetching printer configs:', error)
  } else {
    console.log('✅ Printer configs fetched:', data?.length || 0, 'configs')
  }

  return { data, error }
}

// ============================================================================
// 🔥 NEW: PAYMENT INFORMATION FUNCTIONS
// ============================================================================

export const syncPaymentInfo = async (shopId: string, paymentInfo: any) => {
  try {
    console.log('🔄 Syncing payment info to database...', { shopId, paymentInfo })

    const { data, error } = await supabase
      .from('shops')
      .update({
        payment_info: paymentInfo,
        updated_at: new Date().toISOString()
      })
      .eq('id', shopId)
      .select()
      .single()

    if (error) {
      console.error('❌ Error syncing payment info:', error)
      return { success: false, error: error.message }
    }

    console.log('✅ Payment info synced successfully:', data)
    return { success: true, data }
  } catch (error) {
    console.error('❌ Error syncing payment info:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export const syncBusinessDetails = async (shopId: string, businessDetails: any) => {
  try {
    console.log('🔄 Syncing business details to database...', { shopId, businessDetails })

    // Preserve extra nested metadata (e.g. whatsappConnectHistory) stored inside business_details
    const { data: existingShop } = await supabase
      .from('shops')
      .select('business_details')
      .eq('id', shopId)
      .maybeSingle()

    const existingRaw = existingShop?.business_details && typeof existingShop.business_details === 'object'
      ? existingShop.business_details
      : {}

    const mergedPayload = {
      ...existingRaw,
      ...businessDetails,
    }

    const { data, error } = await supabase
      .from('shops')
      .update({
        business_details: mergedPayload,
        updated_at: new Date().toISOString()
      })
      .eq('id', shopId)
      .select()
      .single()

    if (error) {
      console.error('❌ Error syncing business details:', error)
      return { success: false, error: error.message }
    }

    console.log('✅ Business details synced successfully:', data)
    return { success: true, data }
  } catch (error) {
    console.error('❌ Error syncing business details:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export const syncShopTiming = async (shopId: string, shopTiming: ShopTiming) => {
  try {
    const { data, error } = await supabase
      .from('shops')
      .update({
        operating_hours: shopTiming,
        updated_at: new Date().toISOString()
      })
      .eq('id', shopId)
      .select()
      .single()

    if (error) {
      return { success: false, error: error.message }
    }
    return { success: true, data }
  } catch (error) {
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

export interface WhatsAppConnectHistoryState {
  loginId?: string
  entries: any[]
  deletedPhones: Record<string, number>
}

export const fetchWhatsappConnectHistoryFromDb = async (shopId: string): Promise<{ success: boolean; state?: WhatsAppConnectHistoryState; error?: string }> => {
  try {
    if (!shopId) return { success: false, error: 'Missing shopId' }
    const { data, error } = await supabase
      .from('shops')
      .select('business_details')
      .eq('id', shopId)
      .maybeSingle()

    if (error) return { success: false, error: error.message }
    const raw = data?.business_details?.whatsappConnectHistory
    if (!raw || typeof raw !== 'object') {
      return { success: true, state: { entries: [], deletedPhones: {} } }
    }
    return {
      success: true,
      state: {
        loginId: raw.loginId,
        entries: Array.isArray(raw.entries) ? raw.entries : [],
        deletedPhones: raw.deletedPhones && typeof raw.deletedPhones === 'object' ? raw.deletedPhones : {},
      }
    }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

export const syncWhatsappConnectHistoryToDb = async (shopId: string, state: WhatsAppConnectHistoryState) => {
  try {
    if (!shopId) return { success: false, error: 'Missing shopId' }
    const { data: existingShop } = await supabase
      .from('shops')
      .select('business_details')
      .eq('id', shopId)
      .maybeSingle()

    const existingDetails = existingShop?.business_details && typeof existingShop.business_details === 'object'
      ? existingShop.business_details
      : {}

    const { error } = await supabase
      .from('shops')
      .update({
        business_details: {
          ...existingDetails,
          whatsappConnectHistory: {
            loginId: state.loginId || '',
            entries: state.entries || [],
            deletedPhones: state.deletedPhones || {},
            updatedAt: Date.now(),
          },
        },
        updated_at: new Date().toISOString()
      })
      .eq('id', shopId)

    if (error) return { success: false, error: error.message }
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

export interface WhatsAppSharedFilesHistoryState {
  loginId?: string
  entries: any[]
  deletedIds: Record<string, number>
}

export const fetchWhatsappSharedFilesHistoryFromDb = async (shopId: string): Promise<{ success: boolean; state?: WhatsAppSharedFilesHistoryState; error?: string }> => {
  try {
    if (!shopId) return { success: false, error: 'Missing shopId' }
    const { data, error } = await supabase
      .from('shops')
      .select('business_details')
      .eq('id', shopId)
      .maybeSingle()

    if (error) return { success: false, error: error.message }
    const raw = data?.business_details?.whatsappSharedFilesHistory
    if (!raw || typeof raw !== 'object') {
      return { success: true, state: { entries: [], deletedIds: {} } }
    }
    return {
      success: true,
      state: {
        loginId: raw.loginId,
        entries: Array.isArray(raw.entries) ? raw.entries : [],
        deletedIds: raw.deletedIds && typeof raw.deletedIds === 'object' ? raw.deletedIds : {},
      }
    }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

export const syncWhatsappSharedFilesHistoryToDb = async (shopId: string, state: WhatsAppSharedFilesHistoryState) => {
  try {
    if (!shopId) return { success: false, error: 'Missing shopId' }
    const { data: existingShop } = await supabase
      .from('shops')
      .select('business_details')
      .eq('id', shopId)
      .maybeSingle()

    const existingDetails = existingShop?.business_details && typeof existingShop.business_details === 'object'
      ? existingShop.business_details
      : {}

    const { error } = await supabase
      .from('shops')
      .update({
        business_details: {
          ...existingDetails,
          whatsappSharedFilesHistory: {
            loginId: state.loginId || '',
            entries: (state.entries || []).slice(0, 300),
            deletedIds: state.deletedIds || {},
            updatedAt: Date.now(),
          },
        },
        updated_at: new Date().toISOString()
      })
      .eq('id', shopId)

    if (error) return { success: false, error: error.message }
    return { success: true }
  } catch (err) {
    return { success: false, error: err instanceof Error ? err.message : 'Unknown error' }
  }
}

// ============================================================================
// 🔥 ENHANCED: REAL-TIME SUBSCRIPTIONS WITH ROBUST ERROR HANDLING
// ============================================================================

export const subscribeToNewJobs = (shopId: string, callback: (job: PrintJob) => void) => {
  console.log('🔔 Setting up real-time subscription for shop:', shopId)

  // Create a unique channel name to avoid conflicts
  const channelName = `print_jobs_${shopId}_${Date.now()}`

  const channel = supabase
    .channel(channelName)
    .on('postgres_changes',
      {
        event: 'INSERT',
        schema: 'public',
        table: 'print_jobs',
        filter: `shop_id=eq.${shopId}`
      },
      (payload) => {
        console.log('🔔 NEW PRINT JOB RECEIVED:', payload.new)
        callback(payload.new as PrintJob)

        // Show desktop notification only for paid print jobs
        if (payload.new?.payment_status === 'paid' && 'Notification' in window && Notification.permission === 'granted') {
          new Notification('New Print Job!', {
            body: `${payload.new.shop_order_number ? `ID - ${payload.new.shop_order_number}` : 'New order'} · ${payload.new.copies} copies of ${payload.new.filename}`,
            icon: NOTIFICATION_ICON_URL
          })
        }
      }
    )
    .subscribe((status) => {
      console.log('📡 Subscription status:', status)
      if (status === 'SUBSCRIBED') {
        console.log('✅ Successfully subscribed to real-time updates')
      } else if (status === 'CHANNEL_ERROR') {
        console.error('❌ Channel subscription error')
      } else if (status === 'TIMED_OUT') {
        console.error('❌ Subscription timed out')
      } else if (status === 'CLOSED') {
        console.log('📡 Subscription closed')
      }
    })

  return channel
}

export const subscribeToJobUpdates = (shopId: string, callback: (job: PrintJob) => void) => {
  const channelName = `job_updates_${shopId}_${Date.now()}`

  return supabase
    .channel(channelName)
    .on('postgres_changes',
      {
        event: 'UPDATE',
        schema: 'public',
        table: 'print_jobs',
        filter: `shop_id=eq.${shopId}`
      },
      (payload) => {
        console.log('📝 JOB STATUS UPDATED:', payload.new)
        callback(payload.new as PrintJob)
      }
    )
    .subscribe((status) => {
      console.log('📡 Job updates subscription status:', status)
    })
}

export const subscribeToAllJobChanges = (shopId: string, callback: (job: PrintJob, event: string) => void) => {
  const channelName = `all_job_changes_${shopId}_${Date.now()}`

  return supabase
    .channel(channelName)
    .on('postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'print_jobs',
        filter: `shop_id=eq.${shopId}`
      },
      (payload) => {
        console.log('🔄 JOB CHANGE:', payload.eventType, payload.new)
        
        // Ignore incomplete uploads in real-time updates
        if (payload.new && (payload.new as any).file_url === '__uploading__') {
          console.log('⏳ Ignoring real-time update for incomplete upload');
          return;
        }

        callback(payload.new as PrintJob, payload.eventType)
      }
    )
    .subscribe((status) => {
      console.log('📡 All job changes subscription status:', status)
    })
}

// ============================================================================
// FILE STORAGE FUNCTIONS
// ============================================================================

export const uploadFileFromBase64 = async (base64Data: string, filename: string, shopId: string) => {
  const fileExt = filename.split('.').pop()?.toLowerCase();
  const mimeType = fileExt === 'pdf' ? 'application/pdf' : 'image/jpeg';
  
  // Convert base64 to Blob
  const byteCharacters = atob(base64Data);
  const byteArrays = [];
  
  for (let offset = 0; offset < byteCharacters.length; offset += 512) {
    const slice = byteCharacters.slice(offset, offset + 512);
    const byteNumbers = new Array(slice.length);
    for (let i = 0; i < slice.length; i++) {
      byteNumbers[i] = slice.charCodeAt(i);
    }
    const byteArray = new Uint8Array(byteNumbers);
    byteArrays.push(byteArray);
  }
  
  const blob = new Blob(byteArrays, { type: mimeType });
  const uniqueFileName = `${shopId}/${Date.now()}_${filename.replace(/[^a-zA-Z0-9.-]/g, '_')}`;

  const { data, error } = await supabase.storage
    .from('print-files')
    .upload(uniqueFileName, blob, {
      contentType: mimeType
    });

  if (error) {
    console.error('File upload error:', error);
    return { data: null, error };
  }

  const { data: { publicUrl } } = supabase.storage
    .from('print-files')
    .getPublicUrl(uniqueFileName);

  return { data: { path: data.path, publicUrl }, error: null };
}

export const uploadFile = async (file: File, shopId: string) => {
  const fileName = `${shopId}/${Date.now()}_${file.name}`

  const { data, error } = await supabase.storage
    .from('print-files')
    .upload(fileName, file)

  if (error) {
    console.error('File upload error:', error)
    return { data: null, error }
  }

  const { data: { publicUrl } } = supabase.storage
    .from('print-files')
    .getPublicUrl(fileName)

  // 🚀 OPTIMIZATION: Start preloading PDF in background (non-blocking)
  // Upload completes immediately, PDF caches in background for faster subsequent views
  if (file.type === 'application/pdf' && publicUrl) {
    console.log('🚀 Starting background PDF preload:', publicUrl)
    import('./pdfUtils').then(({ preloadPdf }) => {
      preloadPdf(publicUrl)
    }).catch(err => {
      console.warn('⚠️ Background preload failed:', err)
    })
  }

  return { data: { path: data.path, publicUrl }, error: null }
}

export const downloadFile = async (filePath: string) => {
  const { data, error } = await supabase.storage
    .from('print-files')
    .download(filePath)

  return { data, error }
}

export const getFileUrl = (filePath: string) => {
  const { data } = supabase.storage
    .from('print-files')
    .getPublicUrl(filePath)

  return data.publicUrl
}

// ============================================================================
// COST CALCULATION FUNCTIONS
// ============================================================================

export const calculateOrderCost = async (shopId: string, orderData: {
  paperSize: string
  colorMode: string
  printType: string
  copies: number
  pages?: number
  pagesPerSheet?: number
}) => {
  const { data: configs, error } = await getCostConfigs(shopId)

  if (error || !configs) {
    console.error('Error getting cost configs:', error)
    return { cost: 0, error, pricePerPage: 0, tier: null }
  }

  const matchingConfig = configs.find(config =>
    config.paper_size === orderData.paperSize &&
    config.color_mode === orderData.colorMode &&
    config.print_type === orderData.printType
  )

  if (!matchingConfig) {
    return {
      cost: 0,
      error: 'No pricing configuration found for this combination',
      pricePerPage: 0,
      tier: null
    }
  }

  const basePrice = Number(matchingConfig.base_price) || 0
  const rawPages = Math.max(1, Number(orderData.pages) || 1)
  const pagesPerSheet = Math.max(1, Number(orderData.pagesPerSheet) || 1)
  const copies = Math.max(1, Number(orderData.copies) || 1)
  const billableSheetPages = orderData.pages ? Math.ceil(rawPages / pagesPerSheet) * copies : copies

  let pricePerPage = basePrice
  let appliedTier: any = null

  if (matchingConfig.bulk_tiers && Array.isArray(matchingConfig.bulk_tiers) && matchingConfig.bulk_tiers.length > 0) {
    const applicableTier = matchingConfig.bulk_tiers
      .filter((tier: any) => billableSheetPages >= Number(tier.minQuantity ?? tier.min_pages ?? 0))
      .filter((tier: any) => {
        const maxQty = tier.maxQuantity ?? tier.max_pages ?? null;
        return maxQty === null || maxQty === undefined || maxQty === '' || billableSheetPages <= Number(maxQty);
      })
      .sort((a: any, b: any) => Number(b.minQuantity ?? b.min_pages ?? 0) - Number(a.minQuantity ?? a.min_pages ?? 0))[0]

    if (applicableTier) {
      const explicitRate = Number(applicableTier.pricePerPage ?? applicableTier.price_per_page ?? 0)
      const discountRate = Number(applicableTier.discount ?? 0)
      if (Number.isFinite(explicitRate) && explicitRate > 0) {
        pricePerPage = explicitRate
      } else if (Number.isFinite(discountRate) && discountRate > 0 && discountRate < 1) {
        pricePerPage = Number((basePrice * (1 - discountRate)).toFixed(2))
      }
      appliedTier = applicableTier
    }
  }

  const totalCost = Number((pricePerPage * billableSheetPages).toFixed(2))

  return {
    cost: totalCost,
    error: null,
    pricePerPage,
    tier: appliedTier,
    basePrice,
    savings: appliedTier ? Number(((basePrice - pricePerPage) * billableSheetPages).toFixed(2)) : 0
  }
}

// ============================================================================
// CONNECTION TESTING
// ============================================================================

export const testConnection = async () => {
  try {
    console.log('🔍 Testing Supabase connection...')

    const { data, error } = await supabase
      .from('shops')
      .select('count')
      .limit(1)

    if (error) {
      console.error('❌ Connection test failed:', error)
      return { success: false, error: error.message }
    }

    console.log('✅ Supabase connection successful!')
    return { success: true, error: null }
  } catch (error) {
    console.error('❌ Connection test error:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// ============================================================================
// NOTIFICATION HELPERS
// ============================================================================

export const requestNotificationPermission = async () => {
  if ('Notification' in window) {
    const permission = await Notification.requestPermission()
    return permission === 'granted'
  }
  return false
}

export const showNotification = (title: string, options?: NotificationOptions) => {
  if ('Notification' in window && Notification.permission === 'granted') {
    return new Notification(title, {
      icon: NOTIFICATION_ICON_URL,
      badge: NOTIFICATION_ICON_URL,
      ...options
    })
  }
}

// ============================================================================
// 🔥 FIXED: SHOP DATA SYNC FUNCTIONS
// ============================================================================

// Create or update shop with existing shop ID
export const createOrUpdateShopWithId = async (shopId: string, shopData: any, ownerId?: string) => {
  try {
    console.log('🏪 Creating/updating shop in database with ID:', shopId)

    // First try to update existing shop
    const { data: existingShop } = await getShop(shopId)

    const shopRecord = {
      id: shopId,
      name: shopData.name,
      address: shopData.address,
      phone: shopData.phone,
      email: shopData.email || null,
      google_maps_link: shopData.googleMapsLink || null,
      latitude: shopData.latitude != null && shopData.latitude !== ''
        ? parseFloat(String(shopData.latitude))
        : null,
      longitude: shopData.longitude != null && shopData.longitude !== ''
        ? parseFloat(String(shopData.longitude))
        : null,
      business_details: shopData.businessDetails || undefined,
      ...(ownerId ? { owner_id: ownerId } : {}),
      is_active: true
    }

    if (existingShop) {
      // Update existing shop without clobbering existing owner_id when ownerId is omitted
      const { data, error } = await updateShop(shopId, shopRecord)
      if (error) throw error
      console.log('✅ Shop updated in database:', data)
      return { success: true, data }
    } else {
      // Create new shop with specific ID
      const { data, error } = await supabase
        .from('shops')
        .insert({ ...shopRecord, owner_id: ownerId || null })
        .select()
        .single()

      if (error) throw error
      console.log('✅ Shop created in database:', data)
      return { success: true, data }
    }
  } catch (error) {
    console.error('❌ Error creating/updating shop:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Sync shop info to database (for existing shops)
export const syncShopInfoToDatabase = async (shopId: string, shopInfo: any, ownerId?: string) => {
  try {
    console.log('🔄 Syncing shop info to database for shop:', shopId)

    const result = await createOrUpdateShopWithId(shopId, shopInfo, ownerId)

    if (result.success) {
      console.log('✅ Shop info synced to database successfully!')
      return { success: true, data: result.data }
    } else {
      console.error('❌ Error syncing shop info:', result.error)
      return { success: false, error: result.error }
    }
  } catch (error) {
    console.error('❌ Error syncing shop info:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// Debug function to check what's in the database
export const debugDatabaseContents = async () => {
  try {
    console.log('🔍 Checking database contents...')

    const { data: shops, error } = await getAllShops()

    if (error) {
      console.error('❌ Error fetching shops:', error)
      return
    }

    console.log('📊 Shops in database:', shops)
    console.log('📊 Total shops found:', shops?.length || 0)

    if (shops && shops.length > 0) {
      shops.forEach((shop, index) => {
        console.log(`🏪 Shop ${index + 1}:`, {
          id: shop.id,
          name: shop.name,
          owner_id: shop.owner_id,
          created_at: shop.created_at
        })
      })
    } else {
      console.log('❌ No shops found in database')
    }

    return shops
  } catch (error) {
    console.error('❌ Error debugging database:', error)
  }
}

// 🔥 FIXED: Force sync all configurations to database
export const forceSyncAllConfigurations = async (shopId: string) => {
  try {
    console.log('🔄 Force syncing ALL configurations for shop:', shopId)

    // Get local configurations
    const costConfigs = JSON.parse(localStorage.getItem('cost-configs') || '[]')
    const printerConfigs = JSON.parse(localStorage.getItem('printer-configs') || '[]')
    const shopInfo = JSON.parse(localStorage.getItem('shop-info') || '{}')
    const paymentInfo = JSON.parse(localStorage.getItem('payment-info') || '{}')
    const businessDetails = JSON.parse(localStorage.getItem('business-details') || '{}')

    console.log('📊 Local cost configs:', costConfigs.length)
    console.log('🖨️ Local printer configs:', printerConfigs.length)

    // Sync shop info
    if (shopInfo.name) {
      const shopResult = await syncShopInfoToDatabase(shopId, shopInfo)
      console.log('🏪 Shop info sync result:', shopResult)
    }

    // Sync cost configs
    if (costConfigs.length > 0) {
      const costResult = await syncCostConfigs(shopId, costConfigs)
      console.log('💰 Cost config sync result:', costResult)
    }

    // Sync printer configs
    if (printerConfigs.length > 0) {
      const printerResult = await syncPrinterConfigs(shopId, printerConfigs)
      console.log('🖨️ Printer config sync result:', printerResult)
    }

    // Sync payment info
    if (Object.keys(paymentInfo).length > 0) {
      const paymentResult = await syncPaymentInfo(shopId, paymentInfo)
      console.log('💳 Payment info sync result:', paymentResult)
    }

    // Sync business details
    if (Object.keys(businessDetails).length > 0) {
      const businessResult = await syncBusinessDetails(shopId, businessDetails)
      console.log('🏢 Business details sync result:', businessResult)
    }

    console.log('✅ Force sync completed!')
    return { success: true }
  } catch (error) {
    console.error('❌ Error in force sync:', error)
    return { success: false, error: error instanceof Error ? error.message : 'Unknown error' }
  }
}

// ============================================================================
// DUES / KHATA BOOK FUNCTIONS
// ============================================================================

export interface Customer {
  id: string
  shop_id: string
  name: string
  phone: string
  total_due: number
  created_at: string
  updated_at: string
}

export interface LedgerEntry {
  id: string
  shop_id: string
  customer_id: string
  amount: number
  type: 'CREDIT' | 'PAYMENT'
  note?: string
  created_at: string
}

export const getCustomers = async (shopId: string) => {
  const { data, error } = await supabase
    .from('customers')
    .select('*')
    .eq('shop_id', shopId)
    .order('name', { ascending: true })
  return { data, error }
}

export const createCustomer = async (customerData: Partial<Customer>) => {
  const { data, error } = await supabase
    .from('customers')
    .insert(customerData)
    .select()
    .single()
  return { data, error }
}

export const getCustomerLedger = async (customerId: string) => {
  const { data, error } = await supabase
    .from('ledger_entries')
    .select('*')
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
  return { data, error }
}

export const createLedgerEntry = async (entryData: Partial<LedgerEntry>) => {
  const { data, error } = await supabase
    .from('ledger_entries')
    .insert(entryData)
    .select()
    .single()
  return { data, error }
}

// Export the configured supabase client as default
export default supabase