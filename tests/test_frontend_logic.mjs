import assert from 'node:assert/strict';
import test from 'node:test';
import {
  REWARD_MODELS, safeUrl, median, safeDecodeHash, calcReward, calcAgentProfit,
  calcX402Scenario, summarizeManualQuotes, validateLogEntry,
  matchOpportunity, loadWorkspace, importWorkspace, buildCSV, buildICS, formatAsset
} from '../src/js/logic.js';
import { DICT } from '../src/js/i18n.js';

const approx = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) <= eps, `Expected ${a} ≈ ${b}`);

test('i18n EN and TR dictionaries have 100% key parity and explicit non-unique DAA notes', () => {
  const enKeys = Object.keys(DICT.en).sort();
  const trKeys = Object.keys(DICT.tr).sort();
  assert.deepEqual(trKeys, enKeys);
  assert.match(DICT.en.netDaaAvg7d, /not weekly unique addresses/i);
  assert.match(DICT.tr.netDaaAvg7d, /benzersiz adres değildir/i);
});

test('safeUrl enforces HTTPS and rejects localhost, credentials, javascript, and restricted catalogs', () => {
  assert.equal(safeUrl('https://base.org/build'), 'https://base.org/build');
  assert.equal(safeUrl('http://base.org'), null);
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('https://user:pass@base.org'), null);
  assert.equal(safeUrl('https://localhost:8080/x'), null);
  assert.equal(safeUrl('https://api.llama.fi/protocols'), null);
  assert.equal(safeUrl('https://acpx.virtuals.io/api/agents'), null);
});

test('median handles odd, even, empty, and invalid values accurately', () => {
  assert.equal(median([1, 5, 3]), 3);
  assert.equal(median([1, 2, 3, 4]), 2.5);
  assert.equal(median([0.01, 0.02]), 0.015);
  assert.equal(median([]), null);
  assert.equal(median([-5, NaN, Infinity, 'x']), null);
});

test('calcReward covers all 9 models with independent numeric verification', () => {
  const r1 = calcReward({ model: 'fixed_fee', asset: 'USDC', amount: 1000, hours: 10, upfront: 50, fees: 25, hourlyValue: 20, successPct: 100 });
  assert.equal(r1.asset, 'USDC');
  assert.equal(r1.costs, 75);
  assert.equal(r1.net, 925);
  assert.equal(r1.bestCaseNet, 925);
  assert.equal(r1.worstCaseNet, -75);
  approx(r1.netPerHour, 92.5);
  assert.equal(r1.netAfterTime, 725);

  const rBondRef = calcReward({ model: 'fixed_fee', asset: 'USDC', amount: 500, hours: 5, upfront: 10, fees: 5, bond: 200, bondForfeitedOnReject: false, successPct: 50 });
  assert.equal(rBondRef.capitalTiedUp, 215);
  assert.equal(rBondRef.expectedBondLoss, 0);
  approx(rBondRef.net, 0.5 * 500 - 15);

  const rBondForf = calcReward({ model: 'fixed_fee', asset: 'USDC', amount: 500, hours: 5, upfront: 10, fees: 5, bond: 200, bondForfeitedOnReject: true, successPct: 50 });
  assert.equal(rBondForf.expectedBondLoss, 100);
  approx(rBondForf.net, 0.5 * 500 + 0.5 * (-200) - 15);
  assert.equal(rBondForf.worstCaseNet, -215);

  const rZeroH = calcReward({ model: 'grant', amount: 2000, hours: 0, fees: 10, successPct: 100 });
  assert.equal(rZeroH.net, 1990);
  assert.equal(rZeroH.netPerHour, null);
  assert.equal(rZeroH.hourlyUndefined, true);

  assert.equal(calcReward({ model: 'per_task', amount: 100, count: 4, hours: 4, fees: 10, successPct: 0 }).net, -10);
  assert.equal(calcReward({ model: 'contest_pool', amount: 10000, count: 4, hours: 20, successPct: 100 }).gross, 2500);
  assert.equal(calcReward({ model: 'commission', amount: 20, count: 15, hours: 5, successPct: 100 }).gross, 300);
  assert.equal(calcReward({ model: 'service_sale', amount: 5, count: 100, hours: 2, successPct: 100 }).gross, 500);
  approx(calcReward({ model: 'capital_incentive', amount: 10000, ratePct: 10, days: 365, hours: 1, successPct: 100 }).gross, 1000);
  assert.equal(calcReward({ model: 'points', count: 1000, unitValue: 0.1, hours: 2, successPct: 100 }).gross, 100);
  assert.equal(calcReward({ model: 'uncertain_airdrop', count: 500, unitValue: 0.5, hours: 3, successPct: 100 }).gross, 250);

  assert.equal(calcReward({ model: 'bad', amount: 100, hours: 1 }).error, 'model');
  assert.equal(calcReward({ model: 'fixed_fee', amount: -10, hours: 1 }).error, 'invalid');
  assert.equal(calcReward({ model: 'fixed_fee', amount: 100, hours: -1 }).error, 'invalid');
  assert.equal(calcReward({ model: 'fixed_fee', amount: 100, hours: 1, successPct: 101 }).error, 'invalid');
  assert.equal(calcReward({ model: 'fixed_fee', amount: Infinity, hours: 1 }).error, 'invalid');
  assert.equal(REWARD_MODELS.length, 9);
});

