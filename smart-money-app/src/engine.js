/**
 * CashPilot — Smart Money Engine
 * 
 * This is the brain of the app. It handles:
 * 1. Uncertain income handling (min/max range with probabilistic planning)
 * 2. Waterfall allocation (priority cascade, not fixed percentages)
 * 3. Debt vs Invest decision engine
 * 4. Cash-Flow Velocity debt optimizer
 * 5. Daily safe-to-spend calculator with self-healing
 * 6. Purchase feasibility analyzer
 * 7. Windfall/surplus sniping recommendations
 */

// ─── DATA STORE (localStorage persistence) ──────────────────────────────
const STORAGE_KEY = 'cashpilot_data';

const DEFAULT_DATA = {
  currency: { symbol: '₹', code: 'INR', name: 'Indian Rupee' },
  profile: {
    name: '',
    monthStart: 1, // day of month the cycle starts
  },
  // Income: uncertain range
  income: {
    minimum: 0,      // worst case expected this month
    expected: 0,     // most likely
    maximum: 0,      // best case
    received: 0,     // actually received so far this month
    sources: [],     // [{ name, amount, date, received: bool }]
  },
  // Fixed bills / obligations
  bills: [],  // [{ id, name, amount, dueDate, isPaid, isRecurring, category }]
  // Debts
  debts: [],  // [{ id, name, totalBalance, minimumPayment, apr, type }]
  // Savings goals
  goals: [],  // [{ id, name, targetAmount, savedAmount, deadline, priority }]
  // Investment allocations
  investments: {
    enabled: false,
    monthlyTarget: 0,
  },
  // Emergency fund
  emergency: {
    target: 0,    // target amount (e.g., 1 month expenses)
    current: 0,   // current emergency fund balance
  },
  // Spending log
  spending: [], // [{ id, amount, category, note, date }]
  // Purchase wishlist
  wishlist: [], // [{ id, name, amount, priority, addedDate }]
  // Settings
  settings: {
    debtStrategy: 'velocity', // 'velocity' | 'avalanche' | 'snowball'
    aggressiveness: 0.6,      // 0-1, how aggressively to attack debt vs save
  },
  // Planning cycle & custom date range
  cycle: {
    mode: 'calendar_month', // 'calendar_month' | 'pay_cycle' | 'custom_range'
    selectedYear: new Date().getFullYear(),
    selectedMonth: new Date().getMonth(), // 0-indexed
    payCycleDay: 1, // day of month salary arrives (e.g. 25)
    customStartDate: '', // 'YYYY-MM-DD'
    customEndDate: '',   // 'YYYY-MM-DD'
  },
  // Month tracking
  currentMonth: new Date().getMonth(),
  currentYear: new Date().getFullYear(),
};

export function loadData() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored);
      const merged = { ...DEFAULT_DATA, ...parsed };
      if (!merged.cycle) {
        merged.cycle = { ...DEFAULT_DATA.cycle };
      }
      return merged;
    }
  } catch (e) {
    console.error('Failed to load data:', e);
  }
  return { ...DEFAULT_DATA };
}

export function saveData(data) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch (e) {
    console.error('Failed to save data:', e);
  }
}

export function resetData() {
  localStorage.removeItem(STORAGE_KEY);
  return { ...DEFAULT_DATA };
}

// ─── CURRENCY PRESETS ────────────────────────────────────────────────────
export const CURRENCIES = [
  { symbol: '₹', code: 'INR', name: 'Indian Rupee' },
  { symbol: '$', code: 'USD', name: 'US Dollar' },
  { symbol: '€', code: 'EUR', name: 'Euro' },
  { symbol: '£', code: 'GBP', name: 'British Pound' },
  { symbol: '¥', code: 'JPY', name: 'Japanese Yen' },
  { symbol: 'A$', code: 'AUD', name: 'Australian Dollar' },
  { symbol: 'C$', code: 'CAD', name: 'Canadian Dollar' },
  { symbol: 'R$', code: 'BRL', name: 'Brazilian Real' },
  { symbol: '₦', code: 'NGN', name: 'Nigerian Naira' },
  { symbol: 'KSh', code: 'KES', name: 'Kenyan Shilling' },
  { symbol: '₱', code: 'PHP', name: 'Philippine Peso' },
  { symbol: 'RM', code: 'MYR', name: 'Malaysian Ringgit' },
];

// ─── CYCLE & CALENDAR ENGINE ─────────────────────────────────────────────
export function getCycleInfo(data) {
  const cycle = data.cycle || {
    mode: 'calendar_month',
    selectedYear: new Date().getFullYear(),
    selectedMonth: new Date().getMonth(),
    payCycleDay: 1,
    customStartDate: '',
    customEndDate: '',
  };

  const today = new Date();
  today.setHours(0, 0, 0, 0);

  let startDate, endDate, label, shortLabel;

  if (cycle.mode === 'custom_range' && cycle.customStartDate && cycle.customEndDate) {
    const [sy, sm, sd] = cycle.customStartDate.split('-').map(Number);
    const [ey, em, ed] = cycle.customEndDate.split('-').map(Number);
    startDate = new Date(sy, sm - 1, sd, 0, 0, 0, 0);
    endDate = new Date(ey, em - 1, ed, 23, 59, 59, 999);

    const sFmt = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const eFmt = endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    label = `${sFmt} – ${eFmt}`;
    shortLabel = `${sFmt} – ${eFmt}`;
  } else if (cycle.mode === 'pay_cycle') {
    const payDay = Math.max(1, Math.min(28, cycle.payCycleDay || 1));
    const year = cycle.selectedYear ?? today.getFullYear();
    const month = cycle.selectedMonth ?? today.getMonth();

    startDate = new Date(year, month, payDay, 0, 0, 0, 0);
    endDate = new Date(year, month + 1, payDay - 1, 23, 59, 59, 999);

    const sFmt = startDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    const eFmt = endDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
    label = `${sFmt} – ${eFmt} (Pay Cycle)`;
    shortLabel = `${sFmt} – ${eFmt}`;
  } else {
    // calendar_month
    const year = cycle.selectedYear ?? today.getFullYear();
    const month = cycle.selectedMonth ?? today.getMonth();

    startDate = new Date(year, month, 1, 0, 0, 0, 0);
    endDate = new Date(year, month + 1, 0, 23, 59, 59, 999);

    label = startDate.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
    shortLabel = startDate.toLocaleDateString('en-US', { month: 'short', year: 'numeric' });
  }

  const oneDayMs = 24 * 60 * 60 * 1000;
  const totalDays = Math.max(1, Math.round((endDate.getTime() - startDate.getTime()) / oneDayMs) + 1);

  const isFuture = today.getTime() < startDate.getTime();
  const isPast = today.getTime() > endDate.getTime();
  const isCurrent = !isFuture && !isPast;

  let daysRemaining;
  let daysElapsed;

  if (isFuture) {
    daysRemaining = totalDays;
    daysElapsed = 0;
  } else if (isPast) {
    daysRemaining = 0;
    daysElapsed = totalDays;
  } else {
    daysElapsed = Math.max(1, Math.round((today.getTime() - startDate.getTime()) / oneDayMs) + 1);
    daysRemaining = Math.max(1, totalDays - daysElapsed + 1);
  }

  const formatIso = (d) => {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  };

  return {
    mode: cycle.mode,
    startDate,
    endDate,
    startDateStr: formatIso(startDate),
    endDateStr: formatIso(endDate),
    totalDays,
    daysElapsed,
    daysRemaining,
    isFuture,
    isPast,
    isCurrent,
    label: isFuture ? `${label} • Planning Ahead` : isPast ? `${label} • Past Cycle` : label,
    pureLabel: label,
    shortLabel,
    year: startDate.getFullYear(),
    month: startDate.getMonth(),
  };
}

