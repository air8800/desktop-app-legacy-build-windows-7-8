/**
 * CashPilot — Main Application
 * Smart Money Management Engine with Living AI Advisor & Custom Date/Month Planning
 */
import './style.css';
import {
  loadData, saveData, resetData, CURRENCIES,
  calcWaterfall, calcDailySafeSpend, calcDebtStrike, debtVsInvest,
  analyzePurchase, generateAdvisorMessages, calcHealthScore,
  formatNum, formatCurrency, generateId,
  getMoneyTrail, getImmediateActions, askMoneyExpert, applyInflowSplit, getDemoData, getLeanDemoData,
  calcCycleFinancialHealth,
  getCycleInfo, setCycleMonth, setNextCycle, setPrevCycle, setPayCycle, setCustomDateRange, isDateInCycle,
} from './engine.js';

// ─── STATE ───────────────────────────────────────────────────────────────
let data = loadData();
let currentView = 'dashboard'; // dashboard | expert | bills | debts | spend | settings
let modalOpen = null;          // null | 'calendar' | 'addBill' | 'addDebt' | 'addSpend' | 'addGoal' | 'purchase' | 'currency' | 'editIncome'

// Calendar Modal Sub-Tab State
let activeCalendarTab = 'month'; // 'month' | 'pay' | 'custom'
let calendarBrowseYear = data.cycle?.selectedYear || new Date().getFullYear();

// Living Advisor Chat History
let chatHistory = [
  {
    sender: 'bot',
    title: 'CashPilot Money Manager',
    text: "I am your personal money manager. I watch your variable income, adapt to your pay cycle or custom date ranges, and ensure your rent and essential bills are protected so you never wonder where your money went.\n\nTap a quick question below or ask me anything!",
  }
];

// ─── PERSISTENCE ─────────────────────────────────────────────────────────
function persist() {
  saveData(data);
}

// ─── RENDER ENGINE ───────────────────────────────────────────────────────
function render() {
  const app = document.getElementById('app');
  
  // Check if first-time user needs onboarding
  if (data.income.minimum === 0 && data.income.expected === 0 && data.bills.length === 0) {
    app.innerHTML = renderOnboarding();
    bindOnboarding();
    return;
  }
  
  let html = renderHeader();
  
  switch (currentView) {
    case 'dashboard': html += renderDashboard(); break;
    case 'expert':    html += renderExpert(); break;
    case 'bills':     html += renderBills(); break;
    case 'debts':     html += renderDebts(); break;
    case 'spend':     html += renderSpending(); break;
    case 'settings':  html += renderSettings(); break;
  }
  
  html += renderBottomNav();
  
  app.innerHTML = html;
  bindEvents();
  
  // Render modal if open
  if (modalOpen) {
    renderModal();
  }
}

// ─── HEADER ──────────────────────────────────────────────────────────────
function renderHeader() {
  return `
    <header class="app-header">
      <div class="app-logo">
        <div class="app-logo-icon">✈</div>
        <span class="app-logo-text text-gradient">CashPilot</span>
      </div>
      <div class="header-actions">
        <button class="btn-icon" id="btn-header-advisor" title="Ask AI Advisor" style="color:var(--accent-violet)">🤖</button>
        <button class="btn-icon" id="btn-header-settings" title="Settings">⚙️</button>
      </div>
    </header>
  `;
}

