// EarnErer V4 — Pure, DOM-free deterministic mathematical engines for the Decision Lab.
// Zero external network calls, zero third-party APIs, zero financial advice.
// Cross-verified against independent 60-digit Decimal arithmetic in scripts/reproduce.py.
import { buildCSV } from './logic.js';

export const DECISION_LAB_STORAGE_KEY = 'earnerer_v4_decision_lab';
export const MAX_LAB_FINITE = 1e15;
export const POOL_EXPANSION_MULTIPLIERS = [1, 1.25, 1.5, 2, 3];
export const DILUTION_TVL_INFLOW_PCTS = [0, 25, 50, 100];
export const DILUTION_PRICE_STRESS_PCTS = [-50, -25, 0, 25];
export const UNLOCK_SELL_THROUGH_PCTS = [25, 50, 100];
export const UNLOCK_BUYBACK_SCENARIOS = [
  { key: 'bear', factor: 0.5 },
  { key: 'base', factor: 1.0 },
  { key: 'bull', factor: 1.25 },
];

export const DEFAULT_AIRDROP_INPUT = {
  scenarioLabel: 'SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS',
  mode: 'tvl',
  fdvBear: 50000000,
  fdvBase: 150000000,
  fdvBull: 400000000,
  communitySharePct: 5,
  totalPoolTvl: 50000000,
  userCapital: 10000,
  totalPoints: 100000000,
  userPoints: 20000,
  durationDays: 90,
  frictionUsd: 25,
  oppCostAprPct: 4.5,
};

export const DEFAULT_DILUTION_INPUT = {
  scenarioLabel: 'SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS',
  currentPoolTvl: 2000000,
  organicBaseAprPct: 3.5,
  dailyIncentiveBudgetUsd: 1500,
  userDepositUsd: 250000,
  holdingDays: 30,
  frictionPct: 0.4,
  priceStressPcts: [-50, -25, 0, 25],
};

export const DEFAULT_UNLOCK_INPUT = {
  scenarioLabel: 'SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS',
  circulatingSupply: 200000000,
  totalSupply: 1000000000,
  referencePriceUsd: 1.5,
  periodDays: 90,
  unlockTokens: 30000000,
  buybackBudgetUsd: 12000000,
  sellThroughPcts: [25, 50, 100],
};

const toNum = (v) => (v === '' || v == null || typeof v === 'boolean' ? NaN : Number(v));

function checkNonNegBounds(values) {
  for (const v of values) {
    if (!Number.isFinite(v) || Math.abs(v) > MAX_LAB_FINITE) return 'invalid_number';
    if (v < 0) return 'negative_input';
  }
  return null;
}