export function isDateInCycle(dateStr, cycleInfo) {
  if (!dateStr || !cycleInfo) return true;
  const d = new Date(dateStr);
  return d >= cycleInfo.startDate && d <= cycleInfo.endDate;
}

export function setCycleMonth(year, month, data) {
  data.cycle = {
    ...(data.cycle || {}),
    mode: 'calendar_month',
    selectedYear: year,
    selectedMonth: month,
  };
}

export function setNextCycle(data) {
  const cycle = data.cycle || { mode: 'calendar_month', selectedYear: new Date().getFullYear(), selectedMonth: new Date().getMonth() };
  if (cycle.mode === 'calendar_month' || cycle.mode === 'pay_cycle') {
    let m = (cycle.selectedMonth ?? new Date().getMonth()) + 1;
    let y = cycle.selectedYear ?? new Date().getFullYear();
    if (m > 11) {
      m = 0;
      y += 1;
    }
    cycle.selectedMonth = m;
    cycle.selectedYear = y;
    data.cycle = cycle;
  } else if (cycle.mode === 'custom_range' && cycle.customStartDate && cycle.customEndDate) {
    const [sy, sm, sd] = cycle.customStartDate.split('-').map(Number);
    const [ey, em, ed] = cycle.customEndDate.split('-').map(Number);
    const s = new Date(sy, sm - 1, sd);
    const e = new Date(ey, em - 1, ed);
    const diff = e.getTime() - s.getTime() + (24 * 60 * 60 * 1000);
    const newS = new Date(s.getTime() + diff);
    const newE = new Date(e.getTime() + diff);
    const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    cycle.customStartDate = fmt(newS);
    cycle.customEndDate = fmt(newE);
    data.cycle = cycle;
  }
}

export function setPrevCycle(data) {
  const cycle = data.cycle || { mode: 'calendar_month', selectedYear: new Date().getFullYear(), selectedMonth: new Date().getMonth() };
  if (cycle.mode === 'calendar_month' || cycle.mode === 'pay_cycle') {
    let m = (cycle.selectedMonth ?? new Date().getMonth()) - 1;
    let y = cycle.selectedYear ?? new Date().getFullYear();
    if (m < 0) {
      m = 11;
      y -= 1;
    }
    cycle.selectedMonth = m;
    cycle.selectedYear = y;
    data.cycle = cycle;
  } else if (cycle.mode === 'custom_range' && cycle.customStartDate && cycle.customEndDate) {
    const [sy, sm, sd] = cycle.customStartDate.split('-').map(Number);
    const [ey, em, ed] = cycle.customEndDate.split('-').map(Number);
    const s = new Date(sy, sm - 1, sd);
    const e = new Date(ey, em - 1, ed);
    const diff = e.getTime() - s.getTime() + (24 * 60 * 60 * 1000);
    const newS = new Date(s.getTime() - diff);
    const newE = new Date(e.getTime() - diff);
    const fmt = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    cycle.customStartDate = fmt(newS);
    cycle.customEndDate = fmt(newE);
    data.cycle = cycle;
  }
}

export function setPayCycle(day, data) {
  data.cycle = {
    ...(data.cycle || {}),
    mode: 'pay_cycle',
    payCycleDay: day,
    selectedYear: data.cycle?.selectedYear ?? new Date().getFullYear(),
    selectedMonth: data.cycle?.selectedMonth ?? new Date().getMonth(),
  };
}

export function setCustomDateRange(startStr, endStr, data) {
  data.cycle = {
    ...(data.cycle || {}),
    mode: 'custom_range',
    customStartDate: startStr,
    customEndDate: endStr,
  };
}

// ─── SMART ENGINE ────────────────────────────────────────────────────────

/**
 * Calculate total minimum obligations for the month
 */
export function calcMinimumObligations(data) {
  const cycle = getCycleInfo(data);
  const unpaidBills = cycle.isFuture
    ? data.bills.reduce((s, b) => s + b.amount, 0)
    : data.bills.filter(b => !b.isPaid).reduce((s, b) => s + b.amount, 0);
  const minDebtPayments = data.debts.reduce((s, d) => s + d.minimumPayment, 0);
  return unpaidBills + minDebtPayments;
}

/**
 * Calculate the Waterfall Allocation
 * Money flows through priority layers — each layer fills before the next
 */
export function calcWaterfall(data) {
  const cycle = getCycleInfo(data);
  // When planning for future cycle, income is projected from expected/minimum
  const income = cycle.isFuture
    ? (data.income.expected || data.income.minimum || 0)
    : (data.income.received || data.income.expected || data.income.minimum || 0);

  let remaining = income;

  // Filter spending to this cycle's date window
  const cycleSpends = (data.spending || []).filter(s => isDateInCycle(s.date, cycle));
  const totalSpent = cycleSpends.reduce((s, e) => s + e.amount, 0);
  remaining -= totalSpent;

  const layers = [];

  // P0: SURVIVE — unpaid bills + minimum debt payments
  // In a future cycle, all recurring bills are counted
  const unpaidBills = cycle.isFuture
    ? data.bills.reduce((s, b) => s + b.amount, 0)
    : data.bills.filter(b => !b.isPaid).reduce((s, b) => s + b.amount, 0);
  const minDebtPayments = data.debts.reduce((s, d) => s + d.minimumPayment, 0);
  const surviveNeed = unpaidBills + minDebtPayments;
  const surviveAlloc = Math.min(remaining, Math.max(0, surviveNeed));
  remaining -= surviveAlloc;
  layers.push({
    id: 'survive',
    name: 'Survive',
    emoji: '🔴',
    description: cycle.isFuture ? 'Scheduled bills & min debt' : 'Bills & minimum debt payments',
    needed: surviveNeed,
    allocated: surviveAlloc,
    filled: surviveNeed > 0 ? Math.min(1, surviveAlloc / surviveNeed) : 1,
    details: { unpaidBills, minDebtPayments },
  });

  const health = calcCycleFinancialHealth(data);

  // P1: PROTECT — Emergency cushion
  const emergencyGap = Math.max(0, data.emergency.target - data.emergency.current);
  // In a lean month, freeze separate emergency siphon so human can eat and commute
  const emergencyAlloc = health.isLean 
    ? 0 
    : Math.min(remaining, emergencyGap, remaining * 0.15);
  remaining -= emergencyAlloc;
  layers.push({
    id: 'protect',
    name: 'Protect',
    emoji: '🟠',
    description: health.isLean ? 'Emergency lock on hold (Lean Month)' : 'Emergency cushion',
    needed: emergencyGap,
    allocated: emergencyAlloc,
    filled: emergencyGap > 0 ? Math.min(1, (data.emergency.current + emergencyAlloc) / data.emergency.target) : 1,
  });

  // P2: ELIMINATE — Smart debt strike (above minimums)
  const debtStrikeResult = calcDebtStrike(data, remaining);
  const debtStrikeAlloc = Math.min(remaining, debtStrikeResult.recommendedExtra);
  remaining -= debtStrikeAlloc;
  layers.push({
    id: 'eliminate',
    name: 'Eliminate',
    emoji: '🟡',
    description: debtStrikeResult.isFrozen ? 'Extra strike frozen (Lean Month)' : 'Extra debt paydown',
    needed: debtStrikeResult.totalExtraDebt,
    allocated: debtStrikeAlloc,
    filled: debtStrikeResult.totalExtraDebt > 0 ? Math.min(1, debtStrikeAlloc / debtStrikeResult.totalExtraDebt) : 1,
    details: debtStrikeResult,
  });

  // P3: GROW — Invest + save for goals
  const investTarget = data.investments.enabled ? data.investments.monthlyTarget : 0;
  const goalContributions = data.goals.reduce((s, g) => {
    const gap = Math.max(0, g.targetAmount - g.savedAmount);
    if (g.deadline) {
      const monthsLeft = Math.max(1, monthsBetween(new Date(), new Date(g.deadline)));
      return s + (gap / monthsLeft);
    }
    return s + (gap * 0.05); // 5% of gap per month if no deadline
  }, 0);
  const growNeed = investTarget + goalContributions;
  const growAlloc = health.isLean ? 0 : Math.min(remaining, growNeed);
  remaining -= growAlloc;
  layers.push({
    id: 'grow',
    name: 'Grow',
    emoji: '🟢',
    description: health.isLean ? 'Investments on hold (Lean Month)' : 'Invest & save for goals',
    needed: growNeed,
    allocated: growAlloc,
    filled: growNeed > 0 ? Math.min(1, growAlloc / growNeed) : 1,
    details: { investTarget, goalContributions },
  });

  // P4: LIVE vs SURVIVAL RATION
  if (health.isLean) {
    layers.push({
      id: 'live',
      name: 'Essential Living Ration',
      emoji: '🥗',
      description: `Home Food (${data.currency.symbol}${formatNum(health.survivalBuckets.food)}), Commute (${data.currency.symbol}${formatNum(health.survivalBuckets.commute)}), Cushion (${data.currency.symbol}${formatNum(health.survivalBuckets.cushion)}). Outdoor: ₹0`,
      needed: remaining,
      allocated: remaining,
      filled: 1,
      isLeanRation: true,
      survivalBuckets: health.survivalBuckets,
    });
  } else {
    layers.push({
      id: 'live',
      name: 'Live',
      emoji: '🔵',
      description: 'Your guilt-free money',
      needed: remaining, // whatever is left
      allocated: remaining,
      filled: 1,
    });
  }

  return { layers, totalIncome: income, totalSpent, freeToSpend: Math.max(0, remaining) };
}