// ─── DASHBOARD VIEW ──────────────────────────────────────────────────────
function renderDashboard() {
  const cycle = getCycleInfo(data);
  const daily = calcDailySafeSpend(data);
  const waterfall = calcWaterfall(data);
  const health = calcCycleFinancialHealth(data);
  const healthScore = calcHealthScore(data);
  const immediateActions = getImmediateActions(data);
  const moneyTrail = getMoneyTrail(data);
  const sym = data.currency.symbol;
  
  // Health score color
  let healthColor = 'var(--accent-red)';
  if (healthScore >= 70) healthColor = 'var(--accent-emerald)';
  else if (healthScore >= 40) healthColor = 'var(--accent-amber)';
  
  const circumference = 2 * Math.PI * 30;
  const offset = circumference - (healthScore / 100) * circumference;
  
  return `
    <!-- Planning Cycle & Date Range Bar -->
    <div class="cycle-bar">
      <button class="cycle-nav-btn" id="btn-prev-cycle" title="Previous Month/Cycle">‹</button>
      <button class="cycle-selector-btn" id="btn-open-calendar">
        <span>📅 ${cycle.pureLabel}</span>
        <span class="cycle-mode-badge ${cycle.isFuture ? 'future' : cycle.mode === 'custom_range' ? 'custom' : cycle.mode === 'pay_cycle' ? 'future' : 'current'}">
          ${cycle.isFuture ? '🔮 Plan Ahead' : cycle.isPast ? 'Past' : cycle.mode === 'custom_range' ? 'Custom Range' : cycle.mode === 'pay_cycle' ? 'Pay Cycle' : 'This Month'}
        </span>
      </button>
      <button class="cycle-nav-btn" id="btn-next-cycle" title="Next Month/Cycle (Plan Ahead)">›</button>
    </div>

    <!-- Hero Card: Safe to Spend Today / Projected Daily Allowance -->
    <section class="hero-card" id="hero-card">
      <div class="flex items-center justify-between">
        <div>
          <div class="hero-label">
            ${health.isLean ? '⚠️ DAILY SURVIVAL RATION' : cycle.isFuture ? 'Projected Safe Daily Burn' : cycle.isPast ? 'Cycle Completed' : 'Safe to spend today'}
          </div>
          <div class="hero-amount text-gradient">
            <span class="currency-symbol">${sym}</span>${formatNum(daily.dailyAmount)}
          </div>
          <div class="hero-subtitle">
            ${health.isLean 
              ? `${daily.daysRemaining} days remaining • Basic groceries & commute only`
              : cycle.isFuture 
                ? `${cycle.totalDays} days projected • Based on expected: ${sym}${formatNum(waterfall.totalIncome)}` 
                : `${daily.daysRemaining} days remaining in cycle`}
          </div>
        </div>
        <div>
          <div class="health-ring">
            <svg viewBox="0 0 68 68">
              <circle class="health-ring-bg" cx="34" cy="34" r="30"></circle>
              <circle class="health-ring-value" cx="34" cy="34" r="30"
                stroke="${healthColor}"
                stroke-dasharray="${circumference}"
                stroke-dashoffset="${offset}"></circle>
            </svg>
            <div class="health-ring-text" style="color:${healthColor}">${healthScore}</div>
          </div>
          <div class="health-label">Health Score</div>
        </div>
      </div>
      <div class="hero-meta">
        <div class="hero-meta-item">
          <span class="hero-meta-label">${cycle.isFuture ? 'Planned Inflow' : 'Total Inflow'}</span>
          <span class="hero-meta-value" style="color:var(--accent-emerald)">${sym}${formatNum(waterfall.totalIncome)}</span>
        </div>
        <div class="hero-meta-item">
          <span class="hero-meta-label">Spent</span>
          <span class="hero-meta-value" style="color:var(--accent-rose)">${sym}${formatNum(waterfall.totalSpent)}</span>
        </div>
        <div class="hero-meta-item">
          <span class="hero-meta-label">${health.isLean ? 'Survival Cash' : 'Free Cash'}</span>
          <span class="hero-meta-value" style="color:${health.isLean ? 'var(--accent-amber)' : 'var(--accent-cyan)'}">${sym}${formatNum(waterfall.freeToSpend)}</span>
        </div>
      </div>
    </section>

    <!-- LEAN SURVIVAL PROTOCOL CARD (Human-Aware Protection) -->
    ${health.isLean ? `
      <div class="lean-survival-card mb-md">
        <div class="lean-card-header">
          <span class="badge-lean">⚠️ LEAN SURVIVAL MONTH DETECTED</span>
          <span class="lean-freeze-pill">⏸️ Extra Debt Strike Frozen (${sym}0)</span>
        </div>
        
        <div class="lean-callout">
          <div class="lean-callout-q">
            "You have ${sym}${formatNum(health.netAvailable)} left after paying ${sym}${formatNum(health.mandatoryDues)} mandatory dues. Is this ${sym}${formatNum(health.netAvailable)} free to spend?"
          </div>
          <div class="lean-callout-a">
            <span class="text-rose" style="font-weight:700">NO.</span> A naive algorithm would blindly take 66% (${sym}660) for debt, leaving you with ${sym}340 for the entire month (${sym}11/day) where you would starve! 
            CashPilot has <strong>frozen extra debt strikes</strong>. Your remaining ${sym}${formatNum(health.netAvailable)} is protected as your <strong>human survival ration</strong>:
          </div>
        </div>

        <div class="survival-bucket-grid">
          <div class="survival-bucket-item">
            <div class="bucket-header">
              <span class="bucket-icon">🛒</span>
              <span class="bucket-pct">50%</span>
            </div>
            <div class="bucket-title">Home Groceries</div>
            <div class="bucket-amount">${sym}${formatNum(health.survivalBuckets.food)}</div>
            <div class="bucket-rate">${sym}${formatNum(Math.round(health.survivalBuckets.food / health.days))}/day • Cook at home</div>
          </div>

          <div class="survival-bucket-item">
            <div class="bucket-header">
              <span class="bucket-icon">🚌</span>
              <span class="bucket-pct">30%</span>
            </div>
            <div class="bucket-title">Work Commute</div>
            <div class="bucket-amount">${sym}${formatNum(health.survivalBuckets.commute)}</div>
            <div class="bucket-rate">${sym}${formatNum(Math.round(health.survivalBuckets.commute / health.days))}/day • Bus / metro</div>
          </div>

          <div class="survival-bucket-item">
            <div class="bucket-header">
              <span class="bucket-icon">💊</span>
              <span class="bucket-pct">20%</span>
            </div>
            <div class="bucket-title">Emergency Buffer</div>
            <div class="bucket-amount">${sym}${formatNum(health.survivalBuckets.cushion)}</div>
            <div class="bucket-rate">Medicine & contingency</div>
          </div>

          <div class="survival-bucket-item bucket-locked">
            <div class="bucket-header">
              <span class="bucket-icon">🍔</span>
              <span class="bucket-lock-badge">0% STRICT</span>
            </div>
            <div class="bucket-title">Outdoor & Shopping</div>
            <div class="bucket-amount text-rose">${sym}0</div>
            <div class="bucket-rate">Strict lock • No dining out</div>
          </div>
        </div>

        <div class="lean-card-actions">
          <button class="btn btn-sm btn-ghost" id="btn-lean-ask-advisor">🤖 Ask Advisor: How to survive?</button>
          <button class="btn btn-sm btn-secondary" id="btn-lean-simulate-surge">🔥 What if income surges to ${sym}12,000?</button>
        </div>
      </div>
    ` : health.isSurge ? `
      <div class="surge-banner mb-md">
        <div class="flex items-center gap-xs">
          <span class="badge" style="background:var(--accent-emerald);color:#000;font-weight:700">🔥 FAT / SURGE MONTH ACTIVE</span>
          <span class="text-xs" style="color:var(--accent-emerald)">Survival floor covered! Cash-Flow Velocity Engine is attacking high APR debt with 100% of surplus.</span>
        </div>
      </div>
    ` : ''}

    <!-- MUST DO RIGHT NOW: Immediate Directives -->
    <div class="section-header">
      <span class="section-title">⚡ Must Do Right Now</span>
      <span class="chip chip-accent">Directives</span>
    </div>
    <div class="mb-md">
      ${immediateActions.map(action => `
        <div class="action-card ${action.type}">
          <div class="flex items-center justify-between">
            <span class="action-badge ${action.type}">${action.badge}</span>
            <span class="action-amount text-gradient">${sym}${formatNum(action.amount)}</span>
          </div>
          <div class="action-main">
            <div>
              <div class="action-title">${action.icon} ${action.title}</div>
              <div class="action-desc">${action.desc}</div>
            </div>
            ${action.actionLabel === 'Mark Paid' ? `
              <button class="btn btn-sm btn-primary" data-pay-bill="${action.billId}">Mark Paid</button>
            ` : action.actionLabel === 'Log Paydown' ? `
              <button class="btn btn-sm btn-secondary" data-quick-strike="${action.debtId}" data-strike-amt="${action.amount}">Log Strike</button>
            ` : action.actionLabel === 'Calendar' ? `
              <button class="btn btn-sm btn-secondary" id="btn-action-calendar">Change Date</button>
            ` : action.actionLabel === 'Funded' ? `
              <button class="btn btn-sm btn-secondary" id="btn-quick-fund-emergency">Lock Buffer</button>
            ` : `
              <button class="btn btn-sm btn-ghost" id="btn-dash-log-spend">+ Log</button>
            `}
          </div>
        </div>
      `).join('')}
    </div>

    <!-- WHERE DID MY MONEY GO? AUDIT TRAIL -->
    <div class="section-header">
      <span class="section-title">🔍 Where Did My Money Go?</span>
      <span class="chip">${cycle.pureLabel}</span>
    </div>
    <div class="trail-card mb-lg">
      <div class="text-xs text-muted mb-md">Real-time accounting of your ${sym}${formatNum(moneyTrail.income)} inflow:</div>
      ${moneyTrail.steps.map(s => `
        <div class="trail-step">
          <div class="trail-icon-box">${s.icon}</div>
          <div class="trail-info">
            <div class="trail-title-row">
              <span class="trail-step-title">${s.title}</span>
              <span class="trail-step-amount ${s.type}">${s.type === 'inflow' ? '+' : '-'}${sym}${formatNum(s.amount)}</span>
            </div>
            <div class="trail-step-desc">${s.desc}</div>
          </div>
        </div>
      `).join('')}
      <div class="flex items-center justify-between mt-sm" style="padding-top:12px;border-top:1px solid var(--border-card)">
        <span style="font-size:0.85rem;font-weight:700">Remaining Safe Cash</span>
        <span class="text-mono" style="font-size:1.1rem;color:var(--accent-cyan);font-weight:700">${sym}${formatNum(moneyTrail.freeRemaining)}</span>
      </div>
    </div>

    <!-- Income Slider (Adaptive Revenue Flow) -->
    <div class="section-header">
      <span class="section-title">💰 Dynamic Income Flow</span>
      <button class="btn btn-sm btn-secondary" id="btn-edit-income">Adjust Range</button>
    </div>
    <div class="card income-slider-section">
      <div class="income-range-display">
        <div>
          <div class="income-range-label">Worst Case (Min)</div>
          <div class="income-range-value">${sym}${formatNum(data.income.minimum)}</div>
        </div>
        <div style="text-align:center">
          <div class="income-range-label">${cycle.isFuture ? 'Planned Expected' : 'Received In Hand'}</div>
          <div class="income-range-value" style="color:var(--accent-emerald);font-size:1.1rem">
            ${sym}${formatNum(cycle.isFuture ? (data.income.expected || data.income.minimum) : data.income.received)}
          </div>
        </div>
        <div style="text-align:right">
          <div class="income-range-label">Best Case (Max)</div>
          <div class="income-range-value">${sym}${formatNum(data.income.maximum)}</div>
        </div>
      </div>
      <div class="income-slider-track">
        <div class="income-slider-bg"></div>
        ${data.income.maximum > 0 ? `
          <div class="income-slider-range" style="left:${(data.income.minimum / data.income.maximum) * 100}%;width:${((data.income.maximum - data.income.minimum) / data.income.maximum) * 100}%"></div>
          <div class="income-slider-received" style="width:${Math.min(100, ((cycle.isFuture ? (data.income.expected || data.income.minimum) : data.income.received) / data.income.maximum) * 100)}%"></div>
        ` : ''}
        <input type="range" id="income-slider" min="0" max="${data.income.maximum || 100000}" value="${cycle.isFuture ? (data.income.expected || data.income.minimum) : data.income.received}" step="100" />
      </div>
      <div class="text-xs text-muted" style="text-align:center;margin-top:4px">
        ${cycle.isFuture ? 'Simulate different revenue scenarios for this upcoming month.' : 'Drag slider to simulate what happens if more money arrives.'}
      </div>
    </div>
    
    <!-- Waterfall Priority Layers -->
    <div class="section-header">
      <span class="section-title">🌊 Money Waterfall (Priority Cascade)</span>
    </div>
    <div class="waterfall">
      ${waterfall.layers.map(l => `
        <div class="waterfall-layer">
          <div class="waterfall-top">
            <div class="waterfall-name">
              <span class="waterfall-emoji">${l.emoji}</span>
              ${l.name}
            </div>
            <div class="waterfall-amount">${sym}${formatNum(l.allocated)}</div>
          </div>
          <div class="waterfall-desc">${l.description}</div>
          <div class="waterfall-bar-track">
            <div class="waterfall-bar-fill layer-${l.id}" style="width:${l.filled * 100}%"></div>
          </div>
        </div>
      `).join('')}
    </div>
    
    <!-- Action Triggers -->
    <div class="flex gap-sm mt-md mb-lg">
      <button class="btn btn-primary btn-full" id="btn-dash-ask-advisor" style="padding:14px">
        🤖 Ask Money Advisor
      </button>
      <button class="btn btn-secondary btn-full" id="btn-purchase-sim" style="padding:14px">
        🛒 Can I Buy This?
      </button>
    </div>
  `;
}

// ─── EXPERT ADVISOR VIEW (LIVING MONEY MANAGER) ──────────────────────────
function renderExpert() {
  const sym = data.currency.symbol;
  const cycle = getCycleInfo(data);
  
  return `
    <div class="section-header" style="margin-top:var(--space-md)">
      <span class="section-title">🤖 Money Manager Consultation</span>
      <span class="chip chip-accent">${cycle.shortLabel}</span>
    </div>

    <!-- Quick Prompt Pills -->
    <div class="chat-pills-bar">
      <button class="chat-pill highlight" data-ask="Is my ${sym}1,000 free to spend?">⚠️ Is ${sym}1,000 free?</button>
      <button class="chat-pill" data-ask="How should I budget my ${sym}1,000 survival cash?">🥗 Survival Budget</button>
      <button class="chat-pill" data-ask="Can I spend ${sym}300 on outdoor dinner tonight?">🍔 Outdoor Dining?</button>
      <button class="chat-pill" data-ask="Why not eliminate ${sym}660 debt now in a lean month?">🛡️ Why not kill debt now?</button>
      <button class="chat-pill" data-ask="When do we strike debt in a fat month?">🔥 Fat Month Strategy</button>
      <button class="chat-pill" data-ask="Where did my money go?">🔍 Where did money go?</button>
      <button class="chat-pill" data-ask="I just received ${sym}10,000, how should I split it?">📥 Split ${sym}10,000</button>
    </div>

    <!-- Chat Messages Stream -->
    <div class="chat-container" id="chat-container">
      ${chatHistory.map(msg => renderChatMessage(msg)).join('')}
    </div>

    <!-- Chat Input Form -->
    <div class="chat-input-wrapper">
      <form class="chat-input-form" id="chat-form">
        <input type="text" id="chat-input" placeholder="Ask about next month, debts, or inflow..." autocomplete="off" />
        <button type="submit" class="chat-send-btn">➤</button>
      </form>
    </div>
  `;
}

