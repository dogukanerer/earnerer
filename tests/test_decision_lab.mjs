import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { buildCSV } from '../src/js/logic.js';
import {
  DECISION_LAB_STORAGE_KEY,
  DEFAULT_AIRDROP_INPUT,
  DEFAULT_DILUTION_INPUT,
  DEFAULT_UNLOCK_INPUT,
  calcAirdropEV,
  calcIncentiveDilution,
  calcUnlockBuyback,
  loadDecisionLabState,
  saveDecisionLabState,
  buildDecisionBriefJson,
  buildDecisionBriefMarkdown,
  buildDecisionCsv,
} from '../src/js/decision_lab.js';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const approx = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `Expected ${a} ≈ ${b}`);

test('Module 1: calcAirdropEV computes exact share, Bear/Base/Bull EV, break-even FDV, and 2D sensitivity', () => {
  const res = calcAirdropEV(DEFAULT_AIRDROP_INPUT);
  assert.equal(res.valid, true);
  // $10,000 / $50,000,000 = 0.0002 = 0.02%
  approx(res.userShareFraction, 0.0002, 1e-12);
  approx(res.userSharePct, 0.02, 1e-10);
  // Opp cost: 10000 * 0.045 * (90/365) = 110.958904109589...
  approx(res.oppCostUsd, 10000 * 0.045 * (90 / 365), 1e-9);
  approx(res.totalDragUsd, res.oppCostUsd + 25, 1e-9);
  // Effective share = 0.05 * 0.0002 = 1e-5 -> Base FDV 150M -> gross = $1,500
  approx(res.scenarios.bear.grossUsd, 500, 1e-9);
  approx(res.scenarios.base.grossUsd, 1500, 1e-9);
  approx(res.scenarios.bull.grossUsd, 4000, 1e-9);
  approx(res.scenarios.base.netAfterFrictionUsd, 1475, 1e-9);
  approx(res.scenarios.base.netVsOppCostUsd, 1500 - res.totalDragUsd, 1e-9);
  approx(res.breakEvenFdv, res.totalDragUsd / 1e-5, 1e-4);
  assert.equal(res.sensitivity.length, 5);
  approx(res.sensitivity[3].adjustedSharePct, 0.01, 1e-10); // 2x pool -> half share

  // Points mode
  const pts = calcAirdropEV({
    ...DEFAULT_AIRDROP_INPUT,
    mode: 'points',
    totalPoints: 1000000,
    userPoints: 5000,
    userCapital: 2000,
  });
  assert.equal(pts.valid, true);
  approx(pts.userSharePct, 0.5, 1e-10);
});

test('Module 1: calcAirdropEV safely guards zero TVL, zero points, zero days, negative inputs, and overflow', () => {
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, totalPoolTvl: 0 }).errorCode, 'zero_pool_tvl');
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, totalPoolTvl: 0 }).userSharePct, null);
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, mode: 'points', totalPoints: 0 }).errorCode, 'zero_total_points');
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, durationDays: 0 }).errorCode, 'invalid_duration');
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, fdvBear: -10 }).errorCode, 'negative_input');
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, userCapital: 60000000 }).errorCode, 'user_exceeds_pool');
  assert.equal(calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, communitySharePct: 105 }).errorCode, 'share_pct_gt_100');
  // 0 community share -> valid math, break-even FDV safely null
  const zeroDist = calcAirdropEV({ ...DEFAULT_AIRDROP_INPUT, communitySharePct: 0 });
  assert.equal(zeroDist.valid, true);
  assert.equal(zeroDist.breakEvenFdv, null);
  assert.equal(zeroDist.scenarios.base.grossUsd, 0);
});

