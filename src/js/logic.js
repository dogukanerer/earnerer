// Pure, DOM-free logic for EarnErer V3.2. Unit-tested in tests/test_frontend_logic.mjs.

export const REWARD_MODELS = ['fixed_fee', 'per_task', 'contest_pool', 'commission', 'grant', 'service_sale', 'uncertain_airdrop', 'points', 'capital_incentive'];
export const STATUSES = ['saved', 'reviewing', 'applied', 'submitted', 'won', 'archived'];
export const ASSETS = ['USDC', 'USD', 'ETH'];
const MAX_FINITE = 1e12;
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const RESTRICTED_CATALOG_RE = /(api\.llama\.fi|yields\.llama\.fi|api\.cdp\.coinbase\.com\/platform\/v2\/x402\/discovery|acpx\.virtuals\.io|immunefi\.com\/public-api|cantina\.xyz\/api|mainnet-contest\.sherlock\.xyz|bountycaster\.xyz\/api|basebounty\.app\/api)/i;

export function safeUrl(u) {
  if (!u) return null;
  try {
    const x = new URL(String(u).trim());
    if (x.protocol !== 'https:' || x.username || x.password) return null;
    const h = x.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal')) return null;
    if (RESTRICTED_CATALOG_RE.test(x.href)) return null;
    return x.href;
  } catch { return null; }
}