function renderChatMessage(msg) {
  const sym = data.currency.symbol;

  if (msg.sender === 'user') {
    return `
      <div class="chat-bubble chat-bubble-user">
        ${msg.text}
      </div>
    `;
  }

  // Bot message
  let extraHtml = '';

  // Survival Buckets Card
  if (msg.survivalBuckets) {
    extraHtml = `
      <div class="chat-lean-card mt-sm">
        <div class="text-xs text-muted mb-xs" style="font-weight:700">SMART SURVIVAL BUDGET (${msg.days} DAYS):</div>
        <div class="survival-bucket-grid" style="margin-top:6px">
          <div class="survival-bucket-item">
            <div class="bucket-header">
              <span>🛒 Food (50%)</span>
            </div>
            <div class="bucket-amount">${sym}${formatNum(msg.survivalBuckets.food)}</div>
            <div class="bucket-rate">${sym}${formatNum(Math.round(msg.survivalBuckets.food / msg.days))}/day</div>
          </div>
          <div class="survival-bucket-item">
            <div class="bucket-header">
              <span>🚌 Commute (30%)</span>
            </div>
            <div class="bucket-amount">${sym}${formatNum(msg.survivalBuckets.commute)}</div>
            <div class="bucket-rate">${sym}${formatNum(Math.round(msg.survivalBuckets.commute / msg.days))}/day</div>
          </div>
          <div class="survival-bucket-item">
            <div class="bucket-header">
              <span>💊 Buffer (20%)</span>
            </div>
            <div class="bucket-amount">${sym}${formatNum(msg.survivalBuckets.cushion)}</div>
            <div class="bucket-rate">Emergency only</div>
          </div>
          <div class="survival-bucket-item bucket-locked">
            <div class="bucket-header">
              <span>🍔 Outdoor (0%)</span>
            </div>
            <div class="bucket-amount text-rose">${sym}0</div>
            <div class="bucket-rate">Strict lock</div>
          </div>
        </div>
      </div>
    `;
  }

  // Inflow Split Card with 1-Tap Action
  if (msg.split) {
    extraHtml = `
      <div class="split-recommendation-card">
        <div class="text-xs text-muted mb-sm" style="font-weight:700">OPTIMAL WATERFALL SPLIT:</div>
        ${msg.split.map(item => `
          <div class="split-item">
            <span style="font-size:0.82rem">${item.icon} ${item.label}</span>
            <span class="text-mono" style="font-size:0.88rem;color:var(--accent-cyan);font-weight:700">${sym}${formatNum(item.amount)}</span>
          </div>
        `).join('')}
        ${msg.actionable && !msg.applied ? `
          <button class="btn btn-primary btn-full btn-sm mt-sm" data-apply-split='${JSON.stringify(msg.splitData)}'>
            ⚡ Apply This Split Now
          </button>
        ` : msg.applied ? `
          <div class="text-xs mt-sm" style="color:var(--accent-emerald);text-align:center;font-weight:600">
            ✓ Split applied & balances updated!
          </div>
        ` : ''}
      </div>
    `;
  }

  // Audit Trail Card
  if (msg.trail) {
    extraHtml = `
      <div class="split-recommendation-card">
        ${msg.trail.map(s => `
          <div class="split-item">
            <span style="font-size:0.8rem">${s.icon} ${s.title}</span>
            <span class="text-mono ${s.type}" style="font-size:0.85rem">${s.type === 'inflow' ? '+' : '-'}${sym}${formatNum(s.amount)}</span>
          </div>
        `).join('')}
        <div class="text-xs text-muted mt-sm" style="font-weight:600">${msg.summary}</div>
      </div>
    `;
  }

  return `
    <div class="chat-bubble chat-bubble-bot">
      <div class="bot-header">
        <span>🤖</span>
        <span>${msg.title || 'CashPilot Advisor'}</span>
      </div>
      <div>${msg.text.replace(/\n/g, '<br/>')}</div>
      ${extraHtml}
    </div>
  `;
}

// ─── BILLS VIEW ──────────────────────────────────────────────────────────
function renderBills() {
  const sym = data.currency.symbol;
  const cycle = getCycleInfo(data);
  const unpaid = data.bills.filter(b => !b.isPaid);
  const paid = data.bills.filter(b => b.isPaid);
  const totalUnpaid = unpaid.reduce((s, b) => s + b.amount, 0);
  
  return `
    <div class="section-header" style="margin-top:var(--space-md)">
      <span class="section-title">📋 Bills & Fixed Costs</span>
      <button class="btn btn-sm btn-primary" id="btn-add-bill">+ Add</button>
    </div>

    <div class="text-xs text-muted mb-md">Viewing obligations for: <strong>${cycle.label}</strong></div>
    
    ${totalUnpaid > 0 ? `
      <div class="card mb-md">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-sm text-muted">Total unpaid for cycle</div>
            <div class="text-mono" style="font-size:1.4rem;color:var(--accent-rose)">${sym}${formatNum(totalUnpaid)}</div>
          </div>
          <div class="chip">${unpaid.length} pending</div>
        </div>
      </div>
    ` : ''}
    
    ${data.bills.length === 0 ? `
      <div class="empty-state">
        <div class="empty-state-icon">📋</div>
        <p>No bills registered. Add rent, electricity, wifi, or recurring expenses.</p>
        <button class="btn btn-primary" id="btn-add-bill-empty">+ Add First Bill</button>
      </div>
    ` : ''}
    
    ${unpaid.map(b => renderBillItem(b)).join('')}
    
    ${paid.length > 0 ? `
      <div class="section-header">
        <span class="section-title" style="color:var(--accent-emerald)">✅ Paid This Cycle</span>
      </div>
      ${paid.map(b => renderBillItem(b)).join('')}
    ` : ''}
  `;
}

function renderBillItem(b) {
  const sym = data.currency.symbol;
  const catIcons = { rent: '🏠', utilities: '💡', food: '🍔', subscription: '📱', insurance: '🛡️', transport: '🚗', other: '📦' };
  const icon = catIcons[b.category] || '📦';
  
  return `
    <div class="list-item ${b.isPaid ? 'is-paid' : ''}">
      <div class="list-item-left">
        <div class="list-item-icon cat-bills">${icon}</div>
        <div class="list-item-info">
          <div class="list-item-name">${b.name}</div>
          <div class="list-item-sub">${b.dueDate ? 'Due on Day ' + b.dueDate : 'No due date'}</div>
        </div>
      </div>
      <div class="flex items-center gap-sm">
        <span class="list-item-amount">${sym}${formatNum(b.amount)}</span>
        <div class="list-item-actions">
          ${!b.isPaid ? `<button class="btn-icon btn-sm" data-pay-bill="${b.id}" title="Mark as paid" style="width:32px;height:32px;font-size:0.9rem">✓</button>` : ''}
          <button class="btn-icon btn-sm" data-del-bill="${b.id}" title="Delete" style="width:32px;height:32px;font-size:0.8rem;color:var(--accent-red)">✕</button>
        </div>
      </div>
    </div>
  `;
}