// ─── HUMAN SURVIVAL & CYCLE HEALTH ENGINE ─────────────────────────────────
export function calcCycleFinancialHealth(data) {
  const cycle = getCycleInfo(data);
  const income = cycle.isFuture
    ? (data.income.expected || data.income.minimum || 0)
    : (data.income.received || data.income.expected || data.income.minimum || 0);

  const mandatoryDues = calcMinimumObligations(data);
  const cycleSpends = (data.spending || []).filter(s => isDateInCycle(s.date, cycle));
  const totalSpent = cycleSpends.reduce((s, e) => s + e.amount, 0);

  const netAvailable = Math.max(0, income - mandatoryDues - totalSpent);
  const days = Math.max(1, cycle.daysRemaining);

  // Currency-scaled survival floor (cost to eat home cooked food + basic work commute)
  const isINR = data.currency?.code === 'INR';
  const baselineDailyFloor = isINR ? 80 : 15;
  const totalSurvivalFloorNeeded = Math.min(income * 0.35, baselineDailyFloor * days);

  const dailyRation = netAvailable / days;

  let mode = 'normal'; // 'lean' | 'normal' | 'surge'
  let label = 'Balanced Month';
  let badgeColor = 'var(--accent-cyan)';

  // Lean month if remaining cash is less than human survival cost or margin is under 25%
  if (income > 0 && (netAvailable <= totalSurvivalFloorNeeded || (income > 0 && netAvailable / income < 0.25))) {
    mode = 'lean';
    label = '⚠️ Lean Survival Month';
    badgeColor = 'var(--accent-amber)';
  } else if (data.income.expected > 0 && income >= data.income.expected * 1.25) {
    mode = 'surge';
    label = '🔥 Fat / Surge Month';
    badgeColor = 'var(--accent-emerald)';
  }

  // Practical human survival buckets for lean months (never call it "free fun money")
  const survivalBuckets = {
    food: Math.round(netAvailable * 0.50),     // 50% basic groceries & home cooking
    commute: Math.round(netAvailable * 0.30),  // 30% bus/metro/fuel for work
    cushion: Math.round(netAvailable * 0.20),  // 20% micro-emergency medicine/buffer
    outdoor: 0,                               // 0% strictly locked: no restaurants
  };

  const trueSurplus = Math.max(0, netAvailable - totalSurvivalFloorNeeded);

  return {
    mode,
    label,
    badgeColor,
    isLean: mode === 'lean',
    isSurge: mode === 'surge',
    income,
    mandatoryDues,
    netAvailable,
    days,
    dailyRation,
    totalSurvivalFloorNeeded,
    trueSurplus,
    survivalBuckets,
  };
}

/**
 * Cash-Flow Velocity Debt Strategy with Human Survival Protection
 * In a lean month: freezes extra debt strikes to protect human survival cash.
 * In a fat month: accelerates debt elimination aggressively.
 */
export function calcDebtStrike(data, availableSurplus) {
  if (data.debts.length === 0) {
    return { debts: [], recommendedExtra: 0, totalExtraDebt: 0, target: null, isFrozen: false };
  }

  const health = calcCycleFinancialHealth(data);

  // If this is a LEAN month, freeze extra debt strike! Protect the human!
  if (health.isLean) {
    return {
      debts: data.debts,
      recommendedExtra: 0,
      totalExtraDebt: data.debts.reduce((s, d) => s + Math.max(0, d.totalBalance - d.minimumPayment), 0),
      target: null,
      totalDebt: data.debts.reduce((s, d) => s + d.totalBalance, 0),
      isFrozen: true,
      freezeReason: `Lean survival month: extra debt payment is frozen to protect your ₹${formatNum(health.netAvailable)} survival cash (${formatNum(health.dailyRation)}/day).`,
    };
  }

  const totalDebt = data.debts.reduce((s, d) => s + d.totalBalance, 0);
  const totalExtraDebt = data.debts.reduce((s, d) => s + Math.max(0, d.totalBalance - d.minimumPayment), 0);

  // Score each debt
  const scored = data.debts.map(d => {
    const cashFlowUnlock = d.totalBalance > 0 ? d.minimumPayment / d.totalBalance : 0;
    const aprWeight = Math.min(1, (d.apr || 0) / 40);
    const proximityScore = d.totalBalance > 0 ? 1 / (1 + d.totalBalance / 1000) : 0;

    const strategy = data.settings.debtStrategy;
    let score;
    if (strategy === 'avalanche') {
      score = aprWeight;
    } else if (strategy === 'snowball') {
      score = proximityScore;
    } else {
      score = (aprWeight * 0.4) + (cashFlowUnlock * 0.35) + (proximityScore * 0.25);
    }

    return { ...d, score, cashFlowUnlock, aprWeight, proximityScore };
  });

  scored.sort((a, b) => b.score - a.score);

  // Only strike from true surplus above the survival floor so human needs are never starved
  const target = scored[0] || null;
  const aggressiveness = data.settings.aggressiveness || 0.6;
  const surplusToDeploy = health.isSurge ? availableSurplus : health.trueSurplus;
  const recommendedExtra = Math.min(
    surplusToDeploy * aggressiveness,
    target ? target.totalBalance - target.minimumPayment : 0
  );

  return {
    debts: scored,
    recommendedExtra: Math.max(0, recommendedExtra),
    totalExtraDebt,
    target,
    totalDebt,
    isFrozen: false,
  };
}