export function median(values) {
  if (!Array.isArray(values)) return null;
  const nums = values.filter((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0).sort((a, b) => a - b);
  if (!nums.length) return null;
  const mid = Math.floor(nums.length / 2);
  const raw = nums.length % 2 === 1 ? nums[mid] : (nums[mid - 1] + nums[mid]) / 2;
  return Math.round(raw * 1e6) / 1e6;
}

export function safeDecodeHash(rawHash, validTabs) {
  const raw = String(rawHash || '').replace(/^#/, '');
  if (!raw) return { tab: 'today', sub: null, opp: null, malformed: false };
  const parts = raw.split('&');
  let tab = validTabs.includes(parts[0]) ? parts[0] : 'today';
  const params = {};
  let malformed = false;
  for (const p of parts) {
    const idx = p.indexOf('=');
    if (idx > 0) {
      const k = p.slice(0, idx);
      if (FORBIDDEN_KEYS.has(k)) { malformed = true; continue; }
      try { params[k] = decodeURIComponent(p.slice(idx + 1)); } catch { malformed = true; }
    }
  }
  if (params.tab && validTabs.includes(params.tab)) tab = params.tab;
  return { tab, sub: params.sub || null, opp: params.opp || null, malformed };
}

const num = (v) => (v === '' || v == null ? NaN : Number(v));
const optNum = (v) => (v === '' || v == null ? 0 : Number(v));
const validBound = (v) => Number.isFinite(v) && v >= 0 && v <= MAX_FINITE;

// ---------- Reward Intelligence (9 models, explicit unit, refundable vs forfeitable bond, hours=0 safe) ----------
export function calcReward(i) {
  const m = i.model;
  if (!REWARD_MODELS.includes(m)) return { error: 'model' };
  const asset = ASSETS.includes(i.asset) ? i.asset : 'USDC';
  const hours = num(i.hours);
  const upfront = optNum(i.upfront);
  const fees = optNum(i.fees);
  const bond = optNum(i.bond);
  const bondForfeitedOnReject = Boolean(i.bondForfeitedOnReject);
  const tv = optNum(i.hourlyValue);
  const success = i.successPct === '' || i.successPct == null ? 100 : num(i.successPct);

  if (![hours, upfront, fees, bond, tv, success].every(validBound)) return { error: 'invalid' };
  if (success < 0 || success > 100) return { error: 'invalid' };

  let gross = 0;
  let basis = 'flat';
  const a = num(i.amount);
  const n = num(i.count);

  switch (m) {
    case 'contest_pool':
      if (!validBound(a) || !Number.isInteger(n) || n < 1 || n > MAX_FINITE) return { error: 'invalid' };
      gross = a / n;
      basis = 'avg_share';
      break;
    case 'per_task':
    case 'commission':
    case 'service_sale':
      if (!validBound(a) || !validBound(n)) return { error: 'invalid' };
      gross = a * n;
      basis = 'unit_x_count';
      break;
    case 'capital_incentive': {
      const days = num(i.days);
      const ratePct = num(i.ratePct);
      if (!validBound(a) || !validBound(ratePct) || !Number.isFinite(days) || days <= 0 || days > 36500) return { error: 'invalid' };
      gross = a * (ratePct / 100) * (days / 365);
      basis = 'capital_yield';
      break;
    }
    case 'uncertain_airdrop':
    case 'points': {
      const unitValue = num(i.unitValue);
      if (!validBound(n) || !validBound(unitValue)) return { error: 'invalid' };
      gross = n * unitValue;
      basis = 'assumed_unit_value';
      break;
    }
    default: // fixed_fee, grant
      if (!validBound(a)) return { error: 'invalid' };
      gross = a;
      basis = 'flat';
  }

  const p = success / 100;
  // Common non-refundable costs counted strictly ONCE
  const costs = upfront + fees;
  // Accepted outcome: receive gross payout (refundable bond is returned, not double-counted as income)
  const acceptedOutcome = gross;
  // Rejected outcome: 0 if bond is refundable on reject, or -bond if forfeited on reject
  const rejectedOutcome = bondForfeitedOnReject ? -bond : 0;
  const expectedGross = p * gross;
  const expectedBondLoss = (1 - p) * (bondForfeitedOnReject ? bond : 0);
  const expectedOutcome = p * acceptedOutcome + (1 - p) * rejectedOutcome;
  const net = expectedOutcome - costs;
  const bestCaseNet = acceptedOutcome - costs;
  const worstCaseNet = rejectedOutcome - costs;
  const capitalTiedUp = upfront + fees + bond;
  const timeCost = hours * tv;
  const netAfterTime = net - timeCost;
  const netPerHour = hours > 0 ? net / hours : null;
  const denom = acceptedOutcome - rejectedOutcome;
  const rawBreakEven = denom > 0 ? ((costs + timeCost - rejectedOutcome) / denom) * 100 : null;
  const breakEvenPct = rawBreakEven != null && Number.isFinite(rawBreakEven) ? Math.max(0, rawBreakEven) : null;
  const breakEvenReachable = breakEvenPct != null && breakEvenPct <= 100;

  return {
    asset, basis, gross, expectedGross, costs, bond, bondForfeitedOnReject,
    expectedBondLoss, capitalTiedUp, net, bestCaseNet, worstCaseNet,
    netPerHour, hourlyUndefined: hours === 0,
    timeCost, netAfterTime, breakEvenPct, breakEvenReachable, success
  };
}

// ---------- Agent Profit Lab ----------
export function calcAgentProfit(i) {
  const asset = ASSETS.includes(i.asset) ? i.asset : 'USDC';
  const price = num(i.pricePerJob);
  const jobs = num(i.jobsPerMonth);
  const apiCost = num(i.apiCostPerJob);
  const hosting = num(i.hostingPerMonth);
  const gas = optNum(i.gasFeePerJob);
  const platformPct = optNum(i.platformFeePct);
  const failPct = optNum(i.failRatePct);
  const setup = optNum(i.fixedSetupCost);

  if (![price, jobs, apiCost, hosting, gas, platformPct, failPct, setup].every(validBound)) return { error: 'invalid' };
  if (platformPct > 100 || failPct >= 100) return { error: 'invalid' };

  const successRate = 1 - failPct / 100;
  const effectivePaidJobs = jobs * successRate;
  const failedJobs = jobs - effectivePaidJobs;
  const assumedGrossRevenue = effectivePaidJobs * price;
  const platformFees = assumedGrossRevenue * (platformPct / 100);
  const apiAndGasAllJobs = jobs * (apiCost + gas);
  const wastedFailedCost = failedJobs * (apiCost + gas);
  const totalMonthlyCost = apiAndGasAllJobs + platformFees + hosting;
  const estimatedNetProfit = assumedGrossRevenue - totalMonthlyCost;
  const marginPct = assumedGrossRevenue > 0 ? (estimatedNetProfit / assumedGrossRevenue) * 100 : null;
  const unitContribution = successRate * price * (1 - platformPct / 100) - (apiCost + gas);
  const breakEvenJobs = unitContribution > 0 ? Math.ceil(hosting / unitContribution) : null;
  const paybackMonths = setup > 0 && estimatedNetProfit > 0 ? setup / estimatedNetProfit : (setup === 0 ? 0 : null);
  return {
    asset, effectivePaidJobs, failedJobs, assumedGrossRevenue, platformFees,
    wastedFailedCost, totalMonthlyCost, estimatedNetProfit, marginPct,
    unitContribution, breakEvenJobs, paybackMonths, unitUnprofitable: unitContribution <= 0
  };
}

// ---------- Educational x402 Protocol Pricing Sandbox (zero external probing) ----------
export function calcX402Scenario(i) {
  const pricePerCall = num(i.pricePerCall);
  const callsPerMonth = num(i.callsPerMonth);
  const facilitatorFeePct = optNum(i.facilitatorFeePct);
  const computePerCall = optNum(i.computePerCall);
  const monthlyHosting = optNum(i.monthlyHosting);
  const failPct = optNum(i.failRatePct);
  if (![pricePerCall, callsPerMonth, facilitatorFeePct, computePerCall, monthlyHosting, failPct].every(validBound)) {
    return { error: 'invalid' };
  }
  if (facilitatorFeePct > 100 || failPct >= 100) return { error: 'invalid' };
  const settledCalls = callsPerMonth * (1 - failPct / 100);
  const grossUsdc = settledCalls * pricePerCall;
  const facilitatorFees = grossUsdc * (facilitatorFeePct / 100);
  const infraCost = callsPerMonth * computePerCall + monthlyHosting;
  const netUsdc = grossUsdc - facilitatorFees - infraCost;
  const unitNet = (1 - failPct / 100) * pricePerCall * (1 - facilitatorFeePct / 100) - computePerCall;
  const breakEvenCalls = unitNet > 0 ? Math.ceil(monthlyHosting / unitNet) : null;
  return {
    asset: 'USDC', settledCalls, grossUsdc, facilitatorFees, infraCost, netUsdc, unitNet,
    breakEvenCalls, unitUnprofitable: unitNet <= 0
  };
}

// ---------- Manual AgentCompare Quotes (group strictly by unit + asset) ----------
export function summarizeManualQuotes(quotes) {
  const groups = new Map();
  for (const q of (quotes || [])) {
    if (!q || typeof q !== 'object') continue;
    const price = Number(q.price);
    if (!validBound(price)) continue;
    const asset = ASSETS.includes(q.asset) ? q.asset : 'USDC';
    const unit = String(q.unit || 'per_call').slice(0, 30);
    const key = `${unit}::${asset}`;
    if (!groups.has(key)) groups.set(key, { unit, asset, prices: [] });
    groups.get(key).prices.push(price);
  }
  const out = [];
  for (const g of groups.values()) {
    g.prices.sort((a, b) => a - b);
    out.push({
      unit: g.unit,
      asset: g.asset,
      count: g.prices.length,
      min: g.prices[0],
      median: median(g.prices),
      max: g.prices[g.prices.length - 1]
    });
  }
  return out;
}

export function validateLogEntry(entry) {
  const h = Number(entry.hours), e = Number(entry.expenses), p = Number(entry.payout);
  if (![h, e, p].every(validBound)) return { error: 'invalid' };
  return { hours: h, expenses: e, payout: p };
}

export function daysUntil(iso, now = Date.now()) {
  if (!iso) return null;
  const t = Date.parse(iso);
  return Number.isFinite(t) ? (t - now) / 864e5 : null;
}

// ---------- filtering / sorting ----------
export const DEFAULT_FILTERS = { type: 'all', cat: 'all', q: '', zeroCapital: false, beginner: false, noFollowers: false, noKyc: false, usdc: false, model: 'all', sort: 'relevance' };

export function filterOpps(opps, f, lang = 'en') {
  const q = (f.q || '').trim().toLocaleLowerCase(lang === 'tr' ? 'tr-TR' : 'en-US');
  return opps.filter((o) => {
    if (f.type === 'routes' && o.kind !== 'route') return false;
    if (f.type === 'private' && o.kind !== 'private') return false;
    if (f.cat !== 'all' && o.category !== f.cat) return false;
    if (f.model !== 'all' && o.rewardModel !== f.model) return false;
    if (f.zeroCapital && o.capitalRequired !== 0) return false;
    if (f.beginner && o.beginnerFriendly !== true) return false;
    if (f.noFollowers && o.followerReq !== false) return false;
    if (f.noKyc && o.kycRequired !== false) return false;
    if (f.usdc && !/usdc/i.test(o.currency || '') && !/usdc/i.test(o.rewardLabel || '')) return false;
    if (q) {
      const hay = [o.title, o.title_tr, o.project, o.platform, o.desc, o.desc_tr, (o.skills || []).join(' '), o.regions, o.category].join(' ').toLocaleLowerCase(lang === 'tr' ? 'tr-TR' : 'en-US');
      if (!q.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  });
}

export function sortOpps(list, sort, lang = 'en') {
  const a = [...list];
  const dl = (o) => (o.deadline ? Date.parse(o.deadline) : Infinity);
  const rank = (o) => (o.kind === 'private' ? 0 : 1) + (o.status === 'closed' ? 2 : 0);
  if (sort === 'deadline') a.sort((x, y) => dl(x) - dl(y) || x.id.localeCompare(y.id));
  else if (sort === 'name') a.sort((x, y) => x.title.localeCompare(y.title, lang));
  else if (sort === 'reviewed') a.sort((x, y) => (y.reviewedAt || '').localeCompare(x.reviewedAt || '') || x.id.localeCompare(y.id));
  else a.sort((x, y) => rank(x) - rank(y) || x.title.localeCompare(y.title, lang));
  return a;
}

// ---------- transparent, deterministic match (no demographic profiling) ----------
export function matchOpportunity(o, p) {
  const matched = [], unmatched = [], blockers = [], unknown = [];
  const skills = (p.skills || []).map((s) => s.toLowerCase());
  if (skills.length) {
    if ((o.skills || []).length) {
      const hit = o.skills.filter((s) => skills.some((u) => s.toLowerCase().includes(u) || u.includes(s.toLowerCase())));
      (hit.length ? matched : unmatched).push({ key: 'skills', detail: hit.length ? hit.join(', ') : o.skills.join(', ') });
    } else unknown.push({ key: 'skills' });
  }
  if (p.capital != null && p.capital !== '') {
    if (o.capitalRequired == null) unknown.push({ key: 'capital' });
    else if (o.capitalRequired <= Number(p.capital)) matched.push({ key: 'capital', detail: String(o.capitalRequired) });
    else { unmatched.push({ key: 'capital', detail: String(o.capitalRequired) }); blockers.push('capital'); }
  }
  if (p.kycOk === false) {
    if (o.kycRequired == null) unknown.push({ key: 'kyc' });
    else if (o.kycRequired) { unmatched.push({ key: 'kyc' }); blockers.push('kyc'); }
    else matched.push({ key: 'kyc' });
  }
  if (p.audience != null && p.audience !== '') {
    if (o.followerReq == null) unknown.push({ key: 'audience' });
    else if (o.followerReq && Number(p.audience) < 1000) { unmatched.push({ key: 'audience' }); blockers.push('audience'); }
    else matched.push({ key: 'audience' });
  }
  if (p.level) {
    if (o.beginnerFriendly == null) unknown.push({ key: 'level' });
    else if (o.beginnerFriendly === false && p.level === 'beginner') { unmatched.push({ key: 'level' }); blockers.push('level'); }
    else matched.push({ key: 'level' });
  }
  const evaluated = matched.length + unmatched.length;
  const score = evaluated >= 2 ? { matched: matched.length, of: evaluated } : null;
  return { matched, unmatched, unknown, blockers, evaluated, score };
}

export function rankMatches(opps, p) {
  return opps.filter((o) => o.status !== 'closed').map((o) => ({ o, m: matchOpportunity(o, p) }))
    .sort((a, b) => (a.m.blockers.length - b.m.blockers.length) || ((b.m.score ? b.m.score.matched / b.m.score.of : -1) - (a.m.score ? a.m.score.matched / a.m.score.of : -1)) || a.o.id.localeCompare(b.o.id));
}

// ---------- workspace storage & safe V2->V3 migration ----------
export const WS_KEY = 'earnerer_base_v3';
const LEGACY_V2_KEY = 'eb_workspace_v2';
const V1_MAP = {
  katalyst: 'route-kaito-katalyst', select: 'route-kaito-select', partner: 'route-kaito-partner',
  virtuals: 'route-virtuals-acp-provider', basebounty: 'route-basebounty-route', basefund: 'route-base-funding',
  batches: 'route-base-batches', x402: 'route-x402-publish', bankr: 'route-bankr-agents',
  publish: 'route-paragraph', talent: 'route-talent-protocol', 'basefund-direct': 'route-base-ecosystem-fund',
  'founders-fuel': 'route-founders-fuel'
};

export function emptyWorkspace() {
  return { v: 3, lang: null, saved: {}, privateOpps: [], manualQuotes: [], log: [], presets: [], profile: {}, lastVisit: null, prevVisit: null };
}

function sanitizeSavedMap(rawSaved) {
  const clean = {};
  if (!rawSaved || typeof rawSaved !== 'object' || Array.isArray(rawSaved)) return clean;
  for (const [k, v] of Object.entries(rawSaved)) {
    if (FORBIDDEN_KEYS.has(k) || typeof k !== 'string' || !v || typeof v !== 'object') continue;
    const isRouteOrPrivate = k.startsWith('route-') || k.startsWith('priv-');
    const st = STATUSES.includes(v.status) ? v.status : 'saved';
    // Strip any restricted third-party title/url on legacy non-route IDs; preserve user's own notes, status, deadline!
    clean[k] = {
      savedAt: typeof v.savedAt === 'string' ? v.savedAt.slice(0, 40) : null,
      status: st,
      notes: typeof v.notes === 'string' ? v.notes.slice(0, 600) : '',
      myDeadline: typeof v.myDeadline === 'string' ? v.myDeadline.slice(0, 20) : null,
      title: isRouteOrPrivate && typeof v.title === 'string' ? v.title.slice(0, 140) : null,
      url: isRouteOrPrivate ? safeUrl(v.url) : null,
      unavailableLegacy: !isRouteOrPrivate || Boolean(v.unavailableLegacy),
    };
  }
  return clean;
}

export function sanitizePrivateOpp(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const title = String(raw.title || '').trim().slice(0, 140);
  if (!title) return null;
  const id = typeof raw.id === 'string' && raw.id.startsWith('priv-') ? raw.id.slice(0, 60) : `priv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const cap = raw.capitalRequired === '' || raw.capitalRequired == null ? null : Number(raw.capitalRequired);
  return {
    id,
    kind: 'private',
    rightsState: 'USER_LOCAL',
    title,
    project: String(raw.project || 'Personal').trim().slice(0, 80) || 'Personal',
    platform: String(raw.platform || 'Private note').trim().slice(0, 60) || 'Private note',
    category: String(raw.category || 'bounties'),
    rewardModel: REWARD_MODELS.includes(raw.rewardModel) ? raw.rewardModel : 'fixed_fee',
    rewardLabel: String(raw.rewardLabel || '').trim().slice(0, 80) || null,
    currency: ASSETS.includes(raw.currency) ? raw.currency : 'USDC',
    desc: String(raw.desc || '').trim().slice(0, 420),
    requirements: String(raw.requirements || '').trim().slice(0, 420) || null,
    deadline: typeof raw.deadline === 'string' && /^\d{4}-\d{2}-\d{2}/.test(raw.deadline) ? raw.deadline.slice(0, 10) : null,
    capitalRequired: cap != null && validBound(cap) ? cap : null,
    kycRequired: typeof raw.kycRequired === 'boolean' ? raw.kycRequired : null,
    beginnerFriendly: typeof raw.beginnerFriendly === 'boolean' ? raw.beginnerFriendly : null,
    followerReq: typeof raw.followerReq === 'boolean' ? raw.followerReq : null,
    skills: Array.isArray(raw.skills) ? raw.skills.map((s) => String(s).trim().slice(0, 30)).filter(Boolean).slice(0, 8) : [],
    regions: String(raw.regions || 'User-entered').slice(0, 80),
    url: safeUrl(raw.url),
    status: raw.status === 'closed' ? 'closed' : 'route',
    reviewedAt: typeof raw.reviewedAt === 'string' ? raw.reviewedAt.slice(0, 20) : new Date().toISOString().slice(0, 10),
  };
}

export function sanitizeManualQuote(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const service = String(raw.service || '').trim().slice(0, 80);
  const price = Number(raw.price);
  if (!service || !validBound(price)) return null;
  return {
    id: typeof raw.id === 'string' && raw.id.startsWith('mq-') ? raw.id.slice(0, 40) : `mq-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    service,
    provider: String(raw.provider || '').trim().slice(0, 60),
    price,
    asset: ASSETS.includes(raw.asset) ? raw.asset : 'USDC',
    unit: String(raw.unit || 'per_call').trim().slice(0, 30) || 'per_call',
    paymentMethod: String(raw.paymentMethod || 'x402 / Base').trim().slice(0, 40),
    feePolicy: String(raw.feePolicy || '').trim().slice(0, 80),
    observedDate: typeof raw.observedDate === 'string' ? raw.observedDate.slice(0, 20) : new Date().toISOString().slice(0, 10),
    url: safeUrl(raw.url),
  };
}

function sanitizeProfile(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  return {
    skills: Array.isArray(raw.skills) ? raw.skills.map((s) => String(s).slice(0, 30)).slice(0, 12) : [],
    capital: raw.capital === '' || raw.capital == null ? '' : (validBound(Number(raw.capital)) ? Number(raw.capital) : ''),
    audience: raw.audience === '' || raw.audience == null ? '' : (validBound(Number(raw.audience)) ? Number(raw.audience) : ''),
    level: ['beginner', 'intermediate', 'advanced'].includes(raw.level) ? raw.level : '',
    kycOk: typeof raw.kycOk === 'boolean' ? raw.kycOk : true,
  };
}

function sanitizeLogs(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const r of raw.slice(-200)) {
    if (!r || typeof r !== 'object') continue;
    const chk = validateLogEntry(r);
    if (chk.error) continue;
    out.push({
      at: typeof r.at === 'string' ? r.at.slice(0, 30) : new Date().toISOString(),
      opp: String(r.opp || '').trim().slice(0, 120),
      hours: chk.hours,
      expenses: chk.expenses,
      payout: chk.payout,
      asset: ASSETS.includes(r.asset) ? r.asset : 'USDC',
    });
  }
  return out;
}

export function loadWorkspace(read) {
  let raw = null;
  try { raw = JSON.parse(read(WS_KEY)); } catch { raw = null; }
  if (raw && typeof raw === 'object' && raw.v === 3) {
    return {
      ...emptyWorkspace(),
      lang: raw.lang === 'tr' || raw.lang === 'en' ? raw.lang : null,
      saved: sanitizeSavedMap(raw.saved),
      privateOpps: Array.isArray(raw.privateOpps) ? raw.privateOpps.map(sanitizePrivateOpp).filter(Boolean) : [],
      manualQuotes: Array.isArray(raw.manualQuotes) ? raw.manualQuotes.map(sanitizeManualQuote).filter(Boolean) : [],
      log: sanitizeLogs(raw.log),
      presets: Array.isArray(raw.presets) ? raw.presets.slice(0, 20) : [],
      profile: sanitizeProfile(raw.profile),
      lastVisit: typeof raw.lastVisit === 'string' ? raw.lastVisit : null,
      prevVisit: typeof raw.prevVisit === 'string' ? raw.prevVisit : null,
    };
  }
  // Safe migration from V2 workspace (strips any restricted third-party fields; preserves all user notes/statuses/logs)
  let v2 = null;
  try { v2 = JSON.parse(read(LEGACY_V2_KEY)); } catch { v2 = null; }
  if (v2 && typeof v2 === 'object' && v2.v === 2) {
    return {
      ...emptyWorkspace(),
      lang: v2.lang === 'tr' || v2.lang === 'en' ? v2.lang : null,
      saved: sanitizeSavedMap(v2.saved),
      log: sanitizeLogs(v2.log),
      presets: Array.isArray(v2.presets) ? v2.presets.slice(0, 20) : [],
      profile: sanitizeProfile(v2.profile),
      lastVisit: typeof v2.lastVisit === 'string' ? v2.lastVisit : null,
      prevVisit: typeof v2.prevVisit === 'string' ? v2.prevVisit : null,
    };
  }
  // Legacy V1 upgrade
  const w = emptyWorkspace();
  try {
    const ids = JSON.parse(read('eb-saved'));
    if (Array.isArray(ids)) {
      for (const id of ids) {
        if (typeof id === 'string') {
          const mapped = V1_MAP[id] || id;
          w.saved[mapped] = { savedAt: null, status: 'saved', notes: '', myDeadline: null, title: null, url: null, unavailableLegacy: !mapped.startsWith('route-') };
        }
      }
    }
  } catch { /* ignore */ }
  try { const l = read('eb-lang'); if (l === 'tr' || l === 'en') w.lang = l; } catch { /* ignore */ }
  return w;
}

export function saveWorkspaceDetailed(write, w) {
  try {
    write(WS_KEY, JSON.stringify(w));
    return { ok: true, quota: false };
  } catch (err) {
    const quota = Boolean(err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014));
    return { ok: false, quota };
  }
}

export function importWorkspace(text) {
  const raw = JSON.parse(text, (k, v) => (FORBIDDEN_KEYS.has(k) ? undefined : v));
  if (!raw || typeof raw !== 'object' || (raw.v !== 3 && raw.v !== 2) || typeof raw.saved !== 'object') {
    throw new Error('Not a valid EarnErer workspace export');
  }
  return {
    ...emptyWorkspace(),
    lang: raw.lang === 'tr' || raw.lang === 'en' ? raw.lang : null,
    saved: sanitizeSavedMap(raw.saved),
    privateOpps: Array.isArray(raw.privateOpps) ? raw.privateOpps.map(sanitizePrivateOpp).filter(Boolean) : [],
    manualQuotes: Array.isArray(raw.manualQuotes) ? raw.manualQuotes.map(sanitizeManualQuote).filter(Boolean) : [],
    log: sanitizeLogs(raw.log),
    presets: Array.isArray(raw.presets) ? raw.presets.slice(0, 20) : [],
    profile: sanitizeProfile(raw.profile),
  };
}

// ---------- exports ----------
// Formula injection neutralization applies ONLY to text cells; finite numbers and strict negative numeric strings stay unquoted numeric.
const PLAIN_NEG_NUMERIC_RE = /^-\d+(?:\.\d+)?$/;
const csvCell = (v) => {
  if (v == null) return '';
  if (typeof v === 'number') return Number.isFinite(v) ? String(v) : '';
  let s = String(v);
  if (PLAIN_NEG_NUMERIC_RE.test(s)) return s;
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
export function buildCSV(rows, cols) {
  return [cols.join(','), ...rows.map((r) => cols.map((c) => csvCell(r[c])).join(','))].join('\r\n') + '\r\n';
}

const icsEsc = (s) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
function fold(line) {
  const out = []; let l = line;
  while (l.length > 73) { out.push(l.slice(0, 73)); l = ' ' + l.slice(73); }
  out.push(l); return out.join('\r\n');
}
const icsDate = (iso) => iso.replace(/[-:]/g, '').replace(/\.\d+/, '').replace(/Z?$/, 'Z');
export function buildICS(events, nowIso) {
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//EarnErer//Base Deadlines//EN', 'CALSCALE:GREGORIAN'];
  for (const e of events) {
    if (!e.date || !Number.isFinite(Date.parse(e.date))) continue;
    const start = new Date(Date.parse(e.date));
    const iso = start.toISOString().replace(/\.\d+Z$/, 'Z');
    lines.push('BEGIN:VEVENT', `UID:${icsEsc(e.id)}@earnerer`, `DTSTAMP:${icsDate(nowIso)}`, `DTSTART:${icsDate(iso)}`,
      `DTEND:${icsDate(new Date(start.getTime() + 36e5).toISOString().replace(/\.\d+Z$/, 'Z'))}`, fold(`SUMMARY:${icsEsc(e.title)}`));
    if (e.url) lines.push(fold(`URL:${e.url}`));
    lines.push('END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

export function formatAsset(n, asset = 'USDC', lang = 'en', compact = false) {
  if (n == null || !Number.isFinite(n)) return '—';
  const loc = lang === 'tr' ? 'tr-TR' : 'en-US';
  if (asset === 'USD') {
    return new Intl.NumberFormat(loc, {
      style: 'currency', currency: 'USD',
      notation: compact && Math.abs(n) >= 10000 ? 'compact' : 'standard',
      maximumFractionDigits: Math.abs(n) < 100 ? 2 : 0
    }).format(n);
  }
  const f = new Intl.NumberFormat(loc, {
    notation: compact && Math.abs(n) >= 10000 ? 'compact' : 'standard',
    maximumFractionDigits: asset === 'ETH' ? 4 : (Math.abs(n) < 100 ? 2 : 0)
  }).format(n);
  return `${f} ${asset}`;
}

export function formatInt(n, lang = 'en') {
  if (n == null || !Number.isFinite(n)) return '—';
  return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US').format(Math.round(n));
}