// ─── DEBTS VIEW ──────────────────────────────────────────────────────────
function renderDebts() {
  const sym = data.currency.symbol;
  const waterfall = calcWaterfall(data);
  const debtInfo = calcDebtStrike(data, waterfall.freeToSpend);
  const dvi = debtVsInvest(data);
  
  return `
    <div class="section-header" style="margin-top:var(--space-md)">
      <span class="section-title">⚔️ Debt War Room</span>
      <button class="btn btn-sm btn-primary" id="btn-add-debt">+ Add</button>
    </div>
    
    ${data.debts.length > 0 ? `
      <!-- Debt vs Invest recommendation -->
      <div class="advisor-card type-${dvi.action === 'debt' ? 'danger' : dvi.action === 'invest' ? 'windfall' : 'debt'}" style="margin-bottom:var(--space-md)">
        <span class="advisor-icon">${dvi.action === 'debt' ? '⚔️' : dvi.action === 'invest' ? '📈' : '⚖️'}</span>
        <div class="advisor-body">
          <h4>${dvi.action === 'debt' ? 'Focus: Kill Debt First' : dvi.action === 'invest' ? 'Focus: Invest More' : 'Split: Debt + Invest'}</h4>
          <p>${dvi.reason}</p>
        </div>
      </div>
      
      <!-- Total debt summary -->
      <div class="card mb-md">
        <div class="flex items-center justify-between">
          <div>
            <div class="text-sm text-muted">Total debt remaining</div>
            <div class="text-mono" style="font-size:1.4rem;color:var(--accent-rose)">${sym}${formatNum(debtInfo.totalDebt)}</div>
          </div>
          <div>
            <div class="text-sm text-muted">Recommended extra</div>
            <div class="text-mono" style="font-size:1.1rem;color:var(--accent-amber)">${sym}${formatNum(debtInfo.recommendedExtra)}</div>
          </div>
        </div>
      </div>
      
      <!-- Strategy selector -->
      <div class="tab-bar mb-md">
        <button class="tab-item ${data.settings.debtStrategy === 'velocity' ? 'active' : ''}" data-strategy="velocity">🧠 Velocity</button>
        <button class="tab-item ${data.settings.debtStrategy === 'avalanche' ? 'active' : ''}" data-strategy="avalanche">📉 Avalanche</button>
        <button class="tab-item ${data.settings.debtStrategy === 'snowball' ? 'active' : ''}" data-strategy="snowball">⛄ Snowball</button>
      </div>
    ` : ''}
    
    ${data.debts.length === 0 ? `
      <div class="empty-state">
        <div class="empty-state-icon">🎉</div>
        <p>No debts registered! If you have loans or credit cards, add them to unleash the Velocity Optimizer.</p>
        <button class="btn btn-primary" id="btn-add-debt-empty">+ Add Debt</button>
      </div>
    ` : ''}
    
    ${debtInfo.debts.map(d => `
      <div class="card debt-card ${debtInfo.target && d.id === debtInfo.target.id ? 'is-target' : ''}" style="margin-bottom:var(--space-sm)">
        <div class="debt-header">
          <div>
            <div class="debt-name">${d.name}</div>
            <div class="debt-details mt-sm">
              <span><span class="debt-detail-label">APR</span>${d.apr}%</span>
              <span><span class="debt-detail-label">Min</span>${sym}${formatNum(d.minimumPayment)}/mo</span>
            </div>
          </div>
          <div style="text-align:right">
            <div class="debt-balance">${sym}${formatNum(d.totalBalance)}</div>
            <button class="btn-icon btn-sm" data-del-debt="${d.id}" title="Delete" style="width:28px;height:28px;font-size:0.7rem;color:var(--accent-red);margin-top:4px">✕</button>
          </div>
        </div>
        <div class="debt-score-bar">
          <span class="debt-score-label">Priority Velocity</span>
          <div class="waterfall-bar-track" style="flex:1">
            <div class="waterfall-bar-fill layer-eliminate" style="width:${d.score * 100}%"></div>
          </div>
          <span class="text-mono text-xs">${(d.score * 100).toFixed(0)}</span>
        </div>
      </div>
    `).join('')}
  `;
}