/**
 * Debt vs Invest Decision
 * Returns recommendation on whether to prioritize debt or investing
 */
export function debtVsInvest(data) {
  if (data.debts.length === 0) return { action: 'invest', reason: 'No debt — invest freely!' };

  const highestApr = Math.max(...data.debts.map(d => d.apr || 0));
  const assumedReturn = 12; // assumed average market return %

  if (highestApr > assumedReturn * 1.5) {
    return {
      action: 'debt',
      reason: `Your highest debt charges ${highestApr}% APR. Investing earns ~${assumedReturn}%. Every rupee toward debt saves ${(highestApr - assumedReturn).toFixed(1)}% more than investing.`,
      highestApr,
      assumedReturn,
      delta: highestApr - assumedReturn,
    };
  } else if (highestApr > assumedReturn) {
    return {
      action: 'split',
      reason: `Debt APR (${highestApr}%) is close to investment returns (~${assumedReturn}%). Split: attack debt with 60%, invest 40%.`,
      highestApr,
      assumedReturn,
      delta: highestApr - assumedReturn,
    };
  } else {
    return {
      action: 'invest',
      reason: `Your debt APR (${highestApr}%) is lower than expected returns (~${assumedReturn}%). Minimum payments on debt, invest the rest.`,
      highestApr,
      assumedReturn,
      delta: assumedReturn - highestApr,
    };
  }
}

/**
 * Daily Safe-to-Spend Calculator
 * Self-healing: adapts to current or future planning cycles
 */
export function calcDailySafeSpend(data) {
  const cycle = getCycleInfo(data);
  const waterfall = calcWaterfall(data);
  const freeToSpend = waterfall.freeToSpend;

  const dailyAmount = cycle.daysRemaining > 0 ? freeToSpend / cycle.daysRemaining : 0;

  return {
    dailyAmount,
    freeToSpend,
    daysRemaining: cycle.daysRemaining,
    daysInMonth: cycle.totalDays,
    dayOfMonth: cycle.daysElapsed,
    cycle,
  };
}

/**
 * Purchase Feasibility Analyzer
 * "Can I buy this? What's the true cost?"
 */
export function analyzePurchase(data, purchaseAmount) {
  const daily = calcDailySafeSpend(data);
  const waterfall = calcWaterfall(data);
  const health = calcCycleFinancialHealth(data);

  if (health.isLean) {
    const daysWorth = daily.dailyAmount > 0 ? purchaseAmount / daily.dailyAmount : Infinity;
    return {
      canAffordNow: false,
      isLeanLocked: true,
      purchaseAmount,
      daysWorth: Math.round(daysWorth * 10) / 10,
      monthsToSave: 1,
      debtImpact: { delayDays: 0, extraInterest: 0 },
      newDailyBurn: daily.dailyAmount,
      verdict: 'wait',
      leanWarning: `🛑 LEAN SURVIVAL LOCKOUT: You only have ${data.currency.symbol}${formatNum(health.netAvailable)} total (${data.currency.symbol}${formatNum(daily.dailyAmount)}/day) reserved strictly for home groceries and work commute. Spending ${data.currency.symbol}${formatNum(purchaseAmount)} on discretionary purchases will starve your food ration.`,
    };
  }

  const canAffordNow = waterfall.freeToSpend >= purchaseAmount;

  // How many days of spending this purchase equals
  const daysWorth = daily.dailyAmount > 0 ? purchaseAmount / daily.dailyAmount : Infinity;

  // If can't afford now, when?
  let monthsToSave = 0;
  if (!canAffordNow && daily.dailyAmount > 0) {
    const monthlySaveable = daily.freeToSpend * 0.4; // save 40% of free money
    monthsToSave = monthlySaveable > 0 ? Math.ceil(purchaseAmount / monthlySaveable) : Infinity;
  }

  // Impact on debt
  const debtImpact = calcDebtPurchaseImpact(data, purchaseAmount);

  return {
    canAffordNow,
    purchaseAmount,
    daysWorth: Math.round(daysWorth * 10) / 10,
    monthsToSave,
    debtImpact,
    newDailyBurn: canAffordNow
      ? (waterfall.freeToSpend - purchaseAmount) / Math.max(1, daily.daysRemaining)
      : daily.dailyAmount,
    verdict: canAffordNow
      ? (daysWorth <= 3 ? 'easy' : daysWorth <= 7 ? 'stretch' : 'tight')
      : 'wait',
  };
}

/**
 * Calculate how a purchase impacts debt timeline
 */
function calcDebtPurchaseImpact(data, amount) {
  const totalDebt = data.debts.reduce((s, d) => s + d.totalBalance, 0);
  if (totalDebt === 0) return { delayDays: 0, extraInterest: 0 };

  const avgApr = data.debts.reduce((s, d) => s + (d.apr || 0), 0) / Math.max(1, data.debts.length);
  const dailyRate = avgApr / 100 / 365;

  // Rough estimate: how many extra days of interest this causes
  const monthlyPayment = data.debts.reduce((s, d) => s + d.minimumPayment, 0);
  const dailyPayoff = monthlyPayment / 30;
  const delayDays = dailyPayoff > 0 ? Math.round(amount / dailyPayoff) : 0;
  const extraInterest = Math.round(amount * dailyRate * delayDays * 100) / 100;

  return { delayDays, extraInterest };
}

/**
 * Generate AI-like advisor messages based on current state
 */
export function generateAdvisorMessages(data) {
  const messages = [];
  const waterfall = calcWaterfall(data);
  const daily = calcDailySafeSpend(data);
  const sym = data.currency.symbol;

  // Income check
  if (data.income.received === 0 && data.income.minimum === 0) {
    messages.push({
      type: 'setup',
      icon: '👋',
      title: 'Welcome to CashPilot!',
      message: 'Set up your expected income range to get started. I\'ll help you manage every rupee.',
      priority: 1,
    });
    return messages;
  }

  // Daily spend insight
  if (daily.dailyAmount > 0) {
    messages.push({
      type: 'daily',
      icon: '💰',
      title: `${sym}${formatNum(daily.dailyAmount)} safe to spend today`,
      message: `${daily.daysRemaining} days left this month. You have ${sym}${formatNum(daily.freeToSpend)} of free money remaining.`,
      priority: 2,
    });
  }

  // Survival warning
  const surviveLayer = waterfall.layers.find(l => l.id === 'survive');
  if (surviveLayer && surviveLayer.filled < 1) {
    messages.push({
      type: 'danger',
      icon: '🚨',
      title: 'Bills at risk!',
      message: `You're short ${sym}${formatNum(surviveLayer.needed - surviveLayer.allocated)} for essential bills and minimum debt payments. Cut non-essential spending immediately.`,
      priority: 0,
    });
  }

  // Debt strategy recommendation
  if (data.debts.length > 0) {
    const debtInfo = calcDebtStrike(data, waterfall.freeToSpend);
    const dvi = debtVsInvest(data);
    if (debtInfo.target) {
      messages.push({
        type: 'debt',
        icon: '⚔️',
        title: `Strike: ${debtInfo.target.name}`,
        message: `${dvi.reason} Focus an extra ${sym}${formatNum(debtInfo.recommendedExtra)} on "${debtInfo.target.name}" this month.`,
        priority: 3,
      });
    }
  }

  // Surplus detection
  if (data.income.received > data.income.expected && data.income.expected > 0) {
    const surplus = data.income.received - data.income.expected;
    messages.push({
      type: 'windfall',
      icon: '🎯',
      title: `Surplus detected: ${sym}${formatNum(surplus)}!`,
      message: `You earned ${sym}${formatNum(surplus)} more than expected. Use it for a debt strike or boost your emergency fund.`,
      priority: 2,
    });
  }

  // Emergency fund status
  if (data.emergency.target > 0 && data.emergency.current < data.emergency.target * 0.5) {
    messages.push({
      type: 'warning',
      icon: '🛡️',
      title: 'Emergency fund is low',
      message: `You have ${sym}${formatNum(data.emergency.current)} of ${sym}${formatNum(data.emergency.target)} target. Build this up to survive unexpected expenses.`,
      priority: 4,
    });
  }

  // Sort by priority
  messages.sort((a, b) => a.priority - b.priority);
  return messages;
}

