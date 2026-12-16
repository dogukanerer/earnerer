// EarnErer V4 — Decision Lab UI (3 deterministic local calculators).
// Zero innerHTML, zero external requests, full EN/TR bilingual parity, accessible tables and controls.
import { el, clear, download } from './dom.js';
import {
  DEFAULT_AIRDROP_INPUT, DEFAULT_DILUTION_INPUT, DEFAULT_UNLOCK_INPUT,
  calcAirdropEV, calcIncentiveDilution, calcUnlockBuyback,
  buildDecisionBriefJson, buildDecisionBriefMarkdown, buildDecisionCsv,
} from './decision_lab.js';
import { sectionHead } from './ui.js';

function fmtUsd(v, lang = 'en', signed = false) {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  const loc = lang === 'tr' ? 'tr-TR' : 'en-US';
  const abs = Math.abs(v);
  const formatted = new Intl.NumberFormat(loc, {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: abs < 1000 ? 2 : 0,
  }).format(abs);
  if (v < 0) return `−${formatted}`;
  if (signed && v > 0) return `+${formatted}`;
  return formatted;
}

function fmtUsdCompact(v, lang = 'en') {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  const loc = lang === 'tr' ? 'tr-TR' : 'en-US';
  const abs = Math.abs(v);
  const formatted = new Intl.NumberFormat(loc, {
    style: 'currency',
    currency: 'USD',
    notation: abs >= 1000000 ? 'compact' : 'standard',
    maximumFractionDigits: abs >= 1000000 ? 2 : (abs < 1000 ? 2 : 0),
  }).format(abs);
  return v < 0 ? `−${formatted}` : formatted;
}

function fmtPct(v, digits = 2, signed = false) {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  const sign = signed && v > 0 ? '+' : '';
  return `${sign}${v.toFixed(digits)}%`;
}

function fmtNum(v, lang = 'en', digits = 1) {
  if (v == null || !Number.isFinite(v)) return 'N/A';
  return new Intl.NumberFormat(lang === 'tr' ? 'tr-TR' : 'en-US', {
    maximumFractionDigits: digits,
  }).format(v);
}

function valClass(v) {
  if (v == null || !Number.isFinite(v)) return 'mono muted';
  if (v > 0) return 'mono pos-t';
  if (v < 0) return 'mono neg-t';
  return 'mono';
}

function renderLabBanners(ctx, extraWarnKey = null) {
  return el('div', { class: 'lab-banners' },
    el('div', { class: 'lab-synth', role: 'note' },
      el('span', { class: 'tag tag-warn' }, ctx.t('labSyntheticTag')),
      el('span', null, ctx.t('labSyntheticNotice'))
    ),
    el('p', { class: 'note' },
      el('strong', null, ctx.t('labNfaLead') + ' '),
      ctx.t('labNfaBody')
    ),
    extraWarnKey ? el('p', { class: 'note warn' }, ctx.t(extraWarnKey)) : null
  );
}

function renderExportBar(ctx, moduleKey, getInput, getResult, onReset) {
  const stamp = () => new Date().toISOString().slice(0, 10);
  return el('div', { class: 'btnrow lab-actions' },
    el('button', {
      type: 'button',
      class: 'btn-s',
      id: `lab-exp-md-${moduleKey}`,
      onclick: () => {
        const md = buildDecisionBriefMarkdown(moduleKey, getInput(), getResult(), { lang: ctx.lang });
        download(`earnerer-v4-${moduleKey}-brief-${stamp()}.md`, 'text/markdown;charset=utf-8', md);
        ctx.toast(ctx.t('labExportedMd'));
      },
    }, ctx.t('labExportMd')),
    el('button', {
      type: 'button',
      class: 'btn-s',
      id: `lab-exp-json-${moduleKey}`,
      onclick: () => {
        const obj = buildDecisionBriefJson(moduleKey, getInput(), getResult(), { lang: ctx.lang });
        download(`earnerer-v4-${moduleKey}-brief-${stamp()}.json`, 'application/json;charset=utf-8', JSON.stringify(obj, null, 2));
        ctx.toast(ctx.t('labExportedJson'));
      },
    }, ctx.t('labExportJson')),
    el('button', {
      type: 'button',
      class: 'btn-s',
      id: `lab-exp-csv-${moduleKey}`,
      onclick: () => {
        const csv = buildDecisionCsv(moduleKey, getInput(), getResult());
        download(`earnerer-v4-${moduleKey}-stress-${stamp()}.csv`, 'text/csv;charset=utf-8', csv);
        ctx.toast(ctx.t('labExportedCsv'));
      },
    }, ctx.t('labExportCsv')),
    el('button', {
      type: 'button',
      class: 'btn-s',
      id: `lab-reset-${moduleKey}`,
      onclick: onReset,
    }, ctx.t('labResetSynthetic'))
  );
}