// ─── SPENDING VIEW ───────────────────────────────────────────────────────
function renderSpending() {
  const sym = data.currency.symbol;
  const cycle = getCycleInfo(data);
  const daily = calcDailySafeSpend(data);
  
  // Filter spending transactions for active cycle
  const cycleSpends = (data.spending || []).filter(s => isDateInCycle(s.date, cycle));
  const totalSpent = cycleSpends.reduce((s, e) => s + e.amount, 0);
  
  // Group spending by category
  const categories = {};
  const catColors = {
    food: 'var(--accent-amber)',
    transport: 'var(--accent-blue)',
    shopping: 'var(--accent-violet)',
    bills: 'var(--accent-red)',
    entertainment: 'var(--accent-orange)',
    health: 'var(--accent-emerald)',
    other: 'var(--text-secondary)',
  };
  const catIcons = { food: '🍔', transport: '🚗', shopping: '🛍️', bills: '📋', entertainment: '🎮', health: '💊', other: '📦' };
  
  cycleSpends.forEach(e => {
    const cat = e.category || 'other';
    if (!categories[cat]) categories[cat] = { total: 0, count: 0, color: catColors[cat] || catColors.other };
    categories[cat].total += e.amount;
    categories[cat].count++;
  });
  
  const recentSpending = [...cycleSpends].reverse().slice(0, 20);
  
  return `
    <div class="section-header" style="margin-top:var(--space-md)">
      <span class="section-title">💸 Spending & Daily Burn</span>
      <button class="btn btn-sm btn-primary" id="btn-add-spend">+ Log</button>
    </div>

    <div class="text-xs text-muted mb-md">Tracking period: <strong>${cycle.label}</strong></div>
    
    <!-- Daily Safe Spend Card -->
    <div class="card mb-md" style="text-align:center;padding:var(--space-xl)">
      <div class="text-sm text-muted mb-sm">${cycle.isFuture ? 'Projected daily allowance' : 'Safe to spend today'}</div>
      <div class="text-mono text-gradient" style="font-size:2.4rem;font-weight:700">${sym}${formatNum(daily.dailyAmount)}</div>
      <div class="text-xs text-muted mt-sm">${daily.daysRemaining} days remaining · ${sym}${formatNum(daily.freeToSpend)} free cash</div>
    </div>
    
    <!-- Spending by Category -->
    ${Object.keys(categories).length > 0 ? `
      <div class="card mb-md">
        <h4 class="mb-md" style="font-size:0.85rem;color:var(--text-secondary)">By Category in this Cycle</h4>
        ${Object.entries(categories).sort((a, b) => b[1].total - a[1].total).map(([cat, info]) => `
          <div class="flex items-center justify-between mb-sm" style="padding:8px 0">
            <div class="flex items-center gap-sm">
              <span>${catIcons[cat] || '📦'}</span>
              <span style="font-size:0.85rem;text-transform:capitalize">${cat}</span>
              <span class="chip" style="font-size:0.65rem">${info.count}x</span>
            </div>
            <span class="text-mono" style="font-size:0.9rem;color:${info.color}">${sym}${formatNum(info.total)}</span>
          </div>
        `).join('')}
        <div class="flex items-center justify-between mt-md" style="padding-top:var(--space-sm);border-top:1px solid var(--border-subtle)">
          <span style="font-size:0.85rem;font-weight:600">Total Spent this Cycle</span>
          <span class="text-mono" style="font-size:1rem;font-weight:700;color:var(--accent-rose)">${sym}${formatNum(totalSpent)}</span>
        </div>
      </div>
    ` : ''}
    
    <!-- Recent Transactions -->
    <h4 class="section-title mb-md">Transactions in Selected Cycle</h4>
    ${recentSpending.length === 0 ? `
      <div class="empty-state">
        <div class="empty-state-icon">💸</div>
        <p>No spending recorded in this date range. Log any purchases to update your daily burn.</p>
        <button class="btn btn-primary" id="btn-add-spend-empty">+ Log Spending</button>
      </div>
    ` : ''}
    ${recentSpending.map(e => `
      <div class="list-item">
        <div class="list-item-left">
          <div class="list-item-icon cat-${e.category || 'other'}">${catIcons[e.category] || '📦'}</div>
          <div class="list-item-info">
            <div class="list-item-name">${e.note || e.category || 'Expense'}</div>
            <div class="list-item-sub">${new Date(e.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}</div>
          </div>
        </div>
        <div class="flex items-center gap-sm">
          <span class="list-item-amount" style="color:var(--accent-rose)">-${sym}${formatNum(e.amount)}</span>
          <button class="btn-icon btn-sm" data-del-spend="${e.id}" style="width:28px;height:28px;font-size:0.7rem;color:var(--accent-red)">✕</button>
        </div>
      </div>
    `).join('')}
  `;
}

// ─── SETTINGS VIEW ───────────────────────────────────────────────────────
function renderSettings() {
  const sym = data.currency.symbol;
  const cycle = getCycleInfo(data);
  
  return `
    <div class="section-header" style="margin-top:var(--space-md)">
      <span class="section-title">⚙️ Settings & Financial Profile</span>
    </div>

    <!-- Active Planning Cycle -->
    <div class="card mb-md">
      <h4 class="mb-xs">📅 Planning Period & Date Range</h4>
      <p class="text-xs text-muted mb-md">Currently active: <strong>${cycle.label}</strong> (${cycle.totalDays} days)</p>
      <button class="btn btn-secondary btn-full" id="btn-open-calendar-settings">Change Month / Date Range</button>
    </div>

    <!-- Demo Data Switcher -->
    <div class="card mb-md" style="background:var(--grad-card);border-color:var(--accent-amber)">
      <h4 class="mb-xs">⚡ Interactive Financial Scenarios</h4>
      <p class="text-xs text-muted mb-md">Test the smart difference between a tight Lean Survival Month and a Freelancer cash flow:</p>
      <div class="flex flex-col gap-xs">
        <button class="btn btn-primary btn-full" id="btn-load-lean-demo">
          ⚠️ Load Lean Month Test (₹5K Income / ₹4K Dues)
        </button>
        <button class="btn btn-secondary btn-full" id="btn-load-demo-settings">
          💼 Load Standard Freelancer Demo (₹55K Income)
        </button>
      </div>
    </div>
    
    <!-- Currency -->
    <div class="card mb-md">
      <h4 class="mb-sm">Active Currency</h4>
      <button class="btn btn-secondary btn-full" id="btn-change-currency">
        ${data.currency.symbol} ${data.currency.name} (${data.currency.code})
      </button>
    </div>
    
    <!-- Emergency Fund -->
    <div class="card mb-md">
      <h4 class="mb-sm">🛡️ Emergency Fund Cushion</h4>
      <div class="form-row">
        <div class="form-group">
          <label class="form-label">Target Buffer</label>
          <input type="number" class="form-input form-input-mono" id="emergency-target" value="${data.emergency.target}" placeholder="e.g. 50000" />
        </div>
        <div class="form-group">
          <label class="form-label">Current Balance</label>
          <input type="number" class="form-input form-input-mono" id="emergency-current" value="${data.emergency.current}" placeholder="e.g. 10000" />
        </div>
      </div>
      <button class="btn btn-secondary btn-sm" id="btn-save-emergency">Save Buffer</button>
    </div>
    
    <!-- Investments -->
    <div class="card mb-md">
      <h4 class="mb-sm">📈 Monthly Investments</h4>
      <div class="flex items-center justify-between mb-md">
        <span class="text-sm">Enable investment allocation</span>
        <label class="toggle">
          <input type="checkbox" id="invest-toggle" ${data.investments.enabled ? 'checked' : ''} />
          <span class="toggle-track"></span>
          <span class="toggle-thumb"></span>
        </label>
      </div>
      ${data.investments.enabled ? `
        <div class="form-group">
          <label class="form-label">Monthly Target</label>
          <input type="number" class="form-input form-input-mono" id="invest-target" value="${data.investments.monthlyTarget}" />
        </div>
        <button class="btn btn-secondary btn-sm" id="btn-save-invest">Save Target</button>
      ` : ''}
    </div>
    
    <!-- Debt Aggressiveness -->
    <div class="card mb-md">
      <h4 class="mb-sm">⚔️ Debt Attack Aggressiveness</h4>
      <div class="text-xs text-muted mb-md">How aggressively should surplus cash attack debt versus remaining as spending buffer?</div>
      <input type="range" id="aggressiveness-slider" min="0" max="100" value="${data.settings.aggressiveness * 100}" style="position:static;width:100%" />
      <div class="flex justify-between text-xs text-muted mt-sm">
        <span>🐢 Gentle (30%)</span>
        <span class="text-mono">${Math.round(data.settings.aggressiveness * 100)}%</span>
        <span>🔥 Blitz (90%)</span>
      </div>
    </div>
    
    <!-- Danger Zone -->
    <div class="card mb-md" style="border-color:rgba(239,68,68,0.2);margin-top:var(--space-xl)">
      <h4 class="mb-sm" style="color:var(--accent-red)">⚠️ Data Management</h4>
      <button class="btn btn-danger btn-full" id="btn-reset-all">Reset All Local Data</button>
    </div>
  `;
}

// ─── ONBOARDING WIZARD ───────────────────────────────────────────────────
let onboardingStep = 0;

function renderOnboarding() {
  const steps = [
    {
      emoji: '✈️',
      title: 'Welcome to CashPilot',
      subtitle: 'Your personal AI financial advisor. Unlike rigid budgets, I adapt to your variable income, protect your essential bills, and eliminate debt with smart cash-flow velocity.',
      content: `
        <div class="form-group">
          <label class="form-label">What should I call you?</label>
          <input type="text" class="form-input" id="onboard-name" placeholder="Your name (e.g. Alex)" value="${data.profile.name}" />
        </div>
        <div class="mt-md" style="text-align:center">
          <div class="text-xs text-muted mb-sm">— OR QUICK EXPLORE PRESETS —</div>
          <div class="flex flex-col gap-xs">
            <button class="btn btn-primary btn-full mb-xs" id="btn-load-lean-onboarding">
              ⚠️ Test Lean Month Scenario (₹5K Inflow / ₹4K Dues)
            </button>
            <button class="btn btn-secondary btn-full" id="btn-load-demo-onboarding">
              💼 Explore Standard Demo Scenario
            </button>
          </div>
        </div>
      `,
    },
    {
      emoji: '💱',
      title: 'Pick Your Currency',
      subtitle: 'CashPilot adapts to any global or regional currency.',
      content: `
        <div class="currency-grid">
          ${CURRENCIES.map(c => `
            <div class="currency-option ${data.currency.code === c.code ? 'selected' : ''}" data-currency="${c.code}">
              <div class="currency-option-symbol">${c.symbol}</div>
              <div class="currency-option-code">${c.code}</div>
            </div>
          `).join('')}
        </div>
      `,
    },
    {
      emoji: '💰',
      title: 'Your Income Range',
      subtitle: 'If your income fluctuates, give me a range. I will plan conservatively on the floor, and deploy surges intelligently.',
      content: `
        <div class="form-group">
          <label class="form-label">Worst-case floor (minimum)</label>
          <input type="number" class="form-input form-input-mono" id="onboard-income-min" placeholder="e.g. 30000" value="${data.income.minimum || ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Most likely expected</label>
          <input type="number" class="form-input form-input-mono" id="onboard-income-expected" placeholder="e.g. 55000" value="${data.income.expected || ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Best-case ceiling (maximum)</label>
          <input type="number" class="form-input form-input-mono" id="onboard-income-max" placeholder="e.g. 80000" value="${data.income.maximum || ''}" />
        </div>
        <div class="form-group">
          <label class="form-label">Money received in hand so far</label>
          <input type="number" class="form-input form-input-mono" id="onboard-income-received" placeholder="e.g. 25000" value="${data.income.received || ''}" />
        </div>
      `,
    },
    {
      emoji: '📋',
      title: 'Your Fixed Bills',
      subtitle: 'Essential survival expenses: rent, electricity, wifi, groceries. These get locked first.',
      content: `
        <div id="onboard-bills-list">
          ${data.bills.map(b => `
            <div class="list-item mb-sm">
              <span style="font-size:0.85rem">${b.name}</span>
              <span class="text-mono text-sm">${data.currency.symbol}${formatNum(b.amount)}</span>
            </div>
          `).join('')}
        </div>
        <div class="form-row">
          <input type="text" class="form-input" id="onboard-bill-name" placeholder="Bill name (e.g. Rent)" />
          <input type="number" class="form-input form-input-mono" id="onboard-bill-amount" placeholder="Amount" style="max-width:120px" />
        </div>
        <button class="btn btn-secondary btn-sm mt-sm" id="onboard-add-bill">+ Add Bill</button>
      `,
    },
    {
      emoji: '🚀',
      title: 'Ready for Takeoff!',
      subtitle: 'CashPilot will now manage your money with living intelligence.',
      content: `
        <div class="card mb-md" style="padding:var(--space-lg)">
          <div class="flex items-center gap-sm mb-sm"><span>⚡</span><span class="text-sm">Tells you your daily safe spend so you never overspend</span></div>
          <div class="flex items-center gap-sm mb-sm"><span>📅</span><span class="text-sm">Plan for next month or custom pay cycles at any time</span></div>
          <div class="flex items-center gap-sm mb-sm"><span>⚔️</span><span class="text-sm">Calculates optimal debt velocity to destroy high APR loans</span></div>
          <div class="flex items-center gap-sm mb-sm"><span>🔍</span><span class="text-sm">Audits where every single rupee went</span></div>
        </div>
      `,
    },
  ];
  
  const step = steps[onboardingStep];
  
  return `
    <div class="onboarding">
      <div class="onboarding-step">
        <div class="onboarding-progress">
          ${steps.map((_, i) => `
            <div class="onboarding-dot ${i === onboardingStep ? 'active' : i < onboardingStep ? 'done' : ''}"></div>
          `).join('')}
        </div>
        <div class="onboarding-emoji">${step.emoji}</div>
        <h1>${step.title}</h1>
        <p class="text-muted text-sm">${step.subtitle}</p>
        ${step.content}
        <div class="flex gap-sm mt-lg">
          ${onboardingStep > 0 ? `<button class="btn btn-secondary" id="onboard-back">← Back</button>` : ''}
          <button class="btn btn-primary btn-full" id="onboard-next">
            ${onboardingStep === steps.length - 1 ? '🚀 Launch CashPilot' : 'Continue →'}
          </button>
        </div>
      </div>
    </div>
  `;
}

function bindOnboarding() {
  document.getElementById('btn-load-lean-onboarding')?.addEventListener('click', () => {
    data = getLeanDemoData(data.currency.code);
    persist();
    render();
  });

  document.getElementById('btn-load-demo-onboarding')?.addEventListener('click', () => {
    data = getDemoData(data.currency.code);
    persist();
    render();
  });

  const nextBtn = document.getElementById('onboard-next');
  if (nextBtn) {
    nextBtn.addEventListener('click', () => {
      saveOnboardingStep();
      if (onboardingStep < 4) {
        onboardingStep++;
        render();
      } else {
        persist();
        render();
      }
    });
  }
  
  const backBtn = document.getElementById('onboard-back');
  if (backBtn) {
    backBtn.addEventListener('click', () => {
      saveOnboardingStep();
      onboardingStep = Math.max(0, onboardingStep - 1);
      render();
    });
  }
  
  document.querySelectorAll('[data-currency]').forEach(el => {
    el.addEventListener('click', () => {
      const code = el.dataset.currency;
      const currency = CURRENCIES.find(c => c.code === code);
      if (currency) {
        data.currency = currency;
        persist();
        render();
      }
    });
  });
  
  document.getElementById('onboard-add-bill')?.addEventListener('click', () => {
    const name = document.getElementById('onboard-bill-name')?.value;
    const amount = parseFloat(document.getElementById('onboard-bill-amount')?.value);
    if (name && amount > 0) {
      data.bills.push({ id: generateId(), name, amount, dueDate: null, isPaid: false, isRecurring: true, category: 'other' });
      persist();
      render();
    }
  });
}

function saveOnboardingStep() {
  switch (onboardingStep) {
    case 0: {
      const name = document.getElementById('onboard-name')?.value;
      if (name) data.profile.name = name;
      break;
    }
    case 2: {
      const min = parseFloat(document.getElementById('onboard-income-min')?.value) || 0;
      const exp = parseFloat(document.getElementById('onboard-income-expected')?.value) || 0;
      const max = parseFloat(document.getElementById('onboard-income-max')?.value) || 0;
      const rec = parseFloat(document.getElementById('onboard-income-received')?.value) || 0;
      data.income.minimum = min;
      data.income.expected = exp || min;
      data.income.maximum = max || exp || min;
      data.income.received = rec;
      break;
    }
  }
  persist();
}

// ─── MODAL SYSTEM ────────────────────────────────────────────────────────
function renderModal() {
  const existing = document.querySelector('.modal-overlay');
  if (existing) existing.remove();
  
  let content = '';
  let title = '';
  const sym = data.currency.symbol;
  
  switch (modalOpen) {
    case 'calendar': {
      const cycle = getCycleInfo(data);
      const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
      const activeYear = calendarBrowseYear;
      const currentYear = new Date().getFullYear();
      const currentMonth = new Date().getMonth();

      title = '📅 Planning Period & Date Range';
      content = `
        <div class="tab-bar mb-md">
          <button class="tab-item ${activeCalendarTab === 'month' ? 'active' : ''}" data-cycle-tab="month">🗓️ Month</button>
          <button class="tab-item ${activeCalendarTab === 'pay' ? 'active' : ''}" data-cycle-tab="pay">💼 Pay Cycle</button>
          <button class="tab-item ${activeCalendarTab === 'custom' ? 'active' : ''}" data-cycle-tab="custom">📆 Custom Range</button>
        </div>

        <!-- Month Tab -->
        <div id="cycle-tab-month" class="${activeCalendarTab === 'month' ? '' : 'hidden'}">
          <div class="calendar-year-stepper">
            <button class="btn-icon btn-sm" id="cal-prev-year">‹</button>
            <span class="calendar-year-title">${activeYear}</span>
            <button class="btn-icon btn-sm" id="cal-next-year">›</button>
          </div>

          <div class="month-grid">
            ${months.map((m, idx) => {
              const isSelected = (data.cycle?.selectedMonth === idx && activeYear === (data.cycle?.selectedYear || currentYear) && data.cycle?.mode === 'calendar_month');
              const isNow = (idx === currentMonth && activeYear === currentYear);
              const isNext = (activeYear === currentYear && idx === currentMonth + 1) || (activeYear === currentYear + 1 && currentMonth === 11 && idx === 0);
              return `
                <button class="month-btn ${isSelected ? 'active' : ''} ${isNext ? 'future-highlight' : ''}" data-select-month="${idx}">
                  ${m} ${isNow ? '• Now' : isNext ? '🚀 Next' : ''}
                </button>
              `;
            }).join('')}
          </div>

          <div class="calendar-quick-actions mt-md">
            <button class="btn btn-secondary btn-full btn-sm" id="cal-btn-current">This Month</button>
            <button class="btn btn-primary btn-full btn-sm" id="cal-btn-next">🚀 Next Month (Plan Ahead)</button>
          </div>
        </div>

        <!-- Pay Cycle Tab -->
        <div id="cycle-tab-pay" class="${activeCalendarTab === 'pay' ? '' : 'hidden'}">
          <div class="card mb-md">
            <label class="form-label">Day of month your main money arrives:</label>
            <div class="flex items-center gap-md mt-sm">
              <input type="number" class="form-input form-input-mono" id="pay-cycle-day-input" min="1" max="28" value="${data.cycle?.payCycleDay || 1}" style="font-size:1.3rem;text-align:center;max-width:100px" />
              <div class="text-xs text-muted">
                e.g. <strong>25</strong> for salary on the 25th.<br/>
                Cycle will run from the <strong>${data.cycle?.payCycleDay || 1}th</strong> to the <strong>${(data.cycle?.payCycleDay || 1) - 1 || 28}th</strong> of next month.
              </div>
            </div>
          </div>
          <button class="btn btn-primary btn-full" id="btn-save-pay-cycle">Set Pay Cycle</button>
        </div>

        <!-- Custom Date Range Tab -->
        <div id="cycle-tab-custom" class="${activeCalendarTab === 'custom' ? '' : 'hidden'}">
          <div class="card mb-md">
            <div class="form-group">
              <label class="form-label">Cycle Start Date</label>
              <input type="date" class="form-input" id="custom-start-date" value="${cycle.startDateStr}" />
            </div>
            <div class="form-group">
              <label class="form-label">Cycle End Date</label>
              <input type="date" class="form-input" id="custom-end-date" value="${cycle.endDateStr}" />
            </div>
            <div class="text-xs text-muted mt-sm">
              Allows you to plan for any irregular billing or freelance timeframe.
            </div>
          </div>
          <button class="btn btn-primary btn-full" id="btn-save-custom-range">Apply Custom Date Range</button>
        </div>
      `;
      break;
    }

    case 'addBill':
      title = 'Add Fixed Bill';
      content = `
        <div class="form-group">
          <label class="form-label">Bill Name</label>
          <input type="text" class="form-input" id="modal-bill-name" placeholder="e.g. Rent, Electricity" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Amount (${sym})</label>
            <input type="number" class="form-input form-input-mono" id="modal-bill-amount" placeholder="0" />
          </div>
          <div class="form-group">
            <label class="form-label">Due Day of Month</label>
            <input type="number" class="form-input form-input-mono" id="modal-bill-due" placeholder="1-31" min="1" max="31" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Category</label>
          <select class="form-input" id="modal-bill-cat">
            <option value="rent">🏠 Rent</option>
            <option value="utilities">💡 Utilities</option>
            <option value="food">🍔 Food/Groceries</option>
            <option value="subscription">📱 Subscription</option>
            <option value="insurance">🛡️ Insurance</option>
            <option value="transport">🚗 Transport</option>
            <option value="other">📦 Other</option>
          </select>
        </div>
        <button class="btn btn-primary btn-full mt-md" id="modal-save-bill">Add Bill</button>
      `;
      break;
      
    case 'addDebt':
      title = 'Add Debt to War Room';
      content = `
        <div class="form-group">
          <label class="form-label">Debt Name</label>
          <input type="text" class="form-input" id="modal-debt-name" placeholder="e.g. HDFC Credit Card, Personal Loan" />
        </div>
        <div class="form-row">
          <div class="form-group">
            <label class="form-label">Total Balance (${sym})</label>
            <input type="number" class="form-input form-input-mono" id="modal-debt-balance" placeholder="0" />
          </div>
          <div class="form-group">
            <label class="form-label">APR %</label>
            <input type="number" class="form-input form-input-mono" id="modal-debt-apr" placeholder="36" step="0.1" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Monthly Minimum Payment (${sym})</label>
          <input type="number" class="form-input form-input-mono" id="modal-debt-min" placeholder="0" />
        </div>
        <button class="btn btn-primary btn-full mt-md" id="modal-save-debt">Register Debt</button>
      `;
      break;
      
    case 'addSpend':
      title = 'Log Spending';
      content = `
        <div class="form-group">
          <label class="form-label">Amount Spent (${sym})</label>
          <input type="number" class="form-input form-input-mono" id="modal-spend-amount" placeholder="0" autofocus style="font-size:1.4rem;text-align:center" />
        </div>
        <div class="form-group">
          <label class="form-label">Category</label>
          <div class="flex gap-sm" style="flex-wrap:wrap">
            <button class="btn btn-secondary btn-sm spend-cat-btn active" data-cat="food">🍔 Food</button>
            <button class="btn btn-secondary btn-sm spend-cat-btn" data-cat="transport">🚗 Transport</button>
            <button class="btn btn-secondary btn-sm spend-cat-btn" data-cat="shopping">🛍️ Shopping</button>
            <button class="btn btn-secondary btn-sm spend-cat-btn" data-cat="entertainment">🎮 Entertainment</button>
            <button class="btn btn-secondary btn-sm spend-cat-btn" data-cat="health">💊 Health</button>
            <button class="btn btn-secondary btn-sm spend-cat-btn" data-cat="other">📦 Other</button>
          </div>
        </div>
        <div class="form-group">
          <label class="form-label">Note</label>
          <input type="text" class="form-input" id="modal-spend-note" placeholder="e.g. Dinner with friends" />
        </div>
        <button class="btn btn-primary btn-full mt-md" id="modal-save-spend">Log & Rebalance Daily Burn</button>
      `;
      break;
      
    case 'purchase':
      title = '🛒 Can I Afford This Purchase?';
      content = `
        <div class="form-group">
          <label class="form-label">What do you want to buy?</label>
          <input type="text" class="form-input" id="modal-purchase-name" placeholder="e.g. New Headphones, Jacket" />
        </div>
        <div class="form-group">
          <label class="form-label">Price (${sym})</label>
          <input type="number" class="form-input form-input-mono" id="modal-purchase-amount" placeholder="0" style="font-size:1.4rem;text-align:center" />
        </div>
        <button class="btn btn-primary btn-full mt-md" id="modal-check-purchase">Analyze Financial Feasibility</button>
        <div id="purchase-result-container"></div>
      `;
      break;
      
    case 'editIncome':
      title = '💰 Adjust Income Parameters';
      content = `
        <div class="form-group">
          <label class="form-label">Worst-case floor (minimum expected)</label>
          <input type="number" class="form-input form-input-mono" id="modal-income-min" value="${data.income.minimum}" />
        </div>
        <div class="form-group">
          <label class="form-label">Most likely expected</label>
          <input type="number" class="form-input form-input-mono" id="modal-income-expected" value="${data.income.expected}" />
        </div>
        <div class="form-group">
          <label class="form-label">Best-case ceiling (maximum)</label>
          <input type="number" class="form-input form-input-mono" id="modal-income-max" value="${data.income.maximum}" />
        </div>
        <div class="form-group">
          <label class="form-label">Money received in hand so far</label>
          <input type="number" class="form-input form-input-mono" id="modal-income-received" value="${data.income.received}" />
        </div>
        <button class="btn btn-primary btn-full mt-md" id="modal-save-income">Save & Re-route Flow</button>
      `;
      break;
      
    case 'currency':
      title = 'Choose Currency';
      content = `
        <div class="currency-grid">
          ${CURRENCIES.map(c => `
            <div class="currency-option ${data.currency.code === c.code ? 'selected' : ''}" data-modal-currency="${c.code}">
              <div class="currency-option-symbol">${c.symbol}</div>
              <div class="currency-option-code">${c.code}</div>
            </div>
          `).join('')}
        </div>
      `;
      break;
  }
  
  const modalHtml = `
    <div class="modal-overlay" id="modal-overlay">
      <div class="modal-sheet">
        <div class="modal-handle"></div>
        <div class="modal-title">${title}</div>
        ${content}
      </div>
    </div>
  `;
  
  document.body.insertAdjacentHTML('beforeend', modalHtml);
  bindModalEvents();
  
  document.getElementById('modal-overlay').addEventListener('click', (e) => {
    if (e.target.id === 'modal-overlay') closeModal();
  });
}

function closeModal() {
  modalOpen = null;
  const overlay = document.querySelector('.modal-overlay');
  if (overlay) overlay.remove();
}

function bindModalEvents() {
  // Calendar modal tabs
  document.querySelectorAll('[data-cycle-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      activeCalendarTab = btn.dataset.cycleTab;
      renderModal();
    });
  });

  // Calendar year stepper
  document.getElementById('cal-prev-year')?.addEventListener('click', () => {
    calendarBrowseYear -= 1;
    renderModal();
  });

  document.getElementById('cal-next-year')?.addEventListener('click', () => {
    calendarBrowseYear += 1;
    renderModal();
  });

  // Calendar month selection
  document.querySelectorAll('[data-select-month]').forEach(btn => {
    btn.addEventListener('click', () => {
      const monthIdx = parseInt(btn.dataset.selectMonth);
      setCycleMonth(calendarBrowseYear, monthIdx, data);
      persist();
      closeModal();
      render();
    });
  });

  // Calendar shortcuts
  document.getElementById('cal-btn-current')?.addEventListener('click', () => {
    const now = new Date();
    setCycleMonth(now.getFullYear(), now.getMonth(), data);
    persist();
    closeModal();
    render();
  });

  document.getElementById('cal-btn-next')?.addEventListener('click', () => {
    const now = new Date();
    let y = now.getFullYear();
    let m = now.getMonth() + 1;
    if (m > 11) { m = 0; y += 1; }
    setCycleMonth(y, m, data);
    persist();
    closeModal();
    render();
  });

  // Pay cycle save
  document.getElementById('btn-save-pay-cycle')?.addEventListener('click', () => {
    const day = parseInt(document.getElementById('pay-cycle-day-input')?.value) || 1;
    setPayCycle(day, data);
    persist();
    closeModal();
    render();
  });

  // Custom date range save
  document.getElementById('btn-save-custom-range')?.addEventListener('click', () => {
    const start = document.getElementById('custom-start-date')?.value;
    const end = document.getElementById('custom-end-date')?.value;
    if (start && end) {
      setCustomDateRange(start, end, data);
      persist();
      closeModal();
      render();
    }
  });

  // Bill save
  document.getElementById('modal-save-bill')?.addEventListener('click', () => {
    const name = document.getElementById('modal-bill-name')?.value;
    const amount = parseFloat(document.getElementById('modal-bill-amount')?.value);
    const due = parseInt(document.getElementById('modal-bill-due')?.value) || null;
    const cat = document.getElementById('modal-bill-cat')?.value || 'other';
    if (name && amount > 0) {
      data.bills.push({ id: generateId(), name, amount, dueDate: due, isPaid: false, isRecurring: true, category: cat });
      persist();
      closeModal();
      render();
    }
  });
  
  // Debt save
  document.getElementById('modal-save-debt')?.addEventListener('click', () => {
    const name = document.getElementById('modal-debt-name')?.value;
    const balance = parseFloat(document.getElementById('modal-debt-balance')?.value);
    const apr = parseFloat(document.getElementById('modal-debt-apr')?.value) || 0;
    const minPay = parseFloat(document.getElementById('modal-debt-min')?.value) || 0;
    if (name && balance > 0) {
      data.debts.push({ id: generateId(), name, totalBalance: balance, minimumPayment: minPay, apr, type: 'credit_card' });
      persist();
      closeModal();
      render();
    }
  });
  
  // Spend categories
  let selectedCat = 'food';
  document.querySelectorAll('.spend-cat-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.spend-cat-btn').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      selectedCat = btn.dataset.cat;
    });
  });
  
  document.getElementById('modal-save-spend')?.addEventListener('click', () => {
    const amount = parseFloat(document.getElementById('modal-spend-amount')?.value);
    const note = document.getElementById('modal-spend-note')?.value || '';
    if (amount > 0) {
      data.spending.push({ id: generateId(), amount, category: selectedCat, note, date: new Date().toISOString() });
      persist();
      closeModal();
      render();
    }
  });
  
  document.getElementById('modal-check-purchase')?.addEventListener('click', () => {
    const amount = parseFloat(document.getElementById('modal-purchase-amount')?.value);
    const name = document.getElementById('modal-purchase-name')?.value || 'This item';
    if (amount > 0) {
      const result = analyzePurchase(data, amount);
      const sym = data.currency.symbol;
      
      const verdictMap = {
        easy: { emoji: '✅', text: 'Safe to buy! Fits cleanly in free pool', color: 'var(--accent-emerald)' },
        stretch: { emoji: '⚠️', text: 'Possible, but significantly trims daily spend', color: 'var(--accent-amber)' },
        tight: { emoji: '😬', text: 'Risky! Daily burn drops to bare minimum', color: 'var(--accent-orange)' },
        wait: { emoji: '🛑', text: result.isLeanLocked ? 'LEAN SURVIVAL LOCKOUT: Ration Protected' : 'Do NOT buy — cuts into bills or safety cushion', color: 'var(--accent-red)' },
      };
      
      const v = verdictMap[result.verdict] || verdictMap.wait;
      const container = document.getElementById('purchase-result-container');
      container.innerHTML = `
        <div class="purchase-result verdict-${result.verdict}">
          <div class="purchase-verdict" style="color:${v.color}">${v.emoji} ${v.text}</div>
          <div class="text-sm text-muted">${name} for ${sym}${formatNum(amount)}</div>
          ${result.isLeanLocked ? `
            <div style="background:rgba(239,68,68,0.14);border:1px solid rgba(239,68,68,0.3);border-radius:var(--radius-sm);padding:10px 12px;margin:10px 0;font-size:0.75rem;color:#fca5a5;line-height:1.4">
              ${result.leanWarning}
            </div>
          ` : ''}
          <div class="purchase-stats">
            <div class="purchase-stat">
              <div class="purchase-stat-label">Days worth of spending</div>
              <div class="purchase-stat-value">${result.daysWorth} days</div>
            </div>
            <div class="purchase-stat">
              <div class="purchase-stat-label">Daily burn if bought</div>
              <div class="purchase-stat-value">${sym}${formatNum(result.newDailyBurn)}/day</div>
            </div>
            ${result.debtImpact.delayDays > 0 ? `
              <div class="purchase-stat">
                <div class="purchase-stat-label">Debt Freedom Delay</div>
                <div class="purchase-stat-value" style="color:var(--accent-rose)">+${result.debtImpact.delayDays} days</div>
              </div>
              <div class="purchase-stat">
                <div class="purchase-stat-label">Extra Interest Incurred</div>
                <div class="purchase-stat-value" style="color:var(--accent-rose)">${sym}${formatNum(result.debtImpact.extraInterest)}</div>
              </div>
            ` : ''}
            ${!result.canAffordNow && result.monthsToSave < Infinity && !result.isLeanLocked ? `
              <div class="purchase-stat" style="grid-column:1/-1">
                <div class="purchase-stat-label">Safe Timeline</div>
                <div class="purchase-stat-value" style="color:var(--accent-cyan)">Save 40% of free cash for ~${result.monthsToSave} month(s)</div>
              </div>
            ` : ''}
          </div>
        </div>
      `;
    }
  });
  
  document.getElementById('modal-save-income')?.addEventListener('click', () => {
    data.income.minimum = parseFloat(document.getElementById('modal-income-min')?.value) || 0;
    data.income.expected = parseFloat(document.getElementById('modal-income-expected')?.value) || 0;
    data.income.maximum = parseFloat(document.getElementById('modal-income-max')?.value) || 0;
    data.income.received = parseFloat(document.getElementById('modal-income-received')?.value) || 0;
    persist();
    closeModal();
    render();
  });
  
  document.querySelectorAll('[data-modal-currency]').forEach(el => {
    el.addEventListener('click', () => {
      const code = el.dataset.modalCurrency;
      const currency = CURRENCIES.find(c => c.code === code);
      if (currency) {
        data.currency = currency;
        persist();
        closeModal();
        render();
      }
    });
  });
}