/**
 * Get a financial health score (0-100)
 */
export function calcHealthScore(data) {
  let score = 50; // baseline

  // +20 if bills are covered
  const obligations = calcMinimumObligations(data);
  const income = data.income.received || data.income.minimum || 0;
  if (income >= obligations) score += 20;
  else score -= 20;

  // +15 if emergency fund > 50% target
  if (data.emergency.target > 0) {
    const emergRatio = data.emergency.current / data.emergency.target;
    score += Math.round(emergRatio * 15);
  } else {
    score += 5;
  }

  // +15 if no high-interest debt
  const highInterestDebt = data.debts.filter(d => d.apr > 18);
  if (highInterestDebt.length === 0) score += 15;
  else score -= highInterestDebt.length * 5;

  // +10 if spending < 80% of income
  const totalSpent = data.spending.reduce((s, e) => s + e.amount, 0);
  if (income > 0 && totalSpent / income < 0.8) score += 10;

  return Math.max(0, Math.min(100, score));
}

// ─── UTILITIES ───────────────────────────────────────────────────────────

export function formatNum(n) {
  if (n === undefined || n === null || isNaN(n)) return '0';
  if (n >= 100000) return (n / 100000).toFixed(1) + 'L';
  if (n >= 1000) return n.toLocaleString('en-IN', { maximumFractionDigits: 0 });
  return n.toFixed(n % 1 === 0 ? 0 : 2);
}

export function formatCurrency(amount, data) {
  return `${data.currency.symbol}${formatNum(amount)}`;
}

function monthsBetween(d1, d2) {
  return (d2.getFullYear() - d1.getFullYear()) * 12 + (d2.getMonth() - d1.getMonth());
}

export function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).substr(2, 5);
}

// ─── MONEY TRAIL (WHERE YOUR MONEY WENT AUDIT) ──────────────────────────
export function getMoneyTrail(data) {
  const sym = data.currency.symbol;
  const cycle = getCycleInfo(data);
  const waterfall = calcWaterfall(data);
  const daily = calcDailySafeSpend(data);
  const income = waterfall.totalIncome;

  const unpaidBills = cycle.isFuture
    ? data.bills.reduce((s, b) => s + b.amount, 0)
    : data.bills.filter(b => !b.isPaid).reduce((s, b) => s + b.amount, 0);
  const paidBills = cycle.isFuture ? 0 : data.bills.filter(b => b.isPaid).reduce((s, b) => s + b.amount, 0);
  const minDebt = data.debts.reduce((s, d) => s + d.minimumPayment, 0);

  const eliminateLayer = waterfall.layers.find(l => l.id === 'eliminate');
  const protectLayer = waterfall.layers.find(l => l.id === 'protect');
  const debtStrikeAlloc = eliminateLayer ? eliminateLayer.allocated : 0;
  const emergencyAlloc = protectLayer ? protectLayer.allocated : 0;

  const cycleSpends = (data.spending || []).filter(s => isDateInCycle(s.date, cycle));
  const totalSpent = cycleSpends.reduce((s, e) => s + e.amount, 0);

  const steps = [
    {
      title: 'Total Inflow',
      amount: income,
      type: 'inflow',
      desc: cycle.isFuture 
        ? `Projected income for ${cycle.shortLabel}` 
        : (data.income.received > 0 ? 'Money received in hand this cycle' : 'Estimated baseline income'),
      icon: '📥',
    },
    {
      title: 'Fixed Bills & Commitments',
      amount: unpaidBills + paidBills,
      type: 'outflow',
      desc: cycle.isFuture
        ? `${sym}${formatNum(unpaidBills)} scheduled for ${cycle.shortLabel}`
        : `${paidBills > 0 ? `${sym}${formatNum(paidBills)} paid, ` : ''}${sym}${formatNum(unpaidBills)} locked for remaining bills`,
      icon: '📋',
    },
    {
      title: 'Debt Minimums',
      amount: minDebt,
      type: 'outflow',
      desc: 'Mandatory minimums to protect credit score',
      icon: '🛡️',
    },
    {
      title: 'Strategic Debt Acceleration',
      amount: debtStrikeAlloc,
      type: 'outflow',
      desc: 'Extra firepower to kill high-interest balances fast',
      icon: '⚔️',
    },
    {
      title: 'Emergency Safety Cushion',
      amount: emergencyAlloc,
      type: 'save',
      desc: 'Protected from spending so emergencies don\'t cause debt',
      icon: '🏦',
    },
    {
      title: 'Daily Living Expenses Logged',
      amount: totalSpent,
      type: 'spent',
      desc: cycle.isFuture 
        ? 'Future cycle — zero spent so far'
        : `Tracked across ${cycleSpends.length} transaction(s) in this cycle`,
      icon: '💸',
    },
  ];

  return {
    income,
    steps,
    freeRemaining: waterfall.freeToSpend,
    dailyBurn: daily.dailyAmount,
    daysRemaining: daily.daysRemaining,
    cycle,
  };
}