test('calcAgentProfit and calcX402Scenario compute exact unit economics and reject bad bounds', () => {
  const ap = calcAgentProfit({
    asset: 'USDC', pricePerJob: 1, jobsPerMonth: 100, apiCostPerJob: 0.2,
    hostingPerMonth: 20, gasFeePerJob: 0.05, platformFeePct: 10, failRatePct: 20, fixedSetupCost: 100
  });
  approx(ap.effectivePaidJobs, 80);
  approx(ap.assumedGrossRevenue, 80);
  approx(ap.estimatedNetProfit, 27);
  assert.equal(ap.unitUnprofitable, false);
  assert.equal(ap.breakEvenJobs, Math.ceil(20 / (0.8 * 1 * 0.9 - 0.25)));

  const unprof = calcAgentProfit({ pricePerJob: 0.1, jobsPerMonth: 100, apiCostPerJob: 0.5, hostingPerMonth: 10 });
  assert.equal(unprof.unitUnprofitable, true);
  assert.equal(unprof.breakEvenJobs, null);

  const x = calcX402Scenario({ pricePerCall: 0.02, callsPerMonth: 1000, facilitatorFeePct: 5, computePerCall: 0.005, monthlyHosting: 10, failRatePct: 0 });
  approx(x.grossUsdc, 20);
  approx(x.netUsdc, 4);
  assert.equal(calcX402Scenario({ pricePerCall: -1, callsPerMonth: 10 }).error, 'invalid');
});

test('summarizeManualQuotes separates units and assets cleanly', () => {
  const res = summarizeManualQuotes([
    { price: 0.02, unit: 'per_call', asset: 'USDC' },
    { price: 0.04, unit: 'per_call', asset: 'USDC' },
    { price: 5, unit: 'per_job', asset: 'USD' }
  ]);
  assert.equal(res.length, 2);
  const g1 = res.find((g) => g.unit === 'per_call');
  assert.equal(g1.median, 0.03);
  assert.equal(g1.asset, 'USDC');
});

test('matchOpportunity requires >=2 criteria and detects blockers deterministically', () => {
  const opp = { id: 'route-1', capitalRequired: 0, kycRequired: true, beginnerFriendly: false, followerReq: false, skills: ['Solidity'] };
  assert.equal(matchOpportunity(opp, { skills: ['Solidity'] }).score, null);
  const multi = matchOpportunity(opp, { skills: ['Solidity'], capital: 0, kycOk: false, level: 'beginner' });
  assert.deepEqual(multi.score, { matched: 2, of: 4 });
  assert.deepEqual(multi.blockers.sort(), ['kyc', 'level']);
});

test('V2->V3 migration preserves user notes and strips restricted third-party catalogs', () => {
  const legacyV2 = JSON.stringify({
    v: 2,
    lang: 'tr',
    saved: {
      'route-base-batches': { status: 'applied', notes: 'Submitted deck', myDeadline: '2026-12-20', title: 'Base Batches', url: 'https://www.base.org/builders' },
      'immunefi-legacy-99': { status: 'reviewing', notes: 'My private audit note', myDeadline: '2026-12-25', title: 'Restricted Third Party Title', url: 'https://immunefi.com/public-api/bounty/x/' }
    },
    log: [{ at: '2026-12-10T00:00:00Z', opp: 'Audit prep', hours: 4, expenses: 0, payout: 500 }]
  });
  const store = { eb_workspace_v2: legacyV2 };
  const ws = loadWorkspace((k) => store[k] || null);
  assert.equal(ws.v, 3);
  assert.equal(ws.lang, 'tr');
  assert.equal(ws.saved['route-base-batches'].title, 'Base Batches');
  assert.equal(ws.saved['immunefi-legacy-99'].title, null);
  assert.equal(ws.saved['immunefi-legacy-99'].url, null);
  assert.equal(ws.saved['immunefi-legacy-99'].unavailableLegacy, true);
  assert.equal(ws.saved['immunefi-legacy-99'].notes, 'My private audit note');
  assert.equal(ws.saved['immunefi-legacy-99'].status, 'reviewing');
});

test('importWorkspace blocks prototype pollution and strips restricted third-party URLs', () => {
  const malicious = JSON.stringify({
    v: 3,
    saved: { '__proto__': { polluted: true }, 'route-1': { status: 'saved', notes: 'ok' } },
    privateOpps: [{ title: 'Test', url: 'https://api.llama.fi/protocols' }],
    opportunities: [{ id: 'leaked', title: 'Should be ignored' }]
  });
  const imported = importWorkspace(malicious);
  assert.equal(({}).polluted, undefined);
  assert.equal(imported.opportunities, undefined);
  assert.equal(imported.privateOpps[0].url, null);

  const h = safeDecodeHash('#explore&opp=%E0%A4%A&__proto__=bad', ['today', 'explore']);
  assert.equal(h.tab, 'explore');
  assert.equal(h.malformed, true);
});

test('CSV neutralizes spreadsheet formulas and ICS uses EarnErer PRODID', () => {
  const csv = buildCSV([{ a: '=CMD()', b: '+1', c: 'ok' }], ['a', 'b', 'c']);
  assert.match(csv, /^a,b,c\r\n'=CMD\(\),'\+1,ok\r\n$/);
  const ics = buildICS([{ id: 'r1', title: 'Deadline', date: '2026-12-20', url: 'https://base.org/' }], '2026-12-14T00:00:00Z');
  assert.match(ics, /PRODID:-\/\/EarnErer\/\/Base Deadlines\/\/EN/);
  assert.match(ics, /UID:r1@earnerer/);
  assert.equal(formatAsset(1250, 'USDC', 'en'), '1,250 USDC');
  assert.equal(validateLogEntry({ hours: -1, expenses: 0, payout: 0 }).error, 'invalid');
});