test('Module 2: calcIncentiveDilution captures pre- vs post-entry self-dilution, organic split, break-even days, and 2D matrix', () => {
  const res = calcIncentiveDilution(DEFAULT_DILUTION_INPUT);
  assert.equal(res.valid, true);
  // Annual budget = 1500 * 365 = 547,500
  approx(res.annualIncentiveBudgetUsd, 547500, 1e-9);
  // Pre-entry: 547500 / 2,000,000 = 27.375%
  approx(res.preEntryIncentiveAprPct, 27.375, 1e-9);
  // Post-entry: 547500 / 2,250,000 = 24.333333...%
  approx(res.postEntryIncentiveAprPct, (547500 / 2250000) * 100, 1e-9);
  assert.ok(res.selfDilutionAprDropPp < 0, 'Entering a fixed-budget pool must show negative self-dilution pp');
  approx(res.organicSharePct + res.incentiveSharePct, 100, 1e-9);
  assert.ok(res.breakEvenDays > 0);
  assert.equal(res.priceScenarios.length, 4);
  assert.equal(res.matrix.length, 4);
  assert.equal(res.matrix[0].cells.length, 4);

  // Zero currentPoolTvl is valid (pre-entry APR null, post-entry APR valid)
  const emptyPool = calcIncentiveDilution({ ...DEFAULT_DILUTION_INPUT, currentPoolTvl: 0 });
  assert.equal(emptyPool.valid, true);
  assert.equal(emptyPool.preEntryIncentiveAprPct, null);
  assert.ok(emptyPool.postEntryIncentiveAprPct > 0);

  // Guard invalid bounds
  assert.equal(calcIncentiveDilution({ ...DEFAULT_DILUTION_INPUT, userDepositUsd: 0 }).errorCode, 'zero_user_deposit');
  assert.equal(calcIncentiveDilution({ ...DEFAULT_DILUTION_INPUT, holdingDays: 0 }).errorCode, 'invalid_duration');
  assert.equal(calcIncentiveDilution({ ...DEFAULT_DILUTION_INPUT, currentPoolTvl: -1 }).errorCode, 'negative_input');
  assert.equal(calcIncentiveDilution({ ...DEFAULT_DILUTION_INPUT, frictionPct: 101 }).errorCode, 'friction_gt_100');
});

test('Module 3: calcUnlockBuyback computes gross nominal gap, dilution, float, coverage, and Bear/Base/Bull pressure matrix', () => {
  const res = calcUnlockBuyback(DEFAULT_UNLOCK_INPUT);
  assert.equal(res.valid, true);
  assert.equal(res.accountingBasis, 'GROSS_NOMINAL_ONLY');
  approx(res.floatPct, 20, 1e-9);
  approx(res.circulatingDilutionPct, 15, 1e-9);
  approx(res.annualizedDilutionPct, 15 * (365 / 90), 1e-9);
  approx(res.unlockNominalUsd, 45000000, 1e-6);
  approx(res.grossNominalGapUsd, -33000000, 1e-6);
  approx(res.buybackCoveragePct, (12 / 45) * 100, 1e-9);
  assert.equal(res.matrix.length, 3);
  // At 25% sell-through ($11.25M) vs Base 100% buyback ($12M) -> +$750k net nominal balance
  approx(res.matrix[0].base.netNominalBalanceUsd, 750000, 1e-6);
  // At 100% sell-through ($45M) vs Bear 50% buyback ($6M) -> -$39M net nominal balance
  approx(res.matrix[2].bear.netNominalBalanceUsd, -39000000, 1e-6);

  // Guard invalid bounds
  assert.equal(calcUnlockBuyback({ ...DEFAULT_UNLOCK_INPUT, circulatingSupply: 0 }).errorCode, 'zero_circulating');
  assert.equal(calcUnlockBuyback({ ...DEFAULT_UNLOCK_INPUT, circulatingSupply: 2e9 }).errorCode, 'circulating_exceeds_total');
  assert.equal(calcUnlockBuyback({ ...DEFAULT_UNLOCK_INPUT, periodDays: 0 }).errorCode, 'invalid_duration');
  assert.equal(calcUnlockBuyback({ ...DEFAULT_UNLOCK_INPUT, referencePriceUsd: -1 }).errorCode, 'negative_input');
});

test('CSV export protects text formulas while preserving negative numbers unquoted', () => {
  const csv = buildCSV([
    {
      formula: '=SUM(A1:A2)',
      plusText: '+1',
      minusFormula: '-1+2',
      atFormula: '@HYPERLINK("x")',
      negFloat: -1.25,
      negFixedStr: '-25.0',
      posNum: 42.5,
      plain: 'Synthetic',
    },
  ], ['formula', 'plusText', 'minusFormula', 'atFormula', 'negFloat', 'negFixedStr', 'posNum', 'plain']);
  const lines = csv.trim().split('\r\n');
  assert.equal(lines.length, 2);
  assert.equal(lines[1], `"'=SUM(A1:A2)",'+1,'-1+2,"'@HYPERLINK(""x"")",-1.25,-25.0,42.5,Synthetic`.replace(`"'=SUM(A1:A2)"`, `'=SUM(A1:A2)`));

  // Verify real Decision Lab CSV emits unquoted negative numbers (e.g. -50, -25, negative gap)
  const dilCsv = buildDecisionCsv('dilution', DEFAULT_DILUTION_INPUT, calcIncentiveDilution(DEFAULT_DILUTION_INPUT));
  assert.match(dilCsv, /,-50,/);
  assert.match(dilCsv, /,-25,/);
  assert.ok(!dilCsv.includes("'-50"), 'Negative numeric stress -50 must NOT be quote-prefixed');

  const unlCsv = buildDecisionCsv('unlock', DEFAULT_UNLOCK_INPUT, calcUnlockBuyback(DEFAULT_UNLOCK_INPUT));
  assert.match(unlCsv, /,-39000000,/);
  assert.ok(!unlCsv.includes("'-39000000"), 'Negative numeric balance must NOT be quote-prefixed');
});

