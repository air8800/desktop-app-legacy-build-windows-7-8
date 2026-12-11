-- Tracks per-shop desktop app version, auto-update progress, and exact failure reasons.
ALTER TABLE public.shops
  ADD COLUMN IF NOT EXISTS app_version TEXT,
  ADD COLUMN IF NOT EXISTS update_status TEXT DEFAULT 'up_to_date',
  ADD COLUMN IF NOT EXISTS update_target_version TEXT,
  ADD COLUMN IF NOT EXISTS update_progress INTEGER DEFAULT 0,
  ADD COLUMN IF NOT EXISTS update_error TEXT,
  ADD COLUMN IF NOT EXISTS update_checked_at TIMESTAMPTZ;

COMMENT ON COLUMN public.shops.app_version IS 'Desktop app version currently installed on this shop PC.';
COMMENT ON COLUMN public.shops.update_status IS 'Latest auto-updater state: up_to_date, checking, available, downloading, staging, ready_to_install, installing, updated, or error.';
COMMENT ON COLUMN public.shops.update_target_version IS 'Version the desktop app is downloading, staged to install, or running.';
COMMENT ON COLUMN public.shops.update_progress IS 'Download percentage (0-100).';
COMMENT ON COLUMN public.shops.update_error IS 'Technical reason when update failed or paused; cleared when healthy.';
COMMENT ON COLUMN public.shops.update_checked_at IS 'Timestamp of last update telemetry report.';

CREATE TABLE IF NOT EXISTS public.shop_update_logs (
  id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
  shop_id UUID NOT NULL REFERENCES public.shops(id) ON DELETE CASCADE,
  current_version TEXT NOT NULL,
  target_version TEXT,
  status TEXT NOT NULL,
  progress INTEGER DEFAULT 0,
  reason TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_shop_update_logs_shop_time
  ON public.shop_update_logs (shop_id, created_at DESC);

ALTER TABLE public.shop_update_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Shop owners can insert their update logs" ON public.shop_update_logs;
CREATE POLICY "Shop owners can insert their update logs"
  ON public.shop_update_logs
  FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND s.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Shop owners can read their update logs" ON public.shop_update_logs;
CREATE POLICY "Shop owners can read their update logs"
  ON public.shop_update_logs
  FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.shops s
      WHERE s.id = shop_id AND s.owner_id = auth.uid()
    )
  );

CREATE OR REPLACE VIEW public.shop_update_tracker AS
SELECT
  id AS shop_id,
  name AS shop_name,
  email,
  phone,
  app_version AS current_version,
  update_status,
  update_target_version AS target_version,
  update_progress,
  update_error AS failure_reason,
  desktop_live AS is_online_now,
  update_checked_at AS last_update_check,
  desktop_live_at AS last_seen_at
FROM public.shops
WHERE is_active = true
ORDER BY
  CASE update_status
    WHEN 'error' THEN 1
    WHEN 'ready_to_install' THEN 2
    WHEN 'downloading' THEN 3
    WHEN 'checking' THEN 4
    ELSE 5
  END,
  update_checked_at DESC NULLS LAST;