function validationBanner(ctx, errorCode) {
  const key = 'labErr_' + errorCode;
  return el('div', { class: 'note warn', role: 'alert', id: 'lab-validation-msg' },
    el('strong', null, 'N/A — '),
    ctx.t(key)
  );
}

// ============================================================================
// MODULE 1 VIEW: Points & Airdrop EV Stress Tester
// ============================================================================
function renderAirdropModule(ctx) {
  const st = ctx.lab.airdrop;
  const outBox = el('div', { class: 'calc-out', id: 'lab-airdrop-out' });

  const renderOut = () => {
    clear(outBox);
    const r = calcAirdropEV(st);
    if (!r.valid) {
      outBox.append(validationBanner(ctx, r.errorCode));
      return;
    }
    const { bear, base, bull } = r.scenarios;
    outBox.append(
      el('div', { class: 'stats lab-stats' },
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labAdOutShare')),
          el('b', null, fmtPct(r.userSharePct, r.userSharePct < 0.01 ? 6 : 4)),
          el('span', { class: 'mono muted' }, st.mode === 'tvl' ? ctx.t('labAdModeTvl') : ctx.t('labAdModePoints'))
        ),
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labAdOutBreakEven')),
          el('b', null, r.breakEvenFdv == null ? 'N/A' : fmtUsdCompact(r.breakEvenFdv, ctx.lang)),
          el('span', { class: 'mono muted' }, ctx.t('labAdOutDrag', { v: fmtUsd(r.totalDragUsd, ctx.lang) }))
        ),
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labAdOutBaseNet')),
          el('b', { class: base.netVsOppCostUsd >= 0 ? 'pos-t' : 'neg-t' }, fmtUsd(base.netVsOppCostUsd, ctx.lang, true)),
          el('span', { class: 'mono muted' }, ctx.t('labAdOutOppCost', { o: fmtUsd(r.oppCostUsd, ctx.lang), f: fmtUsd(r.frictionUsd, ctx.lang) }))
        )
      ),
      el('section', { class: 'block' },
        sectionHead('h3', ctx.t('labAdScenTitle')),
        el('div', { class: 'tablewrap', tabindex: '0', role: 'region', 'aria-label': ctx.t('labAdScenTitle') },
          el('table', { 'aria-label': ctx.t('labAdScenTitle') },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col' }, ctx.t('labColScenario')),
              el('th', { scope: 'col', class: 'num' }, 'FDV (USD)'),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labAdColGross')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labAdColNetFriction')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labAdColNetVsOpp')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labAdColPeriodRet'))
            )),
            el('tbody', null, [['bear', 'labBear', bear], ['base', 'labBase', base], ['bull', 'labBull', bull]].map(([, lblKey, sc]) =>
              el('tr', null,
                el('th', { scope: 'row' }, ctx.t(lblKey)),
                el('td', { class: 'num mono' }, fmtUsdCompact(sc.fdv, ctx.lang)),
                el('td', { class: 'num mono' }, fmtUsd(sc.grossUsd, ctx.lang)),
                el('td', { class: 'num ' + valClass(sc.netAfterFrictionUsd) }, fmtUsd(sc.netAfterFrictionUsd, ctx.lang, true)),
                el('td', { class: 'num ' + valClass(sc.netVsOppCostUsd) }, fmtUsd(sc.netVsOppCostUsd, ctx.lang, true)),
                el('td', { class: 'num ' + valClass(sc.periodReturnPct) }, fmtPct(sc.periodReturnPct, 2, true))
              )
            ))
          )
        )
      ),
      el('section', { class: 'block' },
        sectionHead('h3', ctx.t('labAdSensTitle'), ctx.t('labAdSensAside')),
        el('div', { class: 'tablewrap', tabindex: '0', role: 'region', 'aria-label': ctx.t('labAdSensTitle') },
          el('table', { 'aria-label': ctx.t('labAdSensTitle') },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col' }, ctx.t('labAdColPoolMult')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labAdColAdjShare')),
              el('th', { scope: 'col', class: 'num' }, `${ctx.t('labBear')} (${fmtUsdCompact(bear.fdv, ctx.lang)})`),
              el('th', { scope: 'col', class: 'num' }, `${ctx.t('labBase')} (${fmtUsdCompact(base.fdv, ctx.lang)})`),
              el('th', { scope: 'col', class: 'num' }, `${ctx.t('labBull')} (${fmtUsdCompact(bull.fdv, ctx.lang)})`)
            )),
            el('tbody', null, r.sensitivity.map((row) =>
              el('tr', null,
                el('th', { scope: 'row', class: 'mono' }, `${row.poolMultiplier}×`),
                el('td', { class: 'num mono' }, fmtPct(row.adjustedSharePct, row.adjustedSharePct < 0.01 ? 6 : 4)),
                el('td', { class: 'num ' + valClass(row.bear.netVsOppCostUsd) }, fmtUsd(row.bear.netVsOppCostUsd, ctx.lang, true)),
                el('td', { class: 'num ' + valClass(row.base.netVsOppCostUsd) }, fmtUsd(row.base.netVsOppCostUsd, ctx.lang, true)),
                el('td', { class: 'num ' + valClass(row.bull.netVsOppCostUsd) }, fmtUsd(row.bull.netVsOppCostUsd, ctx.lang, true))
              )
            ))
          )
        )
      )
    );
  };

  const numFld = (id, key, prop, step = 'any') => el('div', { class: 'fld' },
    el('label', { class: 'lbl', for: id }, ctx.t(key)),
    el('input', {
      id,
      type: 'number',
      step,
      min: 0,
      value: st[prop],
      oninput: (e) => {
        st[prop] = e.target.value;
        ctx.saveLab();
        renderOut();
      },
    })
  );

  renderOut();

  return el('div', { class: 'calc' },
    renderLabBanners(ctx, 'labAdNoGuarantee'),
    el('div', { class: 'lab-split' },
      el('div', { class: 'lab-controls' },
        el('div', { class: 'grid2' },
          el('div', { class: 'fld' },
            el('label', { class: 'lbl', for: 'ad-mode' }, ctx.t('labAdModeLbl')),
            el('select', {
              id: 'ad-mode',
              onchange: (e) => {
                st.mode = e.target.value;
                ctx.saveLab();
                ctx.rerender();
              },
            },
              el('option', { value: 'tvl', selected: st.mode === 'tvl' }, ctx.t('labAdModeTvl')),
              el('option', { value: 'points', selected: st.mode === 'points' }, ctx.t('labAdModePoints'))
            )
          ),
          numFld('ad-share', 'labAdCommShare', 'communitySharePct', '0.1'),
          numFld('ad-fdv-bear', 'labAdFdvBear', 'fdvBear', '1000000'),
          numFld('ad-fdv-base', 'labAdFdvBase', 'fdvBase', '1000000'),
          numFld('ad-fdv-bull', 'labAdFdvBull', 'fdvBull', '1000000'),
          st.mode === 'tvl'
            ? numFld('ad-pool-tvl', 'labAdTotalTvl', 'totalPoolTvl', '100000')
            : numFld('ad-total-pts', 'labAdTotalPts', 'totalPoints', '1000'),
          numFld('ad-user-cap', 'labAdUserCap', 'userCapital', '100'),
          st.mode === 'points' ? numFld('ad-user-pts', 'labAdUserPts', 'userPoints', '100') : null,
          numFld('ad-days', 'labAdDays', 'durationDays', '1'),
          numFld('ad-fric', 'labAdFriction', 'frictionUsd', '1'),
          numFld('ad-opp', 'labAdOppApr', 'oppCostAprPct', '0.1')
        ),
        renderExportBar(ctx, 'airdrop', () => ({ ...st }), () => calcAirdropEV(st), () => {
          ctx.lab.airdrop = { ...DEFAULT_AIRDROP_INPUT };
          ctx.saveLab();
          ctx.rerender();
          ctx.toast(ctx.t('labResetDone'));
        })
      ),
      outBox
    )
  );
}