// ============================================================================
// MODULE 1: Points & Airdrop EV Stress Tester
// ============================================================================
export function calcAirdropEV(raw = {}) {
  const mode = raw.mode === 'points' ? 'points' : raw.mode === 'tvl' ? 'tvl' : null;
  const fail = (errorCode) => ({
    valid: false,
    errorCode,
    mode: mode || 'tvl',
    userShareFraction: null,
    userSharePct: null,
    distFraction: null,
    oppCostUsd: null,
    frictionUsd: null,
    totalDragUsd: null,
    breakEvenFdv: null,
    scenarios: null,
    sensitivity: [],
  });
  if (!mode) return fail('invalid_mode');

  const fdvBear = toNum(raw.fdvBear);
  const fdvBase = toNum(raw.fdvBase);
  const fdvBull = toNum(raw.fdvBull);
  const communitySharePct = toNum(raw.communitySharePct);
  const userCapital = toNum(raw.userCapital);
  const durationDays = toNum(raw.durationDays);
  const frictionUsd = toNum(raw.frictionUsd);
  const oppCostAprPct = toNum(raw.oppCostAprPct);
  const totalPool = mode === 'tvl' ? toNum(raw.totalPoolTvl) : toNum(raw.totalPoints);
  const userAmount = mode === 'tvl' ? userCapital : toNum(raw.userPoints);

  const boundErr = checkNonNegBounds([
    fdvBear, fdvBase, fdvBull, communitySharePct, userCapital,
    durationDays, frictionUsd, oppCostAprPct, totalPool, userAmount,
  ]);
  if (boundErr) return fail(boundErr);
  if (communitySharePct > 100) return fail('share_pct_gt_100');
  if (durationDays <= 0 || durationDays > 36500) return fail('invalid_duration');
  if (totalPool <= 0) return fail(mode === 'tvl' ? 'zero_pool_tvl' : 'zero_total_points');
  if (userAmount > totalPool) return fail(mode === 'tvl' ? 'user_exceeds_pool' : 'user_exceeds_points');

  const userShareFraction = userAmount / totalPool;
  const userSharePct = userShareFraction * 100;
  const distFraction = communitySharePct / 100;
  const oppCostUsd = userCapital * (oppCostAprPct / 100) * (durationDays / 365);
  const totalDragUsd = oppCostUsd + frictionUsd;
  const effectiveShare = distFraction * userShareFraction;
  const breakEvenFdv = effectiveShare > 0 ? totalDragUsd / effectiveShare : null;

  const evalScenario = (fdv) => {
    const grossUsd = fdv * effectiveShare;
    const netAfterFrictionUsd = grossUsd - frictionUsd;
    const netVsOppCostUsd = grossUsd - totalDragUsd;
    const periodReturnPct = userCapital > 0 ? (netAfterFrictionUsd / userCapital) * 100 : null;
    const annualizedReturnPct = userCapital > 0 ? (netAfterFrictionUsd / userCapital) * (365 / durationDays) * 100 : null;
    return { fdv, grossUsd, netAfterFrictionUsd, netVsOppCostUsd, periodReturnPct, annualizedReturnPct };
  };

  const scenarios = {
    bear: evalScenario(fdvBear),
    base: evalScenario(fdvBase),
    bull: evalScenario(fdvBull),
  };

  const sensitivity = POOL_EXPANSION_MULTIPLIERS.map((poolMultiplier) => {
    const adjustedPool = totalPool * poolMultiplier;
    const adjShareFrac = userAmount / adjustedPool;
    const adjEff = distFraction * adjShareFrac;
    const cell = (fdv) => {
      const grossUsd = fdv * adjEff;
      return {
        fdv,
        grossUsd,
        netAfterFrictionUsd: grossUsd - frictionUsd,
        netVsOppCostUsd: grossUsd - totalDragUsd,
      };
    };
    return {
      poolMultiplier,
      adjustedPool,
      adjustedSharePct: adjShareFrac * 100,
      bear: cell(fdvBear),
      base: cell(fdvBase),
      bull: cell(fdvBull),
    };
  });

  return {
    valid: true,
    errorCode: null,
    mode,
    userShareFraction,
    userSharePct,
    distFraction,
    oppCostUsd,
    frictionUsd,
    totalDragUsd,
    breakEvenFdv,
    scenarios,
    sensitivity,
  };
}