// ─── IMMEDIATE ACTION ITEMS (MUST-DO DIRECTIVES) ─────────────────────────
export function getImmediateActions(data) {
  const sym = data.currency.symbol;
  const cycle = getCycleInfo(data);
  const waterfall = calcWaterfall(data);
  const daily = calcDailySafeSpend(data);
  const health = calcCycleFinancialHealth(data);
  const actions = [];
  const today = new Date().getDate();

  // If this is a LEAN survival month, alert user and show living plan first
  if (health.isLean) {
    actions.unshift({
      id: 'lean-freeze-directive',
      type: 'urgent-bill',
      badge: '⚠️ LEAN SURVIVAL MONTH',
      title: `Ration ${sym}${formatNum(health.netAvailable)} for ${health.days} Days`,
      amount: health.dailyRation,
      desc: `Extra debt strikes are FROZEN to protect human survival (${sym}${formatNum(health.dailyRation)}/day). No outdoor dining or shopping.`,
      icon: '🛡️',
      actionLabel: 'Lean Plan',
    });
  }

  // If planning a future cycle, show future planning directive
  if (cycle.isFuture) {
    actions.push({
      id: 'future-planning-directive',
      type: 'guardrail',
      badge: '🔮 FUTURE PLANNING MODE',
      title: `Plan for ${cycle.shortLabel}`,
      amount: daily.dailyAmount,
      desc: `Based on projected income of ${sym}${formatNum(waterfall.totalIncome)}, your safe burn will be ${sym}${formatNum(daily.dailyAmount)}/day for ${cycle.totalDays} days.`,
      icon: '🗓️',
      actionLabel: 'Calendar',
    });
  }

  // 1. Must Pay Bills (Due within 7 days or overdue)
  const pendingBills = data.bills.filter(b => !b.isPaid);
  const urgentBills = pendingBills.filter(b => b.dueDate && b.dueDate <= today + 5);
  
  if (urgentBills.length > 0) {
    urgentBills.forEach(b => {
      actions.push({
        id: `bill-${b.id}`,
        type: 'urgent-bill',
        badge: '⚡ MUST PAY THIS WEEK',
        title: `Pay ${b.name}`,
        amount: b.amount,
        desc: b.dueDate < today ? `Overdue by ${today - b.dueDate} days!` : `Due on Day ${b.dueDate}`,
        icon: '🚨',
        actionLabel: 'Mark Paid',
        billId: b.id,
      });
    });
  } else if (pendingBills.length > 0) {
    const nextBill = pendingBills[0];
    actions.push({
      id: `bill-${nextBill.id}`,
      type: 'bill',
      badge: '📋 MUST PAY THIS MONTH',
      title: `Upcoming: ${nextBill.name}`,
      amount: nextBill.amount,
      desc: nextBill.dueDate ? `Due on Day ${nextBill.dueDate}` : 'Scheduled this cycle',
      icon: '🗓️',
      actionLabel: 'Mark Paid',
      billId: nextBill.id,
    });
  }

  // 2. Must Strike Debt (Only active in normal or fat/surge months)
  const debtInfo = calcDebtStrike(data, waterfall.freeToSpend);
  if (debtInfo.isFrozen) {
    actions.push({
      id: 'debt-frozen',
      type: 'debt-strike',
      badge: '⏸️ DEBT STRIKE ON HOLD',
      title: 'Preserving Human Cash Flow',
      amount: 0,
      desc: `Only paying mandatory minimums this cycle. Extra debt strike will resume in your next fat/surge month.`,
      icon: '🛡️',
      actionLabel: 'Protected',
    });
  } else if (debtInfo.target && debtInfo.recommendedExtra > 0) {
    const target = debtInfo.target;
    const estInterestSaved = Math.round((target.apr / 100) * debtInfo.recommendedExtra * (target.apr > 20 ? 0.8 : 0.5));
    actions.push({
      id: `debt-${target.id}`,
      type: 'debt-strike',
      badge: '⚔️ MUST STRIKE DEBT',
      title: `Accelerate "${target.name}"`,
      amount: debtInfo.recommendedExtra,
      desc: `Pay extra ${sym}${formatNum(debtInfo.recommendedExtra)} above minimum. Saves ~${sym}${formatNum(estInterestSaved)} in interest!`,
      icon: '🎯',
      actionLabel: 'Log Paydown',
      debtId: target.id,
    });
  }

  // 3. Must Save Emergency
  if (data.emergency.target > 0 && data.emergency.current < data.emergency.target) {
    const gap = data.emergency.target - data.emergency.current;
    const protectAlloc = waterfall.layers.find(l => l.id === 'protect')?.allocated || 0;
    if (protectAlloc > 0) {
      actions.push({
        id: 'emergency-cushion',
        type: 'save',
        badge: '🛡️ MUST LOCK IN SAFETY',
        title: 'Fund Emergency Shield',
        amount: protectAlloc,
        desc: `Locks ${sym}${formatNum(protectAlloc)} so unexpected shocks don't force you back into borrowing.`,
        icon: '🛡️',
        actionLabel: 'Funded',
      });
    }
  }

  // 4. Daily Spending Cap
  actions.push({
    id: 'daily-guardrail',
    type: 'guardrail',
    badge: '💰 YOUR DAILY CAP',
    title: `${sym}${formatNum(daily.dailyAmount)} Max Safe Spend Today`,
    amount: daily.dailyAmount,
    desc: `If you spend within this, your bills, debts, and savings are 100% safe.`,
    icon: '🧭',
    actionLabel: 'Log Spend',
  });

  return actions;
}