// ============================================================================
// MODULE 2 VIEW: Incentive Dilution & Real Yield Decomposer
// ============================================================================
function renderDilutionModule(ctx) {
  const st = ctx.lab.dilution;
  const outBox = el('div', { class: 'calc-out', id: 'lab-dilution-out' });

  const renderOut = () => {
    clear(outBox);
    const r = calcIncentiveDilution(st);
    if (!r.valid) {
      outBox.append(validationBanner(ctx, r.errorCode));
      return;
    }
    outBox.append(
      el('div', { class: 'stats lab-stats' },
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labDilPreVsPost')),
          el('b', null, `${fmtPct(r.preEntryIncentiveAprPct)} → ${fmtPct(r.postEntryIncentiveAprPct)}`),
          el('span', { class: 'mono muted' }, ctx.t('labDilSelfDrop', {
            pp: r.selfDilutionAprDropPp == null ? 'N/A' : `${r.selfDilutionAprDropPp.toFixed(2)} pp`,
            sh: fmtPct(r.userPoolSharePct, 2),
          }))
        ),
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labDilSplit')),
          el('b', null, `${fmtPct(r.organicSharePct, 1)} / ${fmtPct(r.incentiveSharePct, 1)}`),
          el('span', { class: 'mono muted' }, ctx.t('labDilSplitSub', {
            o: fmtUsd(r.organicPeriodUsd, ctx.lang),
            i: fmtUsd(r.incentivePeriodUsd, ctx.lang),
          }))
        ),
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labDilBreakEven')),
          el('b', null, r.breakEvenDays == null ? 'N/A' : `${fmtNum(r.breakEvenDays, ctx.lang, 1)} ${ctx.t('labDaysUnit')}`),
          el('span', { class: 'mono muted' }, ctx.t('labDilFricSub', {
            f: fmtUsd(r.frictionUsd, ctx.lang),
            n: fmtUsd(r.netPeriodUsd, ctx.lang, true),
          }))
        )
      ),
      el('section', { class: 'block' },
        sectionHead('h3', ctx.t('labDilPriceTitle')),
        el('div', { class: 'tablewrap', tabindex: '0', role: 'region', 'aria-label': ctx.t('labDilPriceTitle') },
          el('table', { 'aria-label': ctx.t('labDilPriceTitle') },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col' }, ctx.t('labDilColStress')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labDilColIncApr')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labDilColTotApr')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labDilColNetUsd')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labDilColEffApr')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labDilColBeDays'))
            )),
            el('tbody', null, r.priceScenarios.map((ps) =>
              el('tr', null,
                el('th', { scope: 'row', class: 'mono' }, `${ps.priceStressPct > 0 ? '+' : ''}${ps.priceStressPct}%`),
                el('td', { class: 'num mono' }, fmtPct(ps.stressedIncentiveAprPct)),
                el('td', { class: 'num mono' }, fmtPct(ps.stressedTotalAprPct)),
                el('td', { class: 'num ' + valClass(ps.stressedNetUsd) }, fmtUsd(ps.stressedNetUsd, ctx.lang, true)),
                el('td', { class: 'num ' + valClass(ps.stressedEffectiveAprPct) }, fmtPct(ps.stressedEffectiveAprPct, 2, true)),
                el('td', { class: 'num mono' }, ps.stressedBreakEvenDays == null ? 'N/A' : fmtNum(ps.stressedBreakEvenDays, ctx.lang, 1))
              )
            ))
          )
        )
      ),
      el('section', { class: 'block' },
        sectionHead('h3', ctx.t('labDilMatrixTitle'), ctx.t('labDilMatrixAside')),
        el('div', { class: 'tablewrap', tabindex: '0', role: 'region', 'aria-label': ctx.t('labDilMatrixTitle') },
          el('table', { 'aria-label': ctx.t('labDilMatrixTitle') },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col' }, ctx.t('labDilColExtraTvl')),
              ...r.priceScenarios.map((ps) =>
                el('th', { scope: 'col', class: 'num' }, `${ctx.t('labDilToken')} ${ps.priceStressPct > 0 ? '+' : ''}${ps.priceStressPct}%`)
              )
            )),
            el('tbody', null, r.matrix.map((row) =>
              el('tr', null,
                el('th', { scope: 'row', class: 'mono' }, `+${row.extraTvlPct}% (${fmtUsdCompact(row.scenarioTvl, ctx.lang)})`),
                ...row.cells.map((c) =>
                  el('td', { class: 'num ' + valClass(c.scenarioNetUsd) },
                    `${fmtUsd(c.scenarioNetUsd, ctx.lang, true)} (${fmtPct(c.scenarioNetReturnPct, 2, true)})`
                  )
                )
              )
            ))
          )
        )
      )
    );
  };

  const numFld = (id, key, prop, step = 'any') => el('div', { class: 'fld' },
    el('label', { class: 'lbl', for: id }, ctx.t(key)),
    el('input', {
      id,
      type: 'number',
      step,
      min: 0,
      value: st[prop],
      oninput: (e) => {
        st[prop] = e.target.value;
        ctx.saveLab();
        renderOut();
      },
    })
  );

  renderOut();

  return el('div', { class: 'calc' },
    renderLabBanners(ctx),
    el('div', { class: 'lab-split' },
      el('div', { class: 'lab-controls' },
        el('div', { class: 'grid2' },
          numFld('dil-tvl', 'labDilTvl', 'currentPoolTvl', '10000'),
          numFld('dil-org', 'labDilOrgApr', 'organicBaseAprPct', '0.1'),
          numFld('dil-bud', 'labDilDailyBudget', 'dailyIncentiveBudgetUsd', '100'),
          numFld('dil-dep', 'labDilUserDep', 'userDepositUsd', '1000'),
          el('div', { class: 'fld' },
            el('label', { class: 'lbl', for: 'dil-days' }, ctx.t('labDilDays')),
            el('div', { class: 'preset-row' },
              el('input', {
                id: 'dil-days',
                type: 'number',
                step: '1',
                min: 1,
                value: st.holdingDays,
                oninput: (e) => {
                  st.holdingDays = e.target.value;
                  ctx.saveLab();
                  renderOut();
                },
              }),
              ...[7, 30, 90].map((d) => el('button', {
                type: 'button',
                class: 'btn-s mono',
                'aria-pressed': Number(st.holdingDays) === d ? 'true' : 'false',
                onclick: () => {
                  st.holdingDays = d;
                  ctx.saveLab();
                  ctx.rerender();
                },
              }, `${d}d`))
            )
          ),
          numFld('dil-fric', 'labDilFrictionPct', 'frictionPct', '0.05')
        ),
        renderExportBar(ctx, 'dilution', () => ({ ...st }), () => calcIncentiveDilution(st), () => {
          ctx.lab.dilution = { ...DEFAULT_DILUTION_INPUT, priceStressPcts: [...DEFAULT_DILUTION_INPUT.priceStressPcts] };
          ctx.saveLab();
          ctx.rerender();
          ctx.toast(ctx.t('labResetDone'));
        })
      ),
      outBox
    )
  );
}