// ============================================================================
// MODULE 2: Incentive Dilution & Real Yield Decomposer
// ============================================================================
export function calcIncentiveDilution(raw = {}) {
  const fail = (errorCode) => ({
    valid: false,
    errorCode,
    annualIncentiveBudgetUsd: null,
    postEntryPoolTvl: null,
    userPoolSharePct: null,
    preEntryIncentiveAprPct: null,
    postEntryIncentiveAprPct: null,
    selfDilutionAprDropPp: null,
    selfDilutionRelativePct: null,
    preEntryTotalAprPct: null,
    postEntryTotalAprPct: null,
    organicSharePct: null,
    incentiveSharePct: null,
    organicPeriodUsd: null,
    incentivePeriodUsd: null,
    frictionUsd: null,
    grossPeriodUsd: null,
    netPeriodUsd: null,
    netPeriodReturnPct: null,
    effectiveNetAprPct: null,
    dailyOrganicUsd: null,
    dailyIncentiveUsd: null,
    dailyGrossUsd: null,
    breakEvenDays: null,
    priceScenarios: [],
    matrix: [],
  });

  const currentPoolTvl = toNum(raw.currentPoolTvl);
  const organicBaseAprPct = toNum(raw.organicBaseAprPct);
  const dailyIncentiveBudgetUsd = toNum(raw.dailyIncentiveBudgetUsd);
  const userDepositUsd = toNum(raw.userDepositUsd);
  const holdingDays = toNum(raw.holdingDays);
  const frictionPct = toNum(raw.frictionPct);
  const rawStress = Array.isArray(raw.priceStressPcts) && raw.priceStressPcts.length
    ? raw.priceStressPcts
    : DILUTION_PRICE_STRESS_PCTS;
  const priceStressPcts = rawStress.map(toNum);

  const boundErr = checkNonNegBounds([
    currentPoolTvl, organicBaseAprPct, dailyIncentiveBudgetUsd,
    userDepositUsd, holdingDays, frictionPct,
  ]);
  if (boundErr) return fail(boundErr);
  if (userDepositUsd <= 0) return fail('zero_user_deposit');
  if (holdingDays <= 0 || holdingDays > 36500) return fail('invalid_duration');
  if (frictionPct > 100) return fail('friction_gt_100');
  if (priceStressPcts.some((p) => !Number.isFinite(p) || p < -100 || p > 1000)) {
    return fail('invalid_price_stress');
  }

  const annualIncentiveBudgetUsd = dailyIncentiveBudgetUsd * 365;
  const postEntryPoolTvl = currentPoolTvl + userDepositUsd;
  const userPoolShareFraction = userDepositUsd / postEntryPoolTvl;
  const userPoolSharePct = userPoolShareFraction * 100;
  const preEntryIncentiveAprPct = currentPoolTvl > 0
    ? (annualIncentiveBudgetUsd / currentPoolTvl) * 100
    : null;
  const postEntryIncentiveAprPct = (annualIncentiveBudgetUsd / postEntryPoolTvl) * 100;
  const selfDilutionAprDropPp = preEntryIncentiveAprPct != null
    ? postEntryIncentiveAprPct - preEntryIncentiveAprPct
    : null;
  const selfDilutionRelativePct = preEntryIncentiveAprPct != null && preEntryIncentiveAprPct > 0
    ? ((postEntryIncentiveAprPct - preEntryIncentiveAprPct) / preEntryIncentiveAprPct) * 100
    : null;

  const preEntryTotalAprPct = preEntryIncentiveAprPct != null
    ? organicBaseAprPct + preEntryIncentiveAprPct
    : null;
  const postEntryTotalAprPct = organicBaseAprPct + postEntryIncentiveAprPct;
  const organicSharePct = postEntryTotalAprPct > 0
    ? (organicBaseAprPct / postEntryTotalAprPct) * 100
    : null;
  const incentiveSharePct = postEntryTotalAprPct > 0
    ? (postEntryIncentiveAprPct / postEntryTotalAprPct) * 100
    : null;

  const organicPeriodUsd = userDepositUsd * (organicBaseAprPct / 100) * (holdingDays / 365);
  const incentivePeriodUsd = userDepositUsd * (postEntryIncentiveAprPct / 100) * (holdingDays / 365);
  const frictionUsd = userDepositUsd * (frictionPct / 100);
  const grossPeriodUsd = organicPeriodUsd + incentivePeriodUsd;
  const netPeriodUsd = grossPeriodUsd - frictionUsd;
  const netPeriodReturnPct = (netPeriodUsd / userDepositUsd) * 100;
  const effectiveNetAprPct = (netPeriodUsd / userDepositUsd) * (365 / holdingDays) * 100;

  const dailyOrganicUsd = (userDepositUsd * (organicBaseAprPct / 100)) / 365;
  const dailyIncentiveUsd = dailyIncentiveBudgetUsd * userPoolShareFraction;
  const dailyGrossUsd = dailyOrganicUsd + dailyIncentiveUsd;
  const breakEvenDays = frictionUsd === 0
    ? 0
    : (dailyGrossUsd > 0 ? frictionUsd / dailyGrossUsd : null);

  const priceScenarios = priceStressPcts.map((priceStressPct) => {
    const mult = 1 + priceStressPct / 100;
    const stressedIncentiveAprPct = postEntryIncentiveAprPct * mult;
    const stressedTotalAprPct = organicBaseAprPct + stressedIncentiveAprPct;
    const stressedIncentiveUsd = incentivePeriodUsd * mult;
    const stressedNetUsd = organicPeriodUsd + stressedIncentiveUsd - frictionUsd;
    const stressedNetReturnPct = (stressedNetUsd / userDepositUsd) * 100;
    const stressedEffectiveAprPct = (stressedNetUsd / userDepositUsd) * (365 / holdingDays) * 100;
    const stressedDailyGrossUsd = dailyOrganicUsd + dailyIncentiveUsd * mult;
    const stressedBreakEvenDays = frictionUsd === 0
      ? 0
      : (stressedDailyGrossUsd > 0 ? frictionUsd / stressedDailyGrossUsd : null);
    return {
      priceStressPct,
      stressedIncentiveAprPct,
      stressedTotalAprPct,
      stressedIncentiveUsd,
      stressedNetUsd,
      stressedNetReturnPct,
      stressedEffectiveAprPct,
      stressedBreakEvenDays,
    };
  });

  const matrix = DILUTION_TVL_INFLOW_PCTS.map((extraTvlPct) => {
    const scenarioTvl = postEntryPoolTvl * (1 + extraTvlPct / 100);
    const cells = priceStressPcts.map((priceStressPct) => {
      const mult = 1 + priceStressPct / 100;
      const scenarioIncentiveAprPct = ((annualIncentiveBudgetUsd * mult) / scenarioTvl) * 100;
      const scenarioIncentiveUsd = userDepositUsd * (scenarioIncentiveAprPct / 100) * (holdingDays / 365);
      const scenarioNetUsd = organicPeriodUsd + scenarioIncentiveUsd - frictionUsd;
      const scenarioNetReturnPct = (scenarioNetUsd / userDepositUsd) * 100;
      const scenarioEffectiveAprPct = (scenarioNetUsd / userDepositUsd) * (365 / holdingDays) * 100;
      return {
        priceStressPct,
        scenarioIncentiveAprPct,
        scenarioIncentiveUsd,
        scenarioNetUsd,
        scenarioNetReturnPct,
        scenarioEffectiveAprPct,
      };
    });
    return { extraTvlPct, scenarioTvl, cells };
  });

  return {
    valid: true,
    errorCode: null,
    annualIncentiveBudgetUsd,
    postEntryPoolTvl,
    userPoolSharePct,
    preEntryIncentiveAprPct,
    postEntryIncentiveAprPct,
    selfDilutionAprDropPp,
    selfDilutionRelativePct,
    preEntryTotalAprPct,
    postEntryTotalAprPct,
    organicSharePct,
    incentiveSharePct,
    organicPeriodUsd,
    incentivePeriodUsd,
    frictionUsd,
    grossPeriodUsd,
    netPeriodUsd,
    netPeriodReturnPct,
    effectiveNetAprPct,
    dailyOrganicUsd,
    dailyIncentiveUsd,
    dailyGrossUsd,
    breakEvenDays,
    priceScenarios,
    matrix,
  };
}