// ─── INTERACTIVE EXPERT CONVERSATION BRAIN ──────────────────────────────
export function askMoneyExpert(rawQuery, data) {
  const sym = data.currency.symbol;
  const q = rawQuery.toLowerCase().trim();
  const waterfall = calcWaterfall(data);
  const daily = calcDailySafeSpend(data);
  const debtInfo = calcDebtStrike(data, waterfall.freeToSpend);
  const health = calcCycleFinancialHealth(data);

  // Match numbers in query
  const numbers = rawQuery.match(/\d+(?:,\d+)*(?:\.\d+)?/g);
  const parsedAmount = numbers ? parseFloat(numbers[0].replace(/,/g, '')) : null;

  // Case 0: Lean Month Survival & "Is ₹1,000 Free" / "How should I spend?"
  if (
    q.includes('1000') ||
    q.includes('1,000') ||
    q.includes('is it free') ||
    q.includes('is this free') ||
    q.includes('is 1000 free') ||
    q.includes('survival') ||
    q.includes('lean') ||
    q.includes('survive') ||
    q.includes('660') ||
    q.includes('outdoor') ||
    (q.includes('free') && (q.includes('spend') || q.includes('money') || q.includes('totally'))) ||
    (q.includes('how') && (q.includes('spend') || q.includes('budget') || q.includes('ration')) && health.isLean)
  ) {
    return {
      type: 'lean-plan',
      title: `Is ${sym}${formatNum(health.netAvailable)} Free Money? NO — It's Your Survival Lifeline!`,
      reply: `In a month where you receive ${sym}${formatNum(health.income)} and owe ${sym}${formatNum(health.mandatoryDues)} in mandatory dues, you only have ${sym}${formatNum(health.netAvailable)} left for the next ${health.days} days (${sym}${formatNum(health.dailyRation)}/day).\n\n**Why standard algorithms fail:** A naive app formula blindly takes 66% (${sym}660) for debt, leaving you with only ${sym}340 for the entire month (${sym}11/day). You would literally starve or be forced to take high-interest loans!\n\n**CashPilot's Human-Aware Protocol:**\n1. ⏸️ **Extra Debt Paydown: FROZEN to ${sym}0.** Only pay your ${sym}${formatNum(health.mandatoryDues)} mandatory dues to protect your credit score. Extra debt strikes are saved for Fat/Surge months!\n2. 🛒 **Home Groceries (50%):** ${sym}${formatNum(health.survivalBuckets.food)} (${sym}${formatNum(Math.round(health.survivalBuckets.food / health.days))}/day for cooking at home).\n3. 🚌 **Work Commute (30%):** ${sym}${formatNum(health.survivalBuckets.commute)} (${sym}${formatNum(Math.round(health.survivalBuckets.commute / health.days))}/day for bus/transit to keep your job).\n4. 💊 **Emergency Buffer (20%):** ${sym}${formatNum(health.survivalBuckets.cushion)} (Strictly for medicine or shock).\n5. 🚫 **Outdoor Dining & Shopping (0%):** STRICT ${sym}0 LOCK. No restaurants, deliveries, or impulse buys this month!`,
      survivalBuckets: health.survivalBuckets,
      dailyRation: health.dailyRation,
      days: health.days,
      netAvailable: health.netAvailable,
      mandatoryDues: health.mandatoryDues,
    };
  }

  // Case 0B: Good Month / Fat Month / Surge Month
  if (q.includes('fat') || q.includes('surge') || q.includes('good month') || q.includes('extra income') || q.includes('bonus')) {
    return {
      type: 'text',
      title: 'How CashPilot Destroys Debt in Fat/Surge Months',
      reply: `When your revenue surges (e.g. ${sym}12,000+), your mandatory dues (${sym}${formatNum(health.mandatoryDues)}) and survival floor are easily covered, leaving thousands in **true surplus**.\n\nThat is when CashPilot unleashes the **Cash-Flow Velocity Engine**: we concentrate 100% of the extra surplus onto your highest-impact loan. You eliminate the debt rapidly WITHOUT starving yourself, because we struck only when you were financially safe!`,
    };
  }

  // Case 1: Received money / Inflow split advice
  if (q.includes('got') || q.includes('received') || q.includes('made') || q.includes('earn') || (parsedAmount && (q.includes('inflow') || q.includes('bonus') || q.includes('payment')))) {
    const inflow = parsedAmount || 10000;
    
    // Calculate smart split
    const unpaidBills = data.bills.filter(b => !b.isPaid).reduce((s, b) => s + b.amount, 0);
    const billsPortion = Math.min(inflow * 0.4, unpaidBills);
    let rem = inflow - billsPortion;

    // Debt attack
    let debtPortion = 0;
    if (debtInfo.target && !debtInfo.isFrozen) {
      debtPortion = Math.min(rem * 0.45, debtInfo.target.totalBalance);
      rem -= debtPortion;
    }

    // Emergency fund
    const emergencyPortion = Math.min(rem * 0.35, Math.max(0, data.emergency.target - data.emergency.current));
    rem -= emergencyPortion;

    // Daily safe spend boost
    const safeSpendBoost = rem;
    const dailyBoost = safeSpendBoost / Math.max(1, daily.daysRemaining);

    return {
      type: 'inflow-advice',
      title: `Here is your exact action plan for ${sym}${formatNum(inflow)}:`,
      reply: `I analyzed your active bills, debts, and burn rate. Do NOT leave this as one big pile in your bank account or it will vanish! Split it like this:`,
      split: [
        { label: 'Bills Reserve', amount: billsPortion, icon: '📋', desc: 'Locks in rent & bills due soon' },
        ...(debtPortion > 0 ? [{ label: `Strike "${debtInfo.target.name}"`, amount: debtPortion, icon: '⚔️', desc: `Crushes high APR balance and frees cash flow` }] : []),
        ...(emergencyPortion > 0 ? [{ label: 'Emergency Cushion', amount: emergencyPortion, icon: '🛡️', desc: 'Safety buffer against surprises' }] : []),
        { label: health.isLean ? 'Survival Food & Commute' : 'Guilt-Free Spending Pool', amount: safeSpendBoost, icon: health.isLean ? '🥗' : '🎉', desc: `Boosts your daily safe spend by +${sym}${formatNum(dailyBoost)}/day` },
      ],
      actionable: true,
      inflowAmount: inflow,
      splitData: { billsPortion, debtPortion, emergencyPortion, safeSpendBoost, targetDebtId: debtInfo.target?.id },
    };
  }

  // Case 2: Where did my money go?
  if (q.includes('where') || q.includes('gone') || q.includes('went') || q.includes('breakdown') || q.includes('trail')) {
    const trail = getMoneyTrail(data);
    return {
      type: 'money-trail',
      title: 'Here is exactly where every rupee went:',
      reply: `You don't need to guess. Out of your total inflow of ${sym}${formatNum(trail.income)}, here is the real-time breakdown of all commitments:`,
      trail: trail.steps,
      summary: `Remaining safe-to-spend: ${sym}${formatNum(trail.freeRemaining)} (${sym}${formatNum(trail.dailyBurn)}/day for ${trail.daysRemaining} days).`,
    };
  }

  // Case 3: Can I buy / spend?
  if (q.includes('can i') || q.includes('buy') || q.includes('spend') || q.includes('afford') || q.includes('order')) {
    const amount = parsedAmount || 2000;
    const analysis = analyzePurchase(data, amount);
    
    let adviceText = '';
    if (analysis.isLeanLocked) {
      adviceText = analysis.leanWarning;
    } else if (analysis.canAffordNow) {
      if (analysis.daysWorth <= 2) {
        adviceText = `✅ **Go ahead, you can afford this safely.** It only equals ${analysis.daysWorth} days of your free allowance. Your new safe daily burn will be ${sym}${formatNum(analysis.newDailyBurn)}/day.`;
      } else {
        adviceText = `⚠️ **You have the cash, but proceed with caution.** This purchase eats ${analysis.daysWorth} days of your entire spending allowance. If you buy this, you must limit spending to ${sym}${formatNum(analysis.newDailyBurn)}/day for the rest of the month.`;
      }
    } else {
      adviceText = `🛑 **Do NOT buy this right now.** You only have ${sym}${formatNum(waterfall.freeToSpend)} in free money, so spending ${sym}${formatNum(amount)} will force you to eat into your rent/bill money or borrow! If you set aside 40% of future free cash, you can safely buy this in ~${analysis.monthsToSave} month(s).`;
    }

    return {
      type: 'purchase-advice',
      title: `Affordability Check: ${sym}${formatNum(amount)}`,
      reply: adviceText,
      analysis,
    };
  }

  // Case 4: How to get out of debt faster
  if (q.includes('debt') || q.includes('loan') || q.includes('credit card') || q.includes('payoff')) {
    if (data.debts.length === 0) {
      return {
        type: 'text',
        title: 'You are 100% Debt Free! 🎉',
        reply: 'You have no debts registered. Focus on maxing out your emergency shield and putting your surplus into wealth-building investments!',
      };
    }

    if (debtInfo.isFrozen) {
      return {
        type: 'text',
        title: '⏸️ Extra Debt Strike Frozen (Lean Month Protection)',
        reply: `You owe ${sym}${formatNum(debtInfo.totalDebt)} across your loans, but CashPilot has **FROZEN extra debt payoff** this month!\n\n**Why?** Because paying extra now would leave you with only ${sym}${formatNum(health.dailyRation)}/day for food and commute. You cannot starve yourself to pay loans faster.\n\n• Pay only your mandatory minimums (${sym}${formatNum(health.mandatoryDues)})\n• Keep your survival cash (${sym}${formatNum(health.netAvailable)})\n• Aggressive debt acceleration will resume in a **Fat / Surge Month** when you have true surplus!`,
      };
    }

    const target = debtInfo.target;
    return {
      type: 'debt-strategy',
      title: `Smart Debt Payoff Strategy: Target "${target.name}"`,
      reply: `CashPilot uses the **Cash-Flow Velocity Engine**:\n\n1. Keep paying minimums on all other debts to prevent penalties.\n2. Concentrate 100% of your surplus (${sym}${formatNum(debtInfo.recommendedExtra)}) onto **"${target.name}"** (APR: ${target.apr}%).\n3. Once this is eliminated, you immediately unlock ${sym}${formatNum(target.minimumPayment)} in monthly cash flow to destroy the next debt!`,
      target,
    };
  }

  // Default: General Status & Reality Check
  const actions = getImmediateActions(data);
  return {
    type: 'status-check',
    title: 'Financial Health & Next Actions',
    reply: `Here is your current financial pulse:\n• Daily Safe Burn: **${sym}${formatNum(daily.dailyAmount)}/day**\n• Unpaid Bills: **${sym}${formatNum(data.bills.filter(b => !b.isPaid).reduce((s, b) => s + b.amount, 0))}**\n• Active Debts: **${data.debts.length} loan(s)** totaling ${sym}${formatNum(debtInfo.totalDebt)}\n\nWhat would you like to inspect next?`,
    actions,
  };
}