// ============================================================================
// MODULE 3 VIEW: Token Unlock, Emission & Buyback Reality Desk
// ============================================================================
function renderUnlockModule(ctx) {
  const st = ctx.lab.unlock;
  const outBox = el('div', { class: 'calc-out', id: 'lab-unlock-out' });

  const renderOut = () => {
    clear(outBox);
    const r = calcUnlockBuyback(st);
    if (!r.valid) {
      outBox.append(validationBanner(ctx, r.errorCode));
      return;
    }
    if (r.unlockExceedsLocked) {
      outBox.append(el('p', { class: 'note warn' }, ctx.t('labUnlExceedsLocked')));
    }
    outBox.append(
      el('div', { class: 'stats lab-stats' },
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labUnlGrossGap')),
          el('b', { class: r.grossNominalGapUsd >= 0 ? 'pos-t' : 'neg-t' }, fmtUsdCompact(r.grossNominalGapUsd, ctx.lang)),
          el('span', { class: 'mono muted' }, ctx.t('labUnlGapSub', {
            bb: fmtUsdCompact(Number(st.buybackBudgetUsd), ctx.lang),
            un: fmtUsdCompact(r.unlockNominalUsd, ctx.lang),
          }))
        ),
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labUnlDilution')),
          el('b', null, fmtPct(r.circulatingDilutionPct, 2)),
          el('span', { class: 'mono muted' }, ctx.t('labUnlDilSub', {
            ann: fmtPct(r.annualizedDilutionPct, 1),
            fl: fmtPct(r.floatPct, 1),
          }))
        ),
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('labUnlCoverage')),
          el('b', null, r.buybackCoveragePct == null ? 'N/A' : fmtPct(r.buybackCoveragePct, 1)),
          el('span', { class: 'mono muted' }, ctx.t('labUnlCovSub', {
            mc: fmtUsdCompact(r.circulatingMcapUsd, ctx.lang),
            fdv: fmtUsdCompact(r.fdvUsd, ctx.lang),
          }))
        )
      ),
      el('section', { class: 'block' },
        sectionHead('h3', ctx.t('labUnlMatrixTitle'), ctx.t('labUnlMatrixAside')),
        el('div', { class: 'tablewrap', tabindex: '0', role: 'region', 'aria-label': ctx.t('labUnlMatrixTitle') },
          el('table', { 'aria-label': ctx.t('labUnlMatrixTitle') },
            el('thead', null, el('tr', null,
              el('th', { scope: 'col' }, ctx.t('labUnlColSellPct')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labUnlColStressSell')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labUnlColBear')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labUnlColBase')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labUnlColBull')),
              el('th', { scope: 'col', class: 'num' }, ctx.t('labUnlColBaseCov'))
            )),
            el('tbody', null, r.matrix.map((row) =>
              el('tr', null,
                el('th', { scope: 'row', class: 'mono' }, `${row.sellThroughPct}%`),
                el('td', { class: 'num mono' }, fmtUsdCompact(row.stressedSellUsd, ctx.lang)),
                el('td', { class: 'num ' + valClass(row.bear.netNominalBalanceUsd) }, fmtUsdCompact(row.bear.netNominalBalanceUsd, ctx.lang)),
                el('td', { class: 'num ' + valClass(row.base.netNominalBalanceUsd) }, fmtUsdCompact(row.base.netNominalBalanceUsd, ctx.lang)),
                el('td', { class: 'num ' + valClass(row.bull.netNominalBalanceUsd) }, fmtUsdCompact(row.bull.netNominalBalanceUsd, ctx.lang)),
                el('td', { class: 'num mono' }, row.base.coveragePct == null ? 'N/A' : fmtPct(row.base.coveragePct, 1))
              )
            ))
          )
        )
      )
    );
  };

  const numFld = (id, key, prop, step = 'any') => el('div', { class: 'fld' },
    el('label', { class: 'lbl', for: id }, ctx.t(key)),
    el('input', {
      id,
      type: 'number',
      step,
      min: 0,
      value: st[prop],
      oninput: (e) => {
        st[prop] = e.target.value;
        ctx.saveLab();
        renderOut();
      },
    })
  );

  renderOut();

  return el('div', { class: 'calc' },
    renderLabBanners(ctx, 'labUnlAccountingNotice'),
    el('div', { class: 'lab-split' },
      el('div', { class: 'lab-controls' },
        el('div', { class: 'grid2' },
          numFld('unl-circ', 'labUnlCirc', 'circulatingSupply', '1000000'),
          numFld('unl-tot', 'labUnlTotal', 'totalSupply', '1000000'),
          numFld('unl-px', 'labUnlPrice', 'referencePriceUsd', '0.01'),
          el('div', { class: 'fld' },
            el('label', { class: 'lbl', for: 'unl-days' }, ctx.t('labUnlDays')),
            el('div', { class: 'preset-row' },
              el('input', {
                id: 'unl-days',
                type: 'number',
                step: '1',
                min: 1,
                value: st.periodDays,
                oninput: (e) => {
                  st.periodDays = e.target.value;
                  ctx.saveLab();
                  renderOut();
                },
              }),
              ...[30, 90, 365].map((d) => el('button', {
                type: 'button',
                class: 'btn-s mono',
                'aria-pressed': Number(st.periodDays) === d ? 'true' : 'false',
                onclick: () => {
                  st.periodDays = d;
                  ctx.saveLab();
                  ctx.rerender();
                },
              }, `${d}d`))
            )
          ),
          numFld('unl-tok', 'labUnlTokens', 'unlockTokens', '1000000'),
          numFld('unl-bb', 'labUnlBuyback', 'buybackBudgetUsd', '100000')
        ),
        renderExportBar(ctx, 'unlock', () => ({ ...st }), () => calcUnlockBuyback(st), () => {
          ctx.lab.unlock = { ...DEFAULT_UNLOCK_INPUT, sellThroughPcts: [...DEFAULT_UNLOCK_INPUT.sellThroughPcts] };
          ctx.saveLab();
          ctx.rerender();
          ctx.toast(ctx.t('labResetDone'));
        })
      ),
      outBox
    )
  );
}

// ============================================================================
// MAIN DECISION LAB VIEW
// ============================================================================
export function decisionLabView(ctx) {
  const sub = ['airdrop', 'dilution', 'unlock'].includes(ctx.labSub) ? ctx.labSub : 'airdrop';
  const subBar = el('div', { class: 'subtabs', role: 'group', 'aria-label': ctx.t('labTitle') },
    ['airdrop', 'dilution', 'unlock'].map((k) =>
      el('button', {
        type: 'button',
        'data-lab-sub': k,
        'aria-pressed': sub === k ? 'true' : 'false',
        onclick: () => ctx.nav(`lab&sub=${k}`),
      }, ctx.t('lsub_' + k))
    )
  );

  let body;
  if (sub === 'dilution') body = renderDilutionModule(ctx);
  else if (sub === 'unlock') body = renderUnlockModule(ctx);
  else body = renderAirdropModule(ctx);

  return el('div', { class: 'page' },
    el('div', { class: 'dateline' }, el('p', { class: 'mono muted' }, ctx.t('labKicker'))),
    el('h1', null, ctx.t('labTitle')),
    el('p', { class: 'lede' }, ctx.t('labLede')),
    subBar,
    body
  );
}