// ============================================================================
// MODULE 3: Token Unlock, Emission & Buyback Reality Desk
// ============================================================================
export function calcUnlockBuyback(raw = {}) {
  const fail = (errorCode) => ({
    valid: false,
    errorCode,
    accountingBasis: 'GROSS_NOMINAL_ONLY',
    floatPct: null,
    postUnlockCirculating: null,
    postUnlockFloatPct: null,
    unlockExceedsLocked: false,
    circulatingMcapUsd: null,
    fdvUsd: null,
    circulatingDilutionPct: null,
    annualizedDilutionPct: null,
    unlockNominalUsd: null,
    grossNominalGapUsd: null,
    buybackCoveragePct: null,
    impliedBuybackTokens: null,
    matrix: [],
  });

  const circulatingSupply = toNum(raw.circulatingSupply);
  const totalSupply = toNum(raw.totalSupply);
  const referencePriceUsd = toNum(raw.referencePriceUsd);
  const periodDays = toNum(raw.periodDays);
  const unlockTokens = toNum(raw.unlockTokens);
  const buybackBudgetUsd = toNum(raw.buybackBudgetUsd);
  const rawSell = Array.isArray(raw.sellThroughPcts) && raw.sellThroughPcts.length
    ? raw.sellThroughPcts
    : UNLOCK_SELL_THROUGH_PCTS;
  const sellThroughPcts = rawSell.map(toNum);

  const boundErr = checkNonNegBounds([
    circulatingSupply, totalSupply, referencePriceUsd,
    periodDays, unlockTokens, buybackBudgetUsd,
  ]);
  if (boundErr) return fail(boundErr);
  if (circulatingSupply <= 0) return fail('zero_circulating');
  if (totalSupply <= 0) return fail('zero_total_supply');
  if (circulatingSupply > totalSupply) return fail('circulating_exceeds_total');
  if (periodDays <= 0 || periodDays > 36500) return fail('invalid_duration');
  if (sellThroughPcts.some((p) => !Number.isFinite(p) || p < 0 || p > 100)) {
    return fail('invalid_sell_through');
  }

  const floatPct = (circulatingSupply / totalSupply) * 100;
  const postUnlockCirculating = circulatingSupply + unlockTokens;
  const unlockExceedsLocked = postUnlockCirculating > totalSupply;
  const postUnlockFloatPct = (postUnlockCirculating / totalSupply) * 100;
  const circulatingMcapUsd = circulatingSupply * referencePriceUsd;
  const fdvUsd = totalSupply * referencePriceUsd;
  const circulatingDilutionPct = (unlockTokens / circulatingSupply) * 100;
  const annualizedDilutionPct = circulatingDilutionPct * (365 / periodDays);
  const unlockNominalUsd = unlockTokens * referencePriceUsd;
  const grossNominalGapUsd = buybackBudgetUsd - unlockNominalUsd;
  const buybackCoveragePct = unlockNominalUsd > 0
    ? (buybackBudgetUsd / unlockNominalUsd) * 100
    : null;
  const impliedBuybackTokens = referencePriceUsd > 0
    ? buybackBudgetUsd / referencePriceUsd
    : null;

  const matrix = sellThroughPcts.map((sellThroughPct) => {
    const stressedSellTokens = unlockTokens * (sellThroughPct / 100);
    const stressedSellUsd = unlockNominalUsd * (sellThroughPct / 100);
    const scenarios = {};
    for (const sc of UNLOCK_BUYBACK_SCENARIOS) {
      const effectiveBuybackUsd = buybackBudgetUsd * sc.factor;
      const netNominalBalanceUsd = effectiveBuybackUsd - stressedSellUsd;
      const coveragePct = stressedSellUsd > 0 ? (effectiveBuybackUsd / stressedSellUsd) * 100 : null;
      const pressurePctOfCircMcap = circulatingMcapUsd > 0
        ? (netNominalBalanceUsd / circulatingMcapUsd) * 100
        : null;
      scenarios[sc.key] = {
        buybackFactor: sc.factor,
        effectiveBuybackUsd,
        netNominalBalanceUsd,
        coveragePct,
        pressurePctOfCircMcap,
      };
    }
    return {
      sellThroughPct,
      stressedSellTokens,
      stressedSellUsd,
      bear: scenarios.bear,
      base: scenarios.base,
      bull: scenarios.bull,
    };
  });

  return {
    valid: true,
    errorCode: null,
    accountingBasis: 'GROSS_NOMINAL_ONLY',
    floatPct,
    postUnlockCirculating,
    postUnlockFloatPct,
    unlockExceedsLocked,
    circulatingMcapUsd,
    fdvUsd,
    circulatingDilutionPct,
    annualizedDilutionPct,
    unlockNominalUsd,
    grossNominalGapUsd,
    buybackCoveragePct,
    impliedBuybackTokens,
    matrix,
  };
}

