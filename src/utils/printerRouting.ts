import {
  HybridRoutingMode,
  PrintJob,
  Printer,
  PrinterColorProfile,
  PrinterColorRole,
  PrinterConfigItem,
} from '../types';

export const PRINTER_COLOR_PROFILES_KEY = 'printer-color-profiles';
export const PRINTER_CONFIGS_KEY = 'printer-configs';
export const PRINTER_ROUTING_UPDATED_EVENT = 'printer-routing-updated';

const LARGE_PDF_PAGES_THRESHOLD = 20;
const LARGE_PDF_SECONDS_THRESHOLD = 50;

export interface ReadyPrinterAssignment {
  jobId: string;
  printerName: string;
  printerRole: PrinterColorRole;
  hybridDecision?: 'Color' | 'BW';
  reason: string;
  detailReason?: string;
}

export interface MultiPrinterQueueResult {
  topJobs: PrintJob[];
  upNext: PrintJob[];
  assignmentsByJobId: Map<string, ReadyPrinterAssignment>;
  configuredPrinterCount: number;
  idlePrinterCount: number;
  busyPrinterNames: Set<string>;
}

const PAPER_SIZE_ALIASES: Record<string, string> = {
  isoa0: 'A0',
  a0: 'A0',
  isoa1: 'A1',
  a1: 'A1',
  isoa2: 'A2',
  a2: 'A2',
  isoa3: 'A3',
  a3: 'A3',
  isoa4: 'A4',
  isoa4rotated: 'A4',
  a4: 'A4',
  isoa5: 'A5',
  isoa5rotated: 'A5',
  a5: 'A5',
  isoa6: 'A6',
  a6: 'A6',
  northamericaletter: 'LETTER',
  letter: 'LETTER',
  northamericalegal: 'LEGAL',
  legal: 'LEGAL',
  northamericaexecutive: 'EXECUTIVE',
  executive: 'EXECUTIVE',
  northamericatabloid: 'TABLOID',
  tabloid: 'TABLOID',
  jisb4: 'B4',
  b4: 'B4',
  jisb5: 'B5',
  b5: 'B5',
};

/** Normalizes Windows print schema & friendly paper size strings so A4 matches ISOA4 cleanly. */
export function normalizePaperSizeKey(rawSize?: string | null): string {
  const raw = String(rawSize || '').trim();
  if (!raw || /single\s*sided|double\s*sided/i.test(raw)) {
    return 'A4';
  }
  const compact = raw.toLowerCase().replace(/[\s_-]+/g, '');
  if (PAPER_SIZE_ALIASES[compact]) {
    return PAPER_SIZE_ALIASES[compact];
  }
  return raw.toUpperCase();
}

export function getJobEffectivePaperSize(job: PrintJob): string {
  const raw = job.recipe?.print?.paperSize || job.paper_size || 'A4';
  return normalizePaperSizeKey(raw);
}

export function getJobEffectiveColorMode(job: PrintJob): 'Color' | 'BW' {
  const recipeColor = job.recipe?.print?.colorMode;
  if (recipeColor) {
    return String(recipeColor).toLowerCase() === 'color' ? 'Color' : 'BW';
  }
  return String(job.color_mode || 'BW').toLowerCase() === 'color' ? 'Color' : 'BW';
}

export function getJobEffectiveImpressions(job: PrintJob): number {
  const pages = Math.max(1, Number(job.total_pages || job.recipe?.source?.totalPages || 1));
  const copies = Math.max(1, Number(job.copies || 1));
  return pages * copies;
}

export function getJobEstimatedSeconds(job: PrintJob): number {
  const impressions = getJobEffectiveImpressions(job);
  const colorMode = getJobEffectiveColorMode(job);
  const isDouble =
    job.recipe?.print?.duplex !== undefined
      ? Boolean(job.recipe.print.duplex)
      : String(job.print_type || '').toLowerCase() === 'double';
  const perPageSec = colorMode === 'Color' ? 4.2 : 1.6;
  const duplexMult = isDouble ? 1.35 : 1.0;
  return Math.round(8 + impressions * perPageSec * duplexMult);
}

export function getJobEffectiveCost(job: PrintJob): number {
  const recorded = Number(job.total_cost || 0);
  if (recorded > 0) return recorded;
  const impressions = getJobEffectiveImpressions(job);
  const colorMode = getJobEffectiveColorMode(job);
  return impressions * (colorMode === 'Color' ? 8 : 2);
}