// ─── BIND EVENTS ─────────────────────────────────────────────────────────
function bindEvents() {
  // Navigation
  document.querySelectorAll('.nav-item').forEach(btn => {
    btn.addEventListener('click', () => {
      currentView = btn.dataset.view;
      render();
    });
  });

  // Cycle navigation
  document.getElementById('btn-prev-cycle')?.addEventListener('click', () => {
    setPrevCycle(data);
    persist();
    render();
  });

  document.getElementById('btn-next-cycle')?.addEventListener('click', () => {
    setNextCycle(data);
    persist();
    render();
  });

  document.getElementById('btn-open-calendar')?.addEventListener('click', () => {
    calendarBrowseYear = data.cycle?.selectedYear || new Date().getFullYear();
    modalOpen = 'calendar';
    renderModal();
  });

  document.getElementById('btn-open-calendar-settings')?.addEventListener('click', () => {
    calendarBrowseYear = data.cycle?.selectedYear || new Date().getFullYear();
    modalOpen = 'calendar';
    renderModal();
  });

  document.getElementById('btn-action-calendar')?.addEventListener('click', () => {
    calendarBrowseYear = data.cycle?.selectedYear || new Date().getFullYear();
    modalOpen = 'calendar';
    renderModal();
  });

  // Header quick buttons
  document.getElementById('btn-header-advisor')?.addEventListener('click', () => {
    currentView = 'expert';
    render();
  });

  document.getElementById('btn-header-settings')?.addEventListener('click', () => {
    currentView = 'settings';
    render();
  });

  document.getElementById('btn-dash-ask-advisor')?.addEventListener('click', () => {
    currentView = 'expert';
    render();
  });

  // Income slider
  document.getElementById('income-slider')?.addEventListener('input', (e) => {
    const cycle = getCycleInfo(data);
    if (cycle.isFuture) {
      data.income.expected = parseFloat(e.target.value);
    } else {
      data.income.received = parseFloat(e.target.value);
    }
    persist();
    render();
  });

  // Edit income button
  document.getElementById('btn-edit-income')?.addEventListener('click', () => {
    modalOpen = 'editIncome';
    renderModal();
  });

  // Purchase simulator button
  document.getElementById('btn-purchase-sim')?.addEventListener('click', () => {
    modalOpen = 'purchase';
    renderModal();
  });

  // Add buttons
  document.getElementById('btn-add-bill')?.addEventListener('click', () => { modalOpen = 'addBill'; renderModal(); });
  document.getElementById('btn-add-bill-empty')?.addEventListener('click', () => { modalOpen = 'addBill'; renderModal(); });
  document.getElementById('btn-add-debt')?.addEventListener('click', () => { modalOpen = 'addDebt'; renderModal(); });
  document.getElementById('btn-add-debt-empty')?.addEventListener('click', () => { modalOpen = 'addDebt'; renderModal(); });
  document.getElementById('btn-add-spend')?.addEventListener('click', () => { modalOpen = 'addSpend'; renderModal(); });
  document.getElementById('btn-add-spend-empty')?.addEventListener('click', () => { modalOpen = 'addSpend'; renderModal(); });
  document.getElementById('btn-dash-log-spend')?.addEventListener('click', () => { modalOpen = 'addSpend'; renderModal(); });

  // Pay bill directly
  document.querySelectorAll('[data-pay-bill]').forEach(btn => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.payBill;
      const bill = data.bills.find(b => b.id === id);
      if (bill) {
        bill.isPaid = true;
        persist();
        render();
      }
    });
  });

  // Quick strike debt
  document.querySelectorAll('[data-quick-strike]').forEach(btn => {
    btn.addEventListener('click', () => {
      const debtId = btn.dataset.quickStrike;
      const amount = parseFloat(btn.dataset.strikeAmt) || 0;
      const debt = data.debts.find(d => d.id === debtId);
      if (debt && amount > 0) {
        debt.totalBalance = Math.max(0, debt.totalBalance - amount);
        persist();
        render();
      }
    });
  });

  // Quick fund emergency buffer
  document.getElementById('btn-quick-fund-emergency')?.addEventListener('click', () => {
    const waterfall = calcWaterfall(data);
    const protectAlloc = waterfall.layers.find(l => l.id === 'protect')?.allocated || 0;
    if (protectAlloc > 0) {
      data.emergency.current = (data.emergency.current || 0) + protectAlloc;
      persist();
      render();
    }
  });

  // Delete bill
  document.querySelectorAll('[data-del-bill]').forEach(btn => {
    btn.addEventListener('click', () => {
      data.bills = data.bills.filter(b => b.id !== btn.dataset.delBill);
      persist();
      render();
    });
  });

  // Delete debt
  document.querySelectorAll('[data-del-debt]').forEach(btn => {
    btn.addEventListener('click', () => {
      data.debts = data.debts.filter(d => d.id !== btn.dataset.delDebt);
      persist();
      render();
    });
  });

  // Delete spend
  document.querySelectorAll('[data-del-spend]').forEach(btn => {
    btn.addEventListener('click', () => {
      data.spending = data.spending.filter(s => s.id !== btn.dataset.delSpend);
      persist();
      render();
    });
  });

  // Debt strategy tabs
  document.querySelectorAll('[data-strategy]').forEach(btn => {
    btn.addEventListener('click', () => {
      data.settings.debtStrategy = btn.dataset.strategy;
      persist();
      render();
    });
  });

  // Aggressiveness slider
  document.getElementById('aggressiveness-slider')?.addEventListener('input', (e) => {
    data.settings.aggressiveness = parseInt(e.target.value) / 100;
    persist();
    const display = e.target.parentElement.querySelector('.text-mono');
    if (display) display.textContent = `${Math.round(data.settings.aggressiveness * 100)}%`;
  });

  // Settings load demo
  document.getElementById('btn-load-demo-settings')?.addEventListener('click', () => {
    data = getDemoData(data.currency.code);
    persist();
    currentView = 'dashboard';
    render();
  });

  // Settings load lean test scenario
  document.getElementById('btn-load-lean-demo')?.addEventListener('click', () => {
    data = getLeanDemoData(data.currency.code);
    persist();
    currentView = 'dashboard';
    render();
  });

  // Lean survival card action buttons
  document.getElementById('btn-lean-ask-advisor')?.addEventListener('click', () => {
    currentView = 'expert';
    render();
    handleUserQuery(`Is my ${data.currency.symbol}1,000 free to spend?`);
  });

  document.getElementById('btn-lean-simulate-surge')?.addEventListener('click', () => {
    data.income.received = 12000;
    persist();
    render();
  });

  // Change currency
  document.getElementById('btn-change-currency')?.addEventListener('click', () => {
    modalOpen = 'currency';
    renderModal();
  });

  // Reset all
  document.getElementById('btn-reset-all')?.addEventListener('click', () => {
    if (confirm('⚠️ Delete all CashPilot data and return to setup?')) {
      data = resetData();
      onboardingStep = 0;
      chatHistory = [];
      render();
    }
  });

  // ─── EXPERT ADVISOR CHAT INTERACTIONS ───
  // Prompt pills
  document.querySelectorAll('.chat-pill').forEach(pill => {
    pill.addEventListener('click', () => {
      const query = pill.dataset.ask;
      handleUserQuery(query);
    });
  });

  // Chat form submit
  document.getElementById('chat-form')?.addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('chat-input');
    const query = input?.value?.trim();
    if (query) {
      input.value = '';
      handleUserQuery(query);
    }
  });

  // Apply Inflow Split button inside bot chat
  document.querySelectorAll('[data-apply-split]').forEach(btn => {
    btn.addEventListener('click', () => {
      try {
        const splitData = JSON.parse(btn.dataset.applySplit);
        applyInflowSplit(splitData, data);
        persist();

        chatHistory.push({
          sender: 'bot',
          title: 'Action Executed ⚡',
          text: `Done! Applied the split successfully. Your income in hand increased, target debt was paid down, and daily allowance has been updated. Check your Home dashboard to see the refreshed pulse!`,
        });

        render();
      } catch (err) {
        console.error('Failed to apply split:', err);
      }
    });
  });
}