// ============================================================================
// Isolated LocalStorage State (strictly `earnerer_v4_decision_lab` — never touches sibling apps or wipes shared storage)
// ============================================================================
const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

export function defaultDecisionLabState() {
  return {
    v: 4,
    airdrop: { ...DEFAULT_AIRDROP_INPUT },
    dilution: { ...DEFAULT_DILUTION_INPUT, priceStressPcts: [...DILUTION_PRICE_STRESS_PCTS] },
    unlock: { ...DEFAULT_UNLOCK_INPUT, sellThroughPcts: [...UNLOCK_SELL_THROUGH_PCTS] },
  };
}

function mergeSafePatch(baseObj, rawPatch) {
  if (!rawPatch || typeof rawPatch !== 'object' || Array.isArray(rawPatch)) return { ...baseObj };
  const out = { ...baseObj };
  for (const [k, v] of Object.entries(rawPatch)) {
    if (FORBIDDEN_KEYS.has(k) || !Object.prototype.hasOwnProperty.call(baseObj, k)) continue;
    if (typeof baseObj[k] === 'string') {
      if (typeof v === 'string') out[k] = v.slice(0, 120);
    } else if (typeof baseObj[k] === 'number') {
      const n = Number(v);
      if (Number.isFinite(n) && n >= 0 && n <= MAX_LAB_FINITE) out[k] = n;
    } else if (Array.isArray(baseObj[k]) && Array.isArray(v)) {
      const nums = v.map(Number).filter((n) => Number.isFinite(n));
      if (nums.length) out[k] = nums.slice(0, 6);
    }
  }
  return out;
}

export function loadDecisionLabState(read) {
  const def = defaultDecisionLabState();
  let raw = null;
  try {
    raw = JSON.parse(read(DECISION_LAB_STORAGE_KEY), (k, v) => (FORBIDDEN_KEYS.has(k) ? undefined : v));
  } catch {
    raw = null;
  }
  if (!raw || typeof raw !== 'object' || raw.v !== 4) return def;
  const airdrop = mergeSafePatch(def.airdrop, raw.airdrop);
  if (airdrop.mode !== 'tvl' && airdrop.mode !== 'points') airdrop.mode = 'tvl';
  return {
    v: 4,
    airdrop,
    dilution: mergeSafePatch(def.dilution, raw.dilution),
    unlock: mergeSafePatch(def.unlock, raw.unlock),
  };
}

export function saveDecisionLabState(write, state) {
  try {
    write(DECISION_LAB_STORAGE_KEY, JSON.stringify({
      v: 4,
      airdrop: state.airdrop,
      dilution: state.dilution,
      unlock: state.unlock,
    }));
    return { ok: true, quota: false };
  } catch (err) {
    const quota = Boolean(err && (err.name === 'QuotaExceededError' || err.code === 22 || err.code === 1014));
    return { ok: false, quota };
  }
}

// ============================================================================
// Decision Brief Exports: JSON, Markdown, and Numeric-Preserving Safe CSV
// ============================================================================
const r2 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 100) / 100);
const r4 = (v) => (v == null || !Number.isFinite(v) ? null : Math.round(v * 10000) / 10000);
const fmtNum = (v, d = 2) => (v == null || !Number.isFinite(v) ? 'N/A' : Number(v).toFixed(d));