export function loadPrinterConfigs(): PrinterConfigItem[] {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRINTER_CONFIGS_KEY) || '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function loadPrinterColorProfiles(): Record<string, PrinterColorProfile> {
  try {
    const parsed = JSON.parse(localStorage.getItem(PRINTER_COLOR_PROFILES_KEY) || '{}');
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function savePrinterColorProfiles(profiles: Record<string, PrinterColorProfile>): void {
  try {
    localStorage.setItem(PRINTER_COLOR_PROFILES_KEY, JSON.stringify(profiles));
    window.dispatchEvent(new CustomEvent(PRINTER_ROUTING_UPDATED_EVENT));
  } catch (err) {
    console.warn('Failed to save printer color profiles:', err);
  }
}

export function getEffectivePrinterProfile(
  printerName: string,
  profiles: Record<string, PrinterColorProfile>,
  systemPrinters: Printer[] = []
): PrinterColorProfile {
  const existing = profiles[printerName];
  const sys = systemPrinters.find((p) => p.name === printerName);
  const detectedHybrid = Boolean(sys?.supportsColor);

  if (existing) {
    return {
      printerName,
      colorRole: existing.colorRole || (detectedHybrid ? 'hybrid' : 'bw'),
      hybridMode: existing.hybridMode || 'auto',
      hybridConfirmed:
        existing.hybridConfirmed !== undefined
          ? existing.hybridConfirmed
          : existing.colorRole !== 'hybrid' || !detectedHybrid,
      detectedHybrid: existing.detectedHybrid ?? detectedHybrid,
    };
  }

  if (detectedHybrid) {
    return {
      printerName,
      colorRole: 'hybrid',
      hybridMode: 'auto',
      hybridConfirmed: false,
      detectedHybrid: true,
    };
  }

  return {
    printerName,
    colorRole: 'bw',
    hybridMode: 'prefer_bw',
    hybridConfirmed: true,
    detectedHybrid: false,
  };
}

/**
 * Returns the routing capability of a printer.
 * Unconfirmed detected-hybrid printers default safely to dedicated 'color' until the shop
 * confirms Hybrid Auto-Routing (or changes role explicitly).
 */
function getEffectiveRoutingRole(profile: PrinterColorProfile): PrinterColorRole {
  if (profile.colorRole === 'hybrid' && !profile.hybridConfirmed) {
    return 'color';
  }
  return profile.colorRole;
}

function getPrinterPaperSizesMap(configs: PrinterConfigItem[]): Map<string, Set<string>> {
  const map = new Map<string, Set<string>>();
  for (const cfg of configs) {
    const normSize = normalizePaperSizeKey(cfg.paperSize);
    for (const printerName of cfg.printers || []) {
      if (!map.has(printerName)) {
        map.set(printerName, new Set());
      }
      map.get(printerName)!.add(normSize);
    }
  }
  return map;
}

interface LaneMetrics {
  lane: 'Color' | 'BW';
  pendingJobs: PrintJob[];
  pendingWorkSeconds: number;
  pendingRevenue: number;
  maxJobSeconds: number;
  hasLargePdfBottleneck: boolean;
  dedicatedPrinterCount: number;
  busyDedicatedRemainingSec: number;
  waitPerPrinterSec: number;
  urgencyScore: number;
}

function computeLaneMetrics(
  lane: 'Color' | 'BW',
  supportedSizes: Set<string>,
  unassignedPending: PrintJob[],
  printingJobs: PrintJob[],
  busyPrinterByJobId: Map<string, string>,
  printingStartTimes: Map<string, number>,
  printerSizesMap: Map<string, Set<string>>,
  allConfiguredPrinters: string[],
  profiles: Record<string, PrinterColorProfile>,
  systemPrinters: Printer[],
  nowMs: number
): LaneMetrics {
  const matchingPending = unassignedPending.filter(
    (j) =>
      getJobEffectiveColorMode(j) === lane &&
      supportedSizes.has(getJobEffectivePaperSize(j))
  );

  let pendingWorkSeconds = 0;
  let pendingRevenue = 0;
  let maxJobSeconds = 0;
  let hasLargePdfBottleneck = false;

  for (const job of matchingPending) {
    const sec = getJobEstimatedSeconds(job);
    const impressions = getJobEffectiveImpressions(job);
    pendingWorkSeconds += sec;
    pendingRevenue += getJobEffectiveCost(job);
    if (sec > maxJobSeconds) maxJobSeconds = sec;
    if (impressions >= LARGE_PDF_PAGES_THRESHOLD || sec >= LARGE_PDF_SECONDS_THRESHOLD) {
      hasLargePdfBottleneck = true;
    }
  }

  const targetRole: PrinterColorRole = lane === 'Color' ? 'color' : 'bw';
  const dedicatedPrinters = allConfiguredPrinters.filter((name) => {
    const sizes = printerSizesMap.get(name);
    if (!sizes) return false;
    const hasOverlap = Array.from(supportedSizes).some((s) => sizes.has(s));
    if (!hasOverlap) return false;
    const role = getEffectiveRoutingRole(
      getEffectivePrinterProfile(name, profiles, systemPrinters)
    );
    return role === targetRole;
  });

  let busyDedicatedRemainingSec = 0;
  const dedicatedSet = new Set(dedicatedPrinters);

  for (const pJob of printingJobs) {
    if (getJobEffectiveColorMode(pJob) !== lane) continue;
    const pPrinter = busyPrinterByJobId.get(pJob.id);
    if (!pPrinter || !dedicatedSet.has(pPrinter)) continue;

    const est = getJobEstimatedSeconds(pJob);
    const startedAt = printingStartTimes.get(pJob.id);
    const elapsed = startedAt ? Math.max(0, (nowMs - startedAt) / 1000) : 0;
    const remaining = Math.max(8, est - elapsed);
    busyDedicatedRemainingSec += remaining;
    if (remaining > maxJobSeconds) maxJobSeconds = remaining;
    if (
      getJobEffectiveImpressions(pJob) >= LARGE_PDF_PAGES_THRESHOLD ||
      remaining >= LARGE_PDF_SECONDS_THRESHOLD
    ) {
      hasLargePdfBottleneck = true;
    }
  }

  const dedicatedCount = dedicatedPrinters.length;
  // When dedicatedCount === 0 (e.g. hybrid is the only printer capable of Color/BW), keep wait pressure high.
  const effectiveServers = dedicatedCount > 0 ? dedicatedCount : 0.35;
  const waitPerPrinterSec = (busyDedicatedRemainingSec + pendingWorkSeconds) / effectiveServers;

  // Higher revenue density (especially Color) boosts lane priority when queues are comparable,
  // while large PDFs or overwhelming wait times cleanly override cost when one lane stalls.
  const revenueMultiplier = 1 + Math.min(0.65, pendingRevenue / Math.max(80, effectiveServers * 250));
  const largePdfBonus = hasLargePdfBottleneck ? maxJobSeconds * 1.15 : 0;
  const urgencyScore = waitPerPrinterSec * revenueMultiplier + largePdfBonus;

  return {
    lane,
    pendingJobs: matchingPending,
    pendingWorkSeconds,
    pendingRevenue,
    maxJobSeconds,
    hasLargePdfBottleneck,
    dedicatedPrinterCount: dedicatedCount,
    busyDedicatedRemainingSec,
    waitPerPrinterSec,
    urgencyScore,
  };
}

/**
 * Decides whether an idle confirmed Hybrid printer should pull a Color or B&W job next.
 */
function decideHybridTargetLane(
  hybridMode: HybridRoutingMode,
  supportedSizes: Set<string>,
  unassignedPending: PrintJob[],
  printingJobs: PrintJob[],
  busyPrinterByJobId: Map<string, string>,
  printingStartTimes: Map<string, number>,
  printerSizesMap: Map<string, Set<string>>,
  allConfiguredPrinters: string[],
  profiles: Record<string, PrinterColorProfile>,
  systemPrinters: Printer[],
  nowMs: number
): { lane: 'Color' | 'BW'; reason: string; detailReason: string } | null {
  const colorMetrics = computeLaneMetrics(
    'Color',
    supportedSizes,
    unassignedPending,
    printingJobs,
    busyPrinterByJobId,
    printingStartTimes,
    printerSizesMap,
    allConfiguredPrinters,
    profiles,
    systemPrinters,
    nowMs
  );
  const bwMetrics = computeLaneMetrics(
    'BW',
    supportedSizes,
    unassignedPending,
    printingJobs,
    busyPrinterByJobId,
    printingStartTimes,
    printerSizesMap,
    allConfiguredPrinters,
    profiles,
    systemPrinters,
    nowMs
  );

  if (colorMetrics.pendingJobs.length === 0 && bwMetrics.pendingJobs.length === 0) {
    return null;
  }
  if (colorMetrics.pendingJobs.length === 0) {
    return {
      lane: 'BW',
      reason:
        hybridMode === 'auto'
          ? 'Auto → B&W (helping B&W queue)'
          : 'Hybrid → B&W (no color waiting)',
      detailReason:
        hybridMode === 'auto'
          ? `No Color jobs are currently waiting, so this Hybrid printer automatically picked up the Black & White queue (${bwMetrics.pendingJobs.length} waiting).`
          : `No Color jobs are waiting, so this Hybrid printer stepped in to print the Black & White job.`,
    };
  }
  if (bwMetrics.pendingJobs.length === 0) {
    return {
      lane: 'Color',
      reason:
        hybridMode === 'auto'
          ? 'Auto → Color (helping Color queue)'
          : 'Hybrid → Color (no B&W waiting)',
      detailReason:
        hybridMode === 'auto'
          ? `No Black & White jobs are waiting right now, so this Hybrid printer automatically took the Color job (${colorMetrics.pendingJobs.length} waiting).`
          : `No Black & White jobs are waiting, so this Hybrid printer is handling the Color job.`,
    };
  }

  if (hybridMode === 'prefer_color') {
    return {
      lane: 'Color',
      reason: 'Hybrid → Color (Prefer Color)',
      detailReason: 'Hybrid mode is set to Color First, so this Color job takes priority over waiting Black & White jobs.',
    };
  }
  if (hybridMode === 'prefer_bw') {
    return {
      lane: 'BW',
      reason: 'Hybrid → B&W (Prefer B&W)',
      detailReason: 'Hybrid mode is set to B&W First, so this Black & White job takes priority over waiting Color jobs.',
    };
  }

  // Hybrid Auto: balance wait period, queue depth, revenue/cost value, and large-PDF bottlenecks.
  if (colorMetrics.urgencyScore >= bwMetrics.urgencyScore) {
    const reason =
      colorMetrics.hasLargePdfBottleneck && !bwMetrics.hasLargePdfBottleneck
        ? 'Auto → Color (large Color PDF wait)'
        : colorMetrics.pendingJobs.length >= 2
          ? `Auto → Color (${colorMetrics.pendingJobs.length} Color waiting · high value)`
          : 'Auto → Color (faster Color finish)';
    const detailReason =
      colorMetrics.hasLargePdfBottleneck && !bwMetrics.hasLargePdfBottleneck
        ? `Chosen for Color because a large Color PDF is holding up the Color lane (${colorMetrics.pendingJobs.length} Color waiting).`
        : `Chosen for Color based on higher order value and queue wait (${colorMetrics.pendingJobs.length} Color vs ${bwMetrics.pendingJobs.length} B&W waiting).`;
    return { lane: 'Color', reason, detailReason };
  }

  const reason =
    bwMetrics.hasLargePdfBottleneck && !colorMetrics.hasLargePdfBottleneck
      ? 'Auto → B&W (large B&W PDF wait)'
      : bwMetrics.pendingJobs.length >= 3
        ? `Auto → B&W (${bwMetrics.pendingJobs.length} B&W queued)`
        : 'Auto → B&W (clearing B&W wait)';
  const detailReason =
    bwMetrics.hasLargePdfBottleneck && !colorMetrics.hasLargePdfBottleneck
      ? `Chosen for Black & White because a large PDF is keeping B&W printers busy (${bwMetrics.pendingJobs.length} B&W jobs waiting).`
      : `Chosen for Black & White to clear heavier B&W queue wait (${bwMetrics.pendingJobs.length} B&W vs ${colorMetrics.pendingJobs.length} Color waiting).`;
  return { lane: 'BW', reason, detailReason };
}

/**
 * Computes multi-printer Ready-to-Print slots so up to N idle configured printers each spotlight
 * their best matching waiting order in parallel, alongside all currently printing jobs.
 */
export function computeMultiPrinterQueue(
  printingJobs: PrintJob[],
  pendingJobs: PrintJob[],
  configs: PrinterConfigItem[],
  profiles: Record<string, PrinterColorProfile>,
  systemPrinters: Printer[],
  busyPrinterByJobId: Map<string, string>,
  printingStartTimes: Map<string, number>,
  nowMs: number = Date.now(),
  spoolerBusyPrinters?: Set<string>,
  erroredPrinterNames?: Set<string>
): MultiPrinterQueueResult {
  const printerSizesMap = getPrinterPaperSizesMap(configs);
  const allConfiguredPrinters = Array.from(printerSizesMap.keys());
  const busyPrinterNames = new Set<string>(spoolerBusyPrinters ? Array.from(spoolerBusyPrinters) : []);
  const assignmentsByJobId = new Map<string, ReadyPrinterAssignment>();

  for (const pJob of printingJobs) {
    const activePrinter = busyPrinterByJobId.get(pJob.id);
    if (activePrinter) {
      busyPrinterNames.add(activePrinter);
      const profile = getEffectivePrinterProfile(activePrinter, profiles, systemPrinters);
      assignmentsByJobId.set(pJob.id, {
        jobId: pJob.id,
        printerName: activePrinter,
        printerRole: getEffectiveRoutingRole(profile),
        reason: `Printing on ${activePrinter}`,
      });
    }
  }

  if (allConfiguredPrinters.length === 0) {
    const top = printingJobs.length > 0 ? [...printingJobs] : pendingJobs.length > 0 ? [pendingJobs[0]] : [];
    const topIds = new Set(top.map((j) => j.id));
    return {
      topJobs: top,
      upNext: pendingJobs.filter((j) => !topIds.has(j.id)),
      assignmentsByJobId,
      configuredPrinterCount: 0,
      idlePrinterCount: 0,
      busyPrinterNames,
    };
  }

  const idlePrinters = allConfiguredPrinters.filter(
    (name) => !busyPrinterNames.has(name) && !erroredPrinterNames?.has(name)
  );
  const assignedPendingIds = new Set<string>();
  const readyJobs: PrintJob[] = [];

  const getUnassigned = () => pendingJobs.filter((j) => !assignedPendingIds.has(j.id));

  // Pass 1 & Pass 2: Idle specialist (dedicated B&W and dedicated Color) printers claim first
  // so hybrid printers stay flexible to help whichever lane actually needs relief.
  for (const rolePass of ['bw', 'color'] as const) {
    for (const printerName of idlePrinters) {
      const profile = getEffectivePrinterProfile(printerName, profiles, systemPrinters);
      const effectiveRole = getEffectiveRoutingRole(profile);
      if (effectiveRole !== rolePass) continue;

      const supportedSizes = printerSizesMap.get(printerName);
      if (!supportedSizes) continue;

      const desiredColor: 'Color' | 'BW' = rolePass === 'color' ? 'Color' : 'BW';
      const match = getUnassigned().find(
        (job) =>
          getJobEffectiveColorMode(job) === desiredColor &&
          supportedSizes.has(getJobEffectivePaperSize(job))
      );

      if (match) {
        assignedPendingIds.add(match.id);
        readyJobs.push(match);
        assignmentsByJobId.set(match.id, {
          jobId: match.id,
          printerName,
          printerRole: effectiveRole,
          reason: rolePass === 'color' ? 'Dedicated Color' : 'Dedicated B&W',
          detailReason:
            rolePass === 'color'
              ? 'Matched directly to this idle Dedicated Color printer by paper size and Color capability.'
              : 'Matched directly to this idle Dedicated Black & White printer by paper size.',
        });
      }
    }
  }

  // Pass 3: Idle confirmed Hybrid printers evaluate remaining demand & choose Color vs B&W
  for (const printerName of idlePrinters) {
    const profile = getEffectivePrinterProfile(printerName, profiles, systemPrinters);
    const effectiveRole = getEffectiveRoutingRole(profile);
    if (effectiveRole !== 'hybrid') continue;

    const supportedSizes = printerSizesMap.get(printerName);
    if (!supportedSizes) continue;

    const remaining = getUnassigned();
    const decision = decideHybridTargetLane(
      profile.hybridMode,
      supportedSizes,
      remaining,
      printingJobs,
      busyPrinterByJobId,
      printingStartTimes,
      printerSizesMap,
      allConfiguredPrinters,
      profiles,
      systemPrinters,
      nowMs
    );

    if (!decision) continue;

    const match = remaining.find(
      (job) =>
        getJobEffectiveColorMode(job) === decision.lane &&
        supportedSizes.has(getJobEffectivePaperSize(job))
    );

    if (match) {
      assignedPendingIds.add(match.id);
      readyJobs.push(match);
      assignmentsByJobId.set(match.id, {
        jobId: match.id,
        printerName,
        printerRole: 'hybrid',
        hybridDecision: decision.lane,
        reason: decision.reason,
        detailReason: decision.detailReason,
      });
    }
  }

  // Sort Ready-to-Print cards cleanly in queue arrival order while keeping Printing Now cards first.
  readyJobs.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());

  let topJobs: PrintJob[] = [...printingJobs, ...readyJobs];

  // Safety fallback: if nothing is printing and configured printers couldn't match the first job
  // (e.g., an A3 job arrived while only A4 is configured), still show the oldest pending job
  // as Ready to Print so orders are never hidden.
  if (topJobs.length === 0 && pendingJobs.length > 0) {
    topJobs = [pendingJobs[0]];
  }

  const topIds = new Set(topJobs.map((j) => j.id));
  const upNext = pendingJobs.filter((j) => !topIds.has(j.id));

  return {
    topJobs,
    upNext,
    assignmentsByJobId,
    configuredPrinterCount: allConfiguredPrinters.length,
    idlePrinterCount: idlePrinters.length,
    busyPrinterNames,
  };
}