function handleUserQuery(query) {
  chatHistory.push({
    sender: 'user',
    text: query,
  });

  const answer = askMoneyExpert(query, data);

  chatHistory.push({
    sender: 'bot',
    title: answer.title,
    text: answer.reply,
    split: answer.split,
    actionable: answer.actionable,
    splitData: answer.splitData,
    trail: answer.trail,
    summary: answer.summary,
    survivalBuckets: answer.survivalBuckets,
    days: answer.days,
    dailyRation: answer.dailyRation,
  });

  render();

  setTimeout(() => {
    const container = document.getElementById('chat-container');
    if (container) container.scrollTop = container.scrollHeight;
  }, 50);
}

// ─── BOTTOM NAVIGATION ──────────────────────────────────────────────────
function renderBottomNav() {
  const items = [
    { id: 'dashboard', icon: '🏠', label: 'Home' },
    { id: 'expert', icon: '🤖', label: 'Advisor' },
    { id: 'bills', icon: '📋', label: 'Bills' },
    { id: 'debts', icon: '⚔️', label: 'Debts' },
    { id: 'spend', icon: '💸', label: 'Spend' },
  ];
  
  return `
    <nav class="bottom-nav">
      ${items.map(item => `
        <button class="nav-item ${currentView === item.id ? 'active' : ''}" data-view="${item.id}">
          <span class="nav-icon">${item.icon}</span>
          <span>${item.label}</span>
        </button>
      `).join('')}
    </nav>
  `;
}

// ─── INIT ────────────────────────────────────────────────────────────────
render();