test('Markdown and JSON Decision Brief exports include synthetic notice, NFA disclaimer, and accounting caveat', () => {
  const unlRes = calcUnlockBuyback(DEFAULT_UNLOCK_INPUT);
  const mdEn = buildDecisionBriefMarkdown('unlock', DEFAULT_UNLOCK_INPUT, unlRes, { lang: 'en', generatedAt: '2026-12-16T00:00:00Z' });
  assert.match(mdEn, /SYNTHETIC EXAMPLE — ENTER YOUR OWN ASSUMPTIONS/);
  assert.match(mdEn, /Not financial advice/i);
  assert.match(mdEn, /GROSS NOMINAL GAP/i);

  const mdTr = buildDecisionBriefMarkdown('unlock', DEFAULT_UNLOCK_INPUT, unlRes, { lang: 'tr', generatedAt: '2026-12-16T00:00:00Z' });
  assert.match(mdTr, /SENTETİK ÖRNEK — KENDİ VARSAYIMLARINIZI GİRİN/);
  assert.match(mdTr, /Yatırım tavsiyesi değildir/i);
  assert.match(mdTr, /brüt nominal/i);

  const jsObj = buildDecisionBriefJson('airdrop', DEFAULT_AIRDROP_INPUT, calcAirdropEV(DEFAULT_AIRDROP_INPUT), { lang: 'en' });
  assert.equal(jsObj.schemaVersion, '4.0.0');
  assert.match(jsObj.disclaimer, /Not financial advice/i);
});

test('localStorage namespace is isolated to earnerer_v4_decision_lab and never uses localStorage.clear() or sibling keys', () => {
  const store = {
    earnerer_studio_v5_state: '{"keep":true}',
    'erer.research-lab.state': '{"keep":true}',
    'erer.evidence.views.v1': '{"keep":true}',
  };
  const loaded = loadDecisionLabState((k) => store[k] || null);
  loaded.airdrop.userCapital = 25000;
  const saved = saveDecisionLabState((k, v) => { store[k] = v; }, loaded);
  assert.equal(saved.ok, true);
  assert.ok(store[DECISION_LAB_STORAGE_KEY], 'Must write strictly under earnerer_v4_decision_lab');
  assert.equal(store.earnerer_studio_v5_state, '{"keep":true}');
  assert.equal(store['erer.research-lab.state'], '{"keep":true}');
  assert.equal(store['erer.evidence.views.v1'], '{"keep":true}');

  // Static codebase scan: zero localStorage.clear() and zero references to sibling app storage keys in src/
  const srcFiles = fs.readdirSync(path.join(ROOT, 'src', 'js')).map((f) => path.join(ROOT, 'src', 'js', f));
  for (const fp of srcFiles) {
    const txt = fs.readFileSync(fp, 'utf8');
    assert.ok(!/localStorage\.clear\s*\(/i.test(txt), `Forbidden localStorage.clear() found in ${fp}`);
    assert.ok(!/earnerer_studio_v5_|erer\.research-lab\.|erer\.evidence\.views\.v1/i.test(txt), `Sibling storage key referenced in ${fp}`);
  }
});

test('Zero forbidden platform/API terms across all browser-facing code, HTML, data files, and V4 scripts', () => {
  // Construct pattern dynamically so this test file never self-triggers any literal scan
  const forbiddenParts = [
    'poly' + 'market',
    'defi' + 'llama',
    'coin' + 'gecko',
    'mer' + 'kl',
    'mor' + 'pho',
    'bin' + 'ance',
    'pancake' + 'swap',
    'glass' + 'node',
    'circle ' + 'marketplace',
    'arc' + 'bounty',
    'ta' + 'nod',
  ];
  const forbiddenRe = new RegExp(forbiddenParts.join('|'), 'i');
  const targets = [
    path.join(ROOT, 'index.html'),
    path.join(ROOT, 'data', 'routes.json'),
    path.join(ROOT, 'data', 'projects_register.json'),
    path.join(ROOT, 'scripts', 'reproduce.py'),
    ...fs.readdirSync(path.join(ROOT, 'src', 'js')).map((f) => path.join(ROOT, 'src', 'js', f)),
    ...fs.readdirSync(path.join(ROOT, 'src', 'css')).map((f) => path.join(ROOT, 'src', 'css', f)),
  ];
  for (const fp of targets) {
    const txt = fs.readFileSync(fp, 'utf8');
    const m = txt.match(forbiddenRe);
    assert.equal(m, null, `Forbidden term ${m?.[0]} found in ${path.relative(ROOT, fp)}`);
  }
});