/**
 * Resolves the best printer for an explicit Print Now click on any job.
 * Honors an already computed idle slot, otherwise picks an idle compatible printer (dedicated first,
 * then hybrid), falling back to a compatible busy printer or system default only if needed.
 */
export function resolveBestPrinterForJob(
  job: PrintJob,
  configs: PrinterConfigItem[],
  profiles: Record<string, PrinterColorProfile>,
  systemPrinters: Printer[],
  busyPrinterNames: Set<string>,
  plannedAssignment?: ReadyPrinterAssignment,
  erroredPrinterNames?: Set<string>
): string | null {
  if (
    plannedAssignment &&
    !busyPrinterNames.has(plannedAssignment.printerName) &&
    !erroredPrinterNames?.has(plannedAssignment.printerName)
  ) {
    return plannedAssignment.printerName;
  }

  const paperKey = getJobEffectivePaperSize(job);
  const colorMode = getJobEffectiveColorMode(job);

  const configuredForSize = configs
    .filter((cfg) => normalizePaperSizeKey(cfg.paperSize) === paperKey)
    .flatMap((cfg) => cfg.printers || []);

  const candidates = Array.from(new Set(configuredForSize));

  if (candidates.length > 0) {
    const scoreCandidate = (printerName: string): number => {
      const profile = getEffectivePrinterProfile(printerName, profiles, systemPrinters);
      const role = getEffectiveRoutingRole(profile);
      const isBusy = busyPrinterNames.has(printerName);
      const hasError = Boolean(erroredPrinterNames?.has(printerName));
      let score = 0;

      if (!isBusy) score += 100;
      if (hasError) score -= 250;

      if (colorMode === 'Color') {
        if (role === 'color') score += 50;
        else if (role === 'hybrid') score += profile.hybridMode === 'prefer_bw' ? 25 : 40;
        else score -= 40; // Avoid sending Color jobs to B&W-only printers unless no other exists
      } else {
        if (role === 'bw') score += 50;
        else if (role === 'hybrid') score += profile.hybridMode === 'prefer_color' ? 25 : 38;
        else score -= 35; // Avoid sending B&W jobs to Color-only printers unless forced
      }

      return score;
    };

    const sorted = [...candidates].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    return sorted[0];
  }

  // Fallback to physical system printers
  const matchingSystem = systemPrinters.filter((p) => !busyPrinterNames.has(p.name));
  if (colorMode === 'Color') {
    const colorCapable = matchingSystem.find((p) => p.supportsColor) || systemPrinters.find((p) => p.supportsColor);
    if (colorCapable) return colorCapable.name;
  }
  const def = matchingSystem.find((p) => p.default) || systemPrinters.find((p) => p.default) || matchingSystem[0] || systemPrinters[0];
  return def?.name || null;
}