export function buildDecisionBriefJson(moduleKey, input, result, opts = {}) {
  const lang = opts.lang === 'tr' ? 'tr' : 'en';
  const generatedAt = opts.generatedAt || new Date().toISOString();
  return {
    schemaVersion: '4.0.0',
    product: 'EarnErer V4 — On-Chain Economics & Incentive Decision Lab',
    module: moduleKey,
    generatedAt,
    language: lang,
    syntheticNotice: lang === 'tr'
      ? 'SENTETİK ÖRNEK — KENDİ VARSAYIMLARINIZI GİRİN. Tüm çıktılar yalnızca kullanıcı girdilerine dayanan deterministik matematiktir.'
      : 'SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS. All outputs are deterministic math strictly derived from user inputs.',
    disclaimer: lang === 'tr'
      ? 'Yatırım tavsiyesi değildir. Token çıkışı, FDV, getiri veya geri alım gerçekleşmesi garanti edilmez.'
      : 'Not financial advice. No token launch, FDV, yield, or buyback execution is guaranteed.',
    license: {
      code: 'MIT (EarnErer)',
      baseChainData: 'growthepie CC BY 4.0 (separate live Base pulse)',
    },
    inputs: input,
    outputs: result,
  };
}

export function buildDecisionBriefMarkdown(moduleKey, input, result, opts = {}) {
  const tr = opts.lang === 'tr';
  const generatedAt = opts.generatedAt || new Date().toISOString();
  const titleMap = {
    airdrop: tr ? 'Puan & Airdrop Beklenen Değer Stres Testi' : 'Points & Airdrop EV Stress Tester',
    dilution: tr ? 'Teşvik Doygunluğu & Gerçek Getiri Ayrıştırıcısı' : 'Incentive Dilution & Real Yield Decomposer',
    unlock: tr ? 'Kilit Açılımı, Emisyon & Geri Alım Gerçeklik Masası' : 'Token Unlock, Emission & Buyback Reality Desk',
  };
  const lines = [
    `# EarnErer V4 Decision Brief — ${titleMap[moduleKey] || moduleKey}`,
    '',
    `> **${tr ? 'SENTETİK ÖRNEK — KENDİ VARSAYIMLARINIZI GİRİN' : 'SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS'}**`,
    `> **${tr ? 'Yatırım tavsiyesi değildir.' : 'Not financial advice.'}** ${tr ? 'Yerel deterministik senaryo matematiğidir; garanti veya fiyat tahmini içermez.' : 'Local deterministic scenario math only; contains no guarantees or price predictions.'}`,
    '',
    `- **${tr ? 'Oluşturulma (UTC)' : 'Generated (UTC)'}:** ${generatedAt}`,
    `- **${tr ? 'Senaryo etiketi' : 'Scenario label'}:** ${input.scenarioLabel || '—'}`,
    `- **${tr ? 'Geçerlilik' : 'Valid'}:** ${result.valid ? 'OK' : `INVALID (${result.errorCode})`}`,
    '',
  ];

  if (!result.valid) {
    lines.push(`## ${tr ? 'Doğrulama Hatası' : 'Validation Error'}`, '', `- Code: \`${result.errorCode}\``, '');
    return lines.join('\n') + '\n';
  }

  if (moduleKey === 'airdrop') {
    lines.push(
      `## ${tr ? 'Temel Çıktılar' : 'Summary Outputs'}`,
      '',
      `| ${tr ? 'Metrik' : 'Metric'} | ${tr ? 'Değer' : 'Value'} |`,
      '| --- | ---: |',
      `| ${tr ? 'Kesin havuz payı (%)' : 'Exact pool share (%)'} | ${fmtNum(result.userSharePct, 6)}% |`,
      `| ${tr ? 'Referans fırsat maliyeti (USD)' : 'Reference opportunity cost (USD)'} | ${fmtNum(result.oppCostUsd)} |`,
      `| ${tr ? 'Giriş/çıkış maliyeti (USD)' : 'Entry/exit friction (USD)'} | ${fmtNum(result.frictionUsd)} |`,
      `| ${tr ? 'Toplam sürüklenme (USD)' : 'Total drag (USD)'} | ${fmtNum(result.totalDragUsd)} |`,
      `| ${tr ? 'Başa baş FDV eşiği (USD)' : 'Break-even FDV threshold (USD)'} | ${fmtNum(result.breakEvenFdv)} |`,
      '',
      `## ${tr ? 'Bear / Base / Bull Senaryoları' : 'Bear / Base / Bull Scenarios'}`,
      '',
      `| ${tr ? 'Senaryo' : 'Scenario'} | FDV (USD) | ${tr ? 'Brüt (USD)' : 'Gross (USD)'} | ${tr ? 'Masraf Sonrası Net (USD)' : 'Net After Friction (USD)'} | ${tr ? 'Fırsat Maliyeti Sonrası Net Fark (USD)' : 'Net vs Opp. Cost (USD)'} |`,
      '| --- | ---: | ---: | ---: | ---: |',
      ...['bear', 'base', 'bull'].map((k) => {
        const s = result.scenarios[k];
        return `| ${k.toUpperCase()} | ${fmtNum(s.fdv)} | ${fmtNum(s.grossUsd)} | ${fmtNum(s.netAfterFrictionUsd)} | ${fmtNum(s.netVsOppCostUsd)} |`;
      }),
      '',
      `## ${tr ? '2B Duyarlılık Tablosu (Havuz Büyümesi × FDV, Net Fark USD)' : '2D Sensitivity Table (Pool Expansion × FDV, Net vs Opp. Cost USD)'}`,
      '',
      `| ${tr ? 'Havuz Çarpanı' : 'Pool Multiplier'} | ${tr ? 'Yeni Pay (%)' : 'Adj. Share (%)'} | Bear | Base | Bull |`,
      '| --- | ---: | ---: | ---: | ---: |',
      ...result.sensitivity.map((row) => `| ${row.poolMultiplier}x | ${fmtNum(row.adjustedSharePct, 6)}% | ${fmtNum(row.bear.netVsOppCostUsd)} | ${fmtNum(row.base.netVsOppCostUsd)} | ${fmtNum(row.bull.netVsOppCostUsd)} |`),
      '',
    );
  } else if (moduleKey === 'dilution') {
    lines.push(
      `## ${tr ? 'Seyrelme & Gerçek Getiri Ayrıştırması' : 'Dilution & Real Yield Decomposition'}`,
      '',
      `| ${tr ? 'Metrik' : 'Metric'} | ${tr ? 'Değer' : 'Value'} |`,
      '| --- | ---: |',
      `| ${tr ? 'Giriş öncesi teşvik APR (%)' : 'Pre-entry incentive APR (%)'} | ${fmtNum(result.preEntryIncentiveAprPct)}% |`,
      `| ${tr ? 'Giriş sonrası (seyrelmiş) teşvik APR (%)' : 'Post-entry (diluted) incentive APR (%)'} | ${fmtNum(result.postEntryIncentiveAprPct)}% |`,
      `| ${tr ? 'Öz-seyrelme etkisi (puan)' : 'Self-dilution impact (pp)'} | ${fmtNum(result.selfDilutionAprDropPp)} |`,
      `| ${tr ? 'Organik pay (%)' : 'Organic share (%)'} | ${fmtNum(result.organicSharePct)}% |`,
      `| ${tr ? 'Teşvik payı (%)' : 'Incentive share (%)'} | ${fmtNum(result.incentiveSharePct)}% |`,
      `| ${tr ? 'Masraf başa baş süresi (gün)' : 'Friction break-even (days)'} | ${fmtNum(result.breakEvenDays)} |`,
      '',
      `## ${tr ? '2B Net Getiri Matrisi (Ek TVL Girişi × Token Fiyat Stresi, Net USD)' : '2D Net Return Matrix (Extra TVL Inflow × Token Price Stress, Net USD)'}`,
      '',
      `| ${tr ? 'Ek Havuz TVL' : 'Extra Pool TVL'} | ${result.priceScenarios.map((p) => `${p.priceStressPct > 0 ? '+' : ''}${p.priceStressPct}%`).join(' | ')} |`,
      `| --- | ${result.priceScenarios.map(() => '---:').join(' | ')} |`,
      ...result.matrix.map((row) => `| +${row.extraTvlPct}% | ${row.cells.map((c) => `${fmtNum(c.scenarioNetUsd)} (${fmtNum(c.scenarioNetReturnPct)}%)`).join(' | ')} |`),
      '',
    );
  } else if (moduleKey === 'unlock') {
    lines.push(
      `> **${tr ? 'MUHASEBE UYARISI:' : 'ACCOUNTING NOTICE:'}** ${tr ? 'Geri alım bütçesi ile emisyon/kilit açılımı nominal değeri arasındaki fark YALNIZCA brüt nominal farktır — gerçekleşmiş satış, net dolaşım değişimi veya işletme nakit akışı DEĞİLDİR.' : 'The gap between buyback budget and nominal unlock/emission value is strictly a GROSS NOMINAL GAP — NOT realized selling, NOT net circulating supply change, and NOT operating cash flow.'}`,
      '',
      `## ${tr ? 'Arz & Geri Alım Özeti' : 'Supply & Buyback Summary'}`,
      '',
      `| ${tr ? 'Metrik' : 'Metric'} | ${tr ? 'Değer' : 'Value'} |`,
      '| --- | ---: |',
      `| ${tr ? 'Dolaşım / Float oranı (%)' : 'Float ratio (%)'} | ${fmtNum(result.floatPct)}% |`,
      `| ${tr ? 'Dönemlik dolaşım seyrelmesi (%)' : 'Period circulating dilution (%)'} | ${fmtNum(result.circulatingDilutionPct)}% |`,
      `| ${tr ? 'Yıllıklandırılmış seyrelme (%)' : 'Annualized dilution (%)'} | ${fmtNum(result.annualizedDilutionPct)}% |`,
      `| ${tr ? 'Nominal kilit açılımı değeri (USD)' : 'Nominal unlock value (USD)'} | ${fmtNum(result.unlockNominalUsd)} |`,
      `| ${tr ? 'Brüt nominal fark: Geri Alım − Unlock (USD)' : 'Gross nominal gap: Buyback − Unlock (USD)'} | ${fmtNum(result.grossNominalGapUsd)} |`,
      `| ${tr ? 'Geri alım karşılama oranı (%)' : 'Buyback coverage ratio (%)'} | ${fmtNum(result.buybackCoveragePct)}% |`,
      '',
      `## ${tr ? 'Bear / Base / Bull Arz Baskısı Matrisi (Net Nominal Fark USD)' : 'Bear / Base / Bull Supply Pressure Matrix (Net Nominal Balance USD)'}`,
      '',
      `| ${tr ? 'Satışa Dönüşme (%)' : 'Sell-Through (%)'} | ${tr ? 'Stresli Satış (USD)' : 'Stressed Sell (USD)'} | Bear (50% BB) | Base (100% BB) | Bull (125% BB) |`,
      '| ---: | ---: | ---: | ---: | ---: |',
      ...result.matrix.map((row) => `| ${row.sellThroughPct}% | ${fmtNum(row.stressedSellUsd)} | ${fmtNum(row.bear.netNominalBalanceUsd)} | ${fmtNum(row.base.netNominalBalanceUsd)} | ${fmtNum(row.bull.netNominalBalanceUsd)} |`),
      '',
    );
  }

  return lines.join('\n') + '\n';
}