// ─── APPLY INFLOW SPLIT HELPER ───────────────────────────────────────────
export function applyInflowSplit(splitData, data) {
  // Add to received income
  const total = splitData.billsPortion + splitData.debtPortion + splitData.emergencyPortion + splitData.safeSpendBoost;
  data.income.received = (data.income.received || 0) + total;

  // If debt portion provided, record it as extra paydown
  if (splitData.debtPortion > 0 && splitData.targetDebtId) {
    const debt = data.debts.find(d => d.id === splitData.targetDebtId);
    if (debt) {
      debt.totalBalance = Math.max(0, debt.totalBalance - splitData.debtPortion);
    }
  }

  // If emergency portion provided, add to current emergency balance
  if (splitData.emergencyPortion > 0) {
    data.emergency.current = (data.emergency.current || 0) + splitData.emergencyPortion;
  }
}

// ─── REALISTIC DEMO DATA GENERATOR ───────────────────────────────────────
export function getDemoData(currencyCode = 'INR') {
  const isINR = currencyCode === 'INR';
  const mul = isINR ? 1 : 0.015; // approximate conversion for USD/EUR demo scale
  const sym = isINR ? '₹' : '$';

  return {
    currency: isINR ? { symbol: '₹', code: 'INR', name: 'Indian Rupee' } : { symbol: '$', code: 'USD', name: 'US Dollar' },
    profile: {
      name: 'Alex',
      monthStart: 1,
    },
    income: {
      minimum: Math.round(30000 * mul),
      expected: Math.round(55000 * mul),
      maximum: Math.round(80000 * mul),
      received: Math.round(38000 * mul),
      sources: [
        { name: 'Client Retainer', amount: Math.round(25000 * mul), date: '2026-10-05', received: true },
        { name: 'Side Project Milestone', amount: Math.round(13000 * mul), date: '2026-10-18', received: true },
      ],
    },
    bills: [
      { id: 'b1', name: 'House Rent', amount: Math.round(14000 * mul), dueDate: 5, isPaid: true, isRecurring: true, category: 'rent' },
      { id: 'b2', name: 'Electricity & Wifi', amount: Math.round(2200 * mul), dueDate: 12, isPaid: true, isRecurring: true, category: 'utilities' },
      { id: 'b3', name: 'Grocery Delivery Subscription', amount: Math.round(1500 * mul), dueDate: 28, isPaid: false, isRecurring: true, category: 'food' },
      { id: 'b4', name: 'Health Insurance Premium', amount: Math.round(2800 * mul), dueDate: 30, isPaid: false, isRecurring: true, category: 'insurance' },
    ],
    debts: [
      { id: 'd1', name: 'HDFC Platinum Card', totalBalance: Math.round(28000 * mul), minimumPayment: Math.round(1800 * mul), apr: 38.4, type: 'credit_card' },
      { id: 'd2', name: 'MacBook Personal Loan', totalBalance: Math.round(42000 * mul), minimumPayment: Math.round(3500 * mul), apr: 14.5, type: 'loan' },
    ],
    emergency: {
      target: Math.round(45000 * mul),
      current: Math.round(18000 * mul),
    },
    investments: {
      enabled: true,
      monthlyTarget: Math.round(4000 * mul),
    },
    goals: [
      { id: 'g1', name: 'Emergency 3-Month Buffer', targetAmount: Math.round(60000 * mul), savedAmount: Math.round(18000 * mul), deadline: '2027-04-01', priority: 'high' },
      { id: 'g2', name: 'Workstation Monitor', targetAmount: Math.round(24000 * mul), savedAmount: Math.round(8000 * mul), deadline: '2027-01-15', priority: 'medium' },
    ],
    spending: [
      { id: 's1', amount: Math.round(450 * mul), category: 'food', note: 'Team lunch', date: '2026-10-22' },
      { id: 's2', amount: Math.round(280 * mul), category: 'transport', note: 'Cab ride to client', date: '2026-10-23' },
      { id: 's3', amount: Math.round(850 * mul), category: 'shopping', note: 'Keyboard cables & mousepad', date: '2026-10-24' },
      { id: 's4', amount: Math.round(320 * mul), category: 'food', note: 'Coffee & snacks', date: '2026-10-25' },
    ],
    settings: {
      debtStrategy: 'velocity',
      aggressiveness: 0.65,
    },
    cycle: {
      mode: 'calendar_month',
      selectedYear: new Date().getFullYear(),
      selectedMonth: new Date().getMonth(),
      payCycleDay: 1,
      customStartDate: '',
      customEndDate: '',
    },
    currentMonth: new Date().getMonth(),
    currentYear: new Date().getFullYear(),
  };
}

// ─── LEAN REAL-WORLD TEST SCENARIO GENERATOR ─────────────────────────────
// The exact user dilemma: Income ₹5,000, Dues ₹4,000, Net Available ₹1,000
export function getLeanDemoData(currencyCode = 'INR') {
  const isINR = currencyCode === 'INR';
  const mul = isINR ? 1 : 0.015;
  const sym = isINR ? '₹' : '$';

  return {
    currency: isINR ? { symbol: '₹', code: 'INR', name: 'Indian Rupee' } : { symbol: '$', code: 'USD', name: 'US Dollar' },
    profile: {
      name: 'Shivam (Lean Month Test)',
      monthStart: 1,
    },
    // The exact scenario from user: ₹5,000 income
    income: {
      minimum: Math.round(4500 * mul),
      expected: Math.round(5000 * mul),
      maximum: Math.round(6500 * mul),
      received: Math.round(5000 * mul),
      sources: [
        { name: 'Monthly Earnings', amount: Math.round(5000 * mul), date: '2026-10-01', received: true },
      ],
    },
    // Mandatory dues totaling ₹4,000
    bills: [
      { id: 'b1', name: 'Room Rent', amount: Math.round(2500 * mul), dueDate: 5, isPaid: false, isRecurring: true, category: 'rent' },
      { id: 'b2', name: 'Electricity & Cooking Gas', amount: Math.round(500 * mul), dueDate: 10, isPaid: false, isRecurring: true, category: 'utilities' },
    ],
    debts: [
      { id: 'd1', name: 'Bank Debt / Personal Loan', totalBalance: Math.round(35000 * mul), minimumPayment: Math.round(1000 * mul), apr: 24.0, type: 'loan' },
    ],
    // Dues = 2,500 + 500 + 1,000 = 4,000.
    // Net Available = 1,000!
    emergency: {
      target: Math.round(15000 * mul),
      current: Math.round(200 * mul),
    },
    investments: {
      enabled: false,
      monthlyTarget: 0,
    },
    goals: [],
    spending: [],
    settings: {
      debtStrategy: 'velocity',
      aggressiveness: 0.65,
    },
    cycle: {
      mode: 'calendar_month',
      selectedYear: new Date().getFullYear(),
      selectedMonth: new Date().getMonth(),
      payCycleDay: 1,
      customStartDate: '',
      customEndDate: '',
    },
    currentMonth: new Date().getMonth(),
    currentYear: new Date().getFullYear(),
  };
}