export function buildDecisionCsv(moduleKey, input, result) {
  if (!result || !result.valid) {
    return buildCSV([{ module: moduleKey, status: 'INVALID', errorCode: result?.errorCode || 'unknown' }], ['module', 'status', 'errorCode']);
  }
  const label = input.scenarioLabel || 'SYNTHETIC EXAMPLE';
  if (moduleKey === 'airdrop') {
    const rows = result.sensitivity.map((r) => ({
      scenario_label: label,
      pool_multiplier: r.poolMultiplier,
      adjusted_share_pct: r4(r.adjustedSharePct),
      bear_net_vs_opp_usd: r2(r.bear.netVsOppCostUsd),
      base_net_vs_opp_usd: r2(r.base.netVsOppCostUsd),
      bull_net_vs_opp_usd: r2(r.bull.netVsOppCostUsd),
      break_even_fdv_usd: r2(result.breakEvenFdv),
    }));
    return buildCSV(rows, [
      'scenario_label', 'pool_multiplier', 'adjusted_share_pct',
      'bear_net_vs_opp_usd', 'base_net_vs_opp_usd', 'bull_net_vs_opp_usd', 'break_even_fdv_usd',
    ]);
  }
  if (moduleKey === 'dilution') {
    const rows = [];
    for (const mRow of result.matrix) {
      for (const c of mRow.cells) {
        rows.push({
          scenario_label: label,
          extra_tvl_pct: mRow.extraTvlPct,
          token_price_stress_pct: c.priceStressPct,
          incentive_apr_pct: r2(c.scenarioIncentiveAprPct),
          net_usd: r2(c.scenarioNetUsd),
          net_return_pct: r2(c.scenarioNetReturnPct),
          effective_net_apr_pct: r2(c.scenarioEffectiveAprPct),
        });
      }
    }
    return buildCSV(rows, [
      'scenario_label', 'extra_tvl_pct', 'token_price_stress_pct',
      'incentive_apr_pct', 'net_usd', 'net_return_pct', 'effective_net_apr_pct',
    ]);
  }
  const rows = result.matrix.map((r) => ({
    scenario_label: label,
    accounting_basis: result.accountingBasis,
    sell_through_pct: r.sellThroughPct,
    stressed_sell_usd: r2(r.stressedSellUsd),
    bear_net_balance_usd: r2(r.bear.netNominalBalanceUsd),
    base_net_balance_usd: r2(r.base.netNominalBalanceUsd),
    bull_net_balance_usd: r2(r.bull.netNominalBalanceUsd),
    base_coverage_pct: r2(r.base.coveragePct),
  }));
  return buildCSV(rows, [
    'scenario_label', 'accounting_basis', 'sell_through_pct', 'stressed_sell_usd',
    'bear_net_balance_usd', 'base_net_balance_usd', 'bull_net_balance_usd', 'base_coverage_pct',
  ]);
}
