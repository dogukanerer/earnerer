// All 9 EarnErer V3.2 views. Zero innerHTML — safe DOM builder only.
import { el, extLink, clear, download } from './dom.js';
import {
  REWARD_MODELS, ASSETS, DEFAULT_FILTERS, filterOpps, sortOpps, rankMatches,
  calcReward, calcAgentProfit, calcX402Scenario, summarizeManualQuotes,
  validateLogEntry, importWorkspace, buildCSV, buildICS, formatAsset, formatInt
} from './logic.js';
import {
  CATS, oppRow, sectionHead, empty, fmtDate, ago, title,
  statusSelect, rightsBadge, transportBadge, kv
} from './ui.js';
import { decisionLabView } from './decision_lab_view.js';

export function lab(ctx) {
  return decisionLabView(ctx);
}

const PORTAL_URLS = {
  immunefi: 'https://immunefi.com/',
  cantina: 'https://cantina.xyz/',
  sherlock: 'https://audits.sherlock.xyz/contests',
  virtuals_acp: 'https://app.virtuals.io/',
  bountycaster: 'https://www.bountycaster.xyz/',
  basebounty: 'https://www.basebounty.app/'
};

function cleanSourceStatusBadge(ctx, s) {
  if (s.source_id === 'growthepie_base_chain') {
    const ts = s.transportState;
    if (ts === 'FEED_VERIFIED') return el('span', { class: 'tag tag-ok' }, ctx.t('srcBadgeActive'));
    if (ts === 'FEED_STALE' || ts === 'STALE' || ts === 'DEGRADED') return el('span', { class: 'tag tag-warn' }, ctx.t('srcBadgeStale'));
    if (ts === 'FEED_DISABLED_RIGHTS') return el('span', { class: 'tag tag-bad' }, ctx.t('srcBadgeDisabled'));
    return el('span', { class: 'tag tag-warn' }, ctx.t('srcBadgeUnavailable'));
  }
  if (s.rightsState === 'OWN_ORIGINAL') return el('span', { class: 'tag tag-ok' }, ctx.t('srcBadgeOriginal'));
  return el('span', { class: 'tag tag-ref' }, ctx.t('srcBadgePortal'));
}

function visibleSources(ctx) {
  return (ctx.statusDoc?.sources || []).filter((s) => s.rightsState !== 'DISABLED_RIGHTS');
}

const SKILLS = ['Solidity', 'TypeScript', 'Python', 'AI / Agents', 'Security / Audits', 'Writing', 'Design', 'Video', 'Community', 'Testing'];

function fmtPct(v) {
  if (v == null || !Number.isFinite(v)) return '—';
  return `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`;
}

function renderSparkBars(series, lang) {
  const valid = (series || []).filter((d) => d && d.value != null);
  if (!valid.length) return null;
  const max = Math.max(...valid.map((d) => d.value), 1);
  return el('div', { class: 'bars', role: 'img', 'aria-label': '30-day complete UTC daily trend' },
    (series || []).slice(-14).map((d) => {
      const h = d.value == null ? 0 : Math.max(4, Math.round((d.value / max) * 76));
      return el('div', { class: 'bar', title: `${d.date}: ${d.value == null ? 'missing' : formatInt(d.value, lang)}` },
        el('i', { style: `height:${h}px;opacity:${d.value == null ? 0.2 : 1}` }),
        el('span', { class: 'mono muted' }, d.date.slice(5))
      );
    })
  );
}

// ---------- 1. TODAY ----------
export function today(ctx) {
  const ns = ctx.data.networkSummary || {};
  const tx = ns.metrics?.txcount;
  const daa = ns.metrics?.daa;
  const routes = ctx.data.routes.filter((r) => r.status !== 'closed');
  const brief = ctx.brief || ctx.data.brief;

  const netBlock = el('section', { class: 'block' }, sectionHead('h2', ctx.t('netActivityTitle'), ctx.t('netActivityAside')));
  if (ns.transportState === 'FEED_STALE' || ns.transportState === 'STALE' || ns.transportState === 'DEGRADED') {
    const reasonTxt = ns.staleReason || (ns.freshnessIssues || []).join('; ') || `${ns.staleAgeHours ?? '?'}h`;
    netBlock.append(el('p', { class: 'note warn' }, ctx.t('netStaleWarn', { state: ns.transportState, reason: reasonTxt })));
  }
  if ((ns.transportState === 'FEED_VERIFIED' || ns.transportState === 'FEED_STALE' || ns.transportState === 'STALE' || ns.transportState === 'DEGRADED') && tx && daa) {
    const daa7Avg = daa.window7d?.currentAvg != null ? formatInt(daa.window7d.currentAvg, ctx.lang) : '—';
    const daa30Avg = daa.window30d?.currentAvg != null ? formatInt(daa.window30d.currentAvg, ctx.lang) : '—';
    netBlock.append(
      el('div', { class: 'stats' },
        el('div', { class: 'stat' },
          el('span', { class: 'mono muted' }, ctx.t('netTxLabel')),
          el('b', null, formatInt(tx.latestCompleteDay?.value, ctx.lang)),
          el('span', { class: 'mono muted' }, `${tx.latestCompleteDay?.date || '—'} · ${ctx.t('net7dLabel')}: ${fmtPct(tx.window7d?.pctChange)}`)
        ),
        el('div', { class: 'stat', title: ctx.t('netDaaAvgTooltip') },
          el('span', { class: 'mono muted' }, ctx.t('netDaaLabel')),
          el('b', null, formatInt(daa.latestCompleteDay?.value, ctx.lang)),
          el('span', { class: 'mono muted' }, `${daa.latestCompleteDay?.date || '—'} · ${ctx.t('netDaaAvg7d', { v: daa7Avg, p: fmtPct(daa.window7d?.pctChange) })}`)
        ),
        el('div', { class: 'stat', title: ctx.t('netDaaAvgTooltip') },
          el('span', { class: 'mono muted' }, ctx.t('net30dLabel')),
          el('b', null, fmtPct(tx.window30d?.pctChange)),
          el('span', { class: 'mono muted' }, ctx.t('net30dSub', { v: daa30Avg, p: fmtPct(daa.window30d?.pctChange) }))
        )
      ),
      renderSparkBars(tx.sparkline30d, ctx.lang),
      el('p', { class: 'note' },
        el('strong', null, ns.license?.attribution || 'Source: growthepie (https://www.growthepie.com), CC BY 4.0.'),
        ' ',
        ctx.t('netCaveat')
      )
    );
  } else {
    netBlock.append(el('p', { class: 'note warn' }, ctx.t('netUnavailable', { state: ns.transportState || 'UNAVAILABLE' })));
  }

  const labLaunchBlock = el('section', { class: 'block' },
    sectionHead('h2', ctx.t('todayLabTitle'), ctx.t('todayLabAside')),
    el('p', { class: 'muted' }, ctx.t('todayLabDesc')),
    el('div', { class: 'btnrow' },
      el('button', { type: 'button', class: 'btn', onclick: () => ctx.nav('lab&sub=airdrop') }, ctx.t('todayLabCta1')),
      el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.nav('lab&sub=dilution') }, ctx.t('todayLabCta2')),
      el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.nav('lab&sub=unlock') }, ctx.t('todayLabCta3'))
    )
  );

  const briefBlock = brief ? el('section', { class: 'block' },
    sectionHead('h2', ctx.t('briefTitle'), brief.date),
    el('p', null, ctx.lang === 'tr' ? brief.summary_tr : brief.summary),
    el('div', { class: 'btnrow' },
      el('a', { class: 'btn-s', href: './atom.xml', target: '_blank', rel: 'noopener noreferrer' }, ctx.t('briefAtom') + ' ↗'),
      el('a', { class: 'btn-s', href: './api/v3/index.json', target: '_blank', rel: 'noopener noreferrer' }, ctx.t('briefApi') + ' ↗')
    )
  ) : null;

  const featured = routes.slice(0, 6);
  const routesBlock = el('section', { class: 'block' },
    sectionHead('h2', ctx.t('featuredRoutesTitle'), ctx.t('featuredRoutesAside', { n: routes.length })),
    el('div', { class: 'rows' }, featured.map((o) => oppRow(ctx, o))),
    el('div', { class: 'btnrow' },
      el('button', { type: 'button', class: 'btn', onclick: () => ctx.nav('explore') }, ctx.t('seeAllRoutes'))
    )
  );

  // Right rail: personal deadlines + source rights & health
  const deadlines = Object.entries(ctx.ws.saved)
    .filter(([, s]) => s && s.myDeadline)
    .sort((a, b) => a[1].myDeadline.localeCompare(b[1].myDeadline))
    .slice(0, 5);
  const dlCard = el('div', { class: 'rail' },
    el('h2', { class: 'rail-h' }, ctx.t('yourDeadlinesTitle')),
    deadlines.length
      ? el('ul', { class: 'plain evs' }, deadlines.map(([id, s]) =>
        el('li', null,
          el('div', { class: 'mono muted' }, s.myDeadline),
          el('button', { type: 'button', class: 'linkbtn', onclick: () => ctx.openOpp(id) }, s.title || id)
        )
      ))
      : el('p', { class: 'muted' }, ctx.t('noDeadlinesYet'))
  );

  const sources = visibleSources(ctx).slice(0, 9);
  const healthCard = el('div', { class: 'rail block' },
    el('h2', { class: 'rail-h' }, ctx.t('healthRailTitle')),
    el('ul', { class: 'plain health' }, sources.map((s) => {
      const activeOk = s.transportState === 'FEED_VERIFIED' || s.transportState === 'LOCAL_VALIDATED';
      const isPortal = s.rightsState === 'LINK_ONLY';
      return el('li', null,
        el('span', { class: 'dot' + (activeOk ? '' : isPortal ? ' muted' : ' bad'), 'aria-hidden': 'true' }),
        el('span', null, s.name),
        cleanSourceStatusBadge(ctx, s)
      );
    })),
    el('div', { class: 'btnrow' },
      el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.nav('index&sub=sources') }, ctx.t('viewFullPolicy'))
    )
  );

  return el('div', { class: 'page' },
    el('div', { class: 'dateline' }, el('p', { class: 'mono muted' }, ctx.t('todayKicker'))),
    el('h1', null, ctx.t('todayTitle')),
    el('p', { class: 'lede' }, ctx.t('todayLede')),
    el('div', { class: 'cols' },
      el('div', { class: 'main-col' }, netBlock, labLaunchBlock, briefBlock, routesBlock),
      el('aside', { class: 'side' }, dlCard, healthCard)
    )
  );
}

// ---------- 2. EXPLORE ----------
export function explore(ctx) {
  const f = ctx.filters;
  const all = ctx.allOpps();
  const filtered = sortOpps(filterOpps(all, f, ctx.lang), f.sort, ctx.lang);

  const setF = (patch) => { Object.assign(ctx.filters, patch); ctx.rerender(); };

  const filterPanel = el('details', { class: 'filters', open: true },
    el('summary', null, ctx.t('filtersSummary')),
    el('div', { class: 'f-body' },
      el('div', { class: 'fld' },
        el('label', { class: 'lbl', for: 'q' }, ctx.t('searchLabel')),
        el('input', {
          id: 'q', type: 'search', value: f.q, placeholder: ctx.t('searchPlaceholder'),
          oninput: (e) => { ctx.filters.q = e.target.value; ctx.rerender(); setTimeout(() => { const elq = document.getElementById('q'); if (elq) { elq.focus(); elq.setSelectionRange(elq.value.length, elq.value.length); } }, 0); }
        })
      ),
      el('div', { class: 'fld' },
        el('label', { class: 'lbl', for: 'f-type' }, ctx.t('sourceTypeLabel')),
        el('select', { id: 'f-type', onchange: (e) => setF({ type: e.target.value }) },
          ['all', 'routes', 'private'].map((v) => el('option', { value: v, selected: f.type === v }, ctx.t('type_' + v)))
        )
      ),
      el('div', { class: 'fld' },
        el('label', { class: 'lbl', for: 'f-cat' }, ctx.t('category')),
        el('select', { id: 'f-cat', onchange: (e) => setF({ cat: e.target.value }) },
          ['all', ...CATS].map((v) => el('option', { value: v, selected: f.cat === v }, ctx.t('cat_' + v)))
        )
      ),
      el('div', { class: 'fld' },
        el('label', { class: 'lbl', for: 'f-model' }, ctx.t('rewardModel')),
        el('select', { id: 'f-model', onchange: (e) => setF({ model: e.target.value }) },
          ['all', ...REWARD_MODELS].map((v) => el('option', { value: v, selected: f.model === v }, ctx.t('model_' + v)))
        )
      ),
      el('div', { class: 'fld' },
        el('label', { class: 'lbl', for: 'f-sort' }, ctx.t('sortLabel')),
        el('select', { id: 'f-sort', onchange: (e) => setF({ sort: e.target.value }) },
          ['relevance', 'deadline', 'reviewed', 'name'].map((v) => el('option', { value: v, selected: f.sort === v }, ctx.t('sort_' + v)))
        )
      ),
      el('fieldset', null,
        el('legend', null, ctx.t('flagsLegend')),
        ...[
          ['zeroCapital', 'flagZeroCap'],
          ['beginner', 'flagBeginner'],
          ['noFollowers', 'flagNoFollowers'],
          ['noKyc', 'flagNoKyc'],
          ['usdc', 'flagUsdc']
        ].map(([k, lk]) => el('label', { class: 'chk' },
          el('input', { type: 'checkbox', checked: f[k], onchange: (e) => setF({ [k]: e.target.checked }) }),
          ctx.t(lk)
        ))
      ),
      el('div', { class: 'btnrow' },
        el('button', { type: 'button', class: 'btn-s', onclick: () => { ctx.filters = { ...DEFAULT_FILTERS }; ctx.rerender(); } }, ctx.t('resetFilters')),
        el('button', {
          type: 'button', class: 'btn-s',
          onclick: () => {
            ctx.ws.presets.unshift({ name: f.q || ctx.t('cat_' + f.cat), filters: { ...f }, at: new Date().toISOString() });
            ctx.ws.presets = ctx.ws.presets.slice(0, 12);
            ctx.saveWs();
            ctx.toast(ctx.t('presetSaved'));
          }
        }, ctx.t('savePreset'))
      )
    )
  );

  // Add Private Opportunity (local only)
  const privForm = el('details', { class: 'filters', id: 'private-opp-panel' },
    el('summary', null, ctx.t('addPrivateSummary')),
    el('form', {
      class: 'form',
      onsubmit: (e) => {
        e.preventDefault();
        const fd = new FormData(e.target);
        const ok = ctx.addPrivateOpp({
          title: fd.get('title'),
          project: fd.get('project'),
          platform: fd.get('platform'),
          category: fd.get('category'),
          rewardModel: fd.get('rewardModel'),
          rewardLabel: fd.get('rewardLabel'),
          url: fd.get('url'),
          deadline: fd.get('deadline'),
          capitalRequired: fd.get('capitalRequired'),
          skills: String(fd.get('skills') || '').split(',').map((s) => s.trim()).filter(Boolean),
          desc: fd.get('desc'),
          beginnerFriendly: fd.get('beginner') === 'on',
          kycRequired: fd.get('kyc') === 'on'
        });
        if (ok) e.target.reset();
      }
    },
      el('div', { class: 'grid2' },
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-title' }, ctx.t('privTitle')), el('input', { id: 'po-title', name: 'title', type: 'text', required: true, maxlength: 140 })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-proj' }, ctx.t('privProject')), el('input', { id: 'po-proj', name: 'project', type: 'text', maxlength: 80 })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-plat' }, ctx.t('privPlatform')), el('input', { id: 'po-plat', name: 'platform', type: 'text', maxlength: 60 })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-cat' }, ctx.t('category')), el('select', { id: 'po-cat', name: 'category' }, CATS.map((c) => el('option', { value: c }, ctx.t('cat_' + c))))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-mod' }, ctx.t('rewardModel')), el('select', { id: 'po-mod', name: 'rewardModel' }, REWARD_MODELS.map((m) => el('option', { value: m }, ctx.t('model_' + m))))),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-rew' }, ctx.t('privReward')), el('input', { id: 'po-rew', name: 'rewardLabel', type: 'text', maxlength: 80 })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-url' }, ctx.t('privUrl')), el('input', { id: 'po-url', name: 'url', type: 'text', placeholder: 'https://...' })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-dl' }, ctx.t('privDeadline')), el('input', { id: 'po-dl', name: 'deadline', type: 'date' })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-cap' }, ctx.t('privCapital')), el('input', { id: 'po-cap', name: 'capitalRequired', type: 'number', min: 0, step: 'any', value: '0' })),
        el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-sk' }, ctx.t('privSkills')), el('input', { id: 'po-sk', name: 'skills', type: 'text', placeholder: 'Solidity, TypeScript' }))
      ),
      el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'po-desc' }, ctx.t('privDesc')), el('textarea', { id: 'po-desc', name: 'desc', rows: 2, maxlength: 420 })),
      el('div', { class: 'btnrow' },
        el('label', { class: 'chk' }, el('input', { type: 'checkbox', name: 'beginner' }), ctx.t('flagBeginner')),
        el('label', { class: 'chk' }, el('input', { type: 'checkbox', name: 'kyc' }), ctx.t('kyc'))
      ),
      el('div', { class: 'btnrow' }, el('button', { type: 'submit', class: 'btn' }, ctx.t('privSubmit')))
    )
  );

  return el('div', { class: 'page' },
    el('h1', null, ctx.t('exploreTitle')),
    el('p', { class: 'lede' }, ctx.t('exploreLede')),
    el('div', { class: 'cols explore' },
      el('aside', { class: 'side' }, filterPanel),
      el('div', { class: 'main-col' },
        privForm,
        el('div', { class: 'block' },
          sectionHead('h2', ctx.t('resultsCount', { n: filtered.length })),
          filtered.length
            ? el('div', { class: 'rows' }, filtered.map((o) => oppRow(ctx, o)))
            : empty(ctx, 'noResults', el('button', { type: 'button', class: 'btn-s', onclick: () => { ctx.filters = { ...DEFAULT_FILTERS }; ctx.rerender(); } }, ctx.t('resetFilters')))
        )
      )
    )
  );
}

// ---------- 3. MATCH ----------
export function match(ctx) {
  const p = ctx.ws.profile || {};
  if (!Array.isArray(p.skills)) p.skills = [];
  const updateP = (patch) => { ctx.ws.profile = { ...p, ...patch }; ctx.saveWs(); ctx.rerender(); };

  const toggleSkill = (s) => {
    const next = p.skills.includes(s) ? p.skills.filter((x) => x !== s) : [...p.skills, s];
    updateP({ skills: next });
  };

  const ranked = rankMatches(ctx.allOpps(), p);

  return el('div', { class: 'page narrow' },
    el('h1', null, ctx.t('matchTitle')),
    el('p', { class: 'lede' }, ctx.t('matchLede')),
    el('div', { class: 'form' },
      el('div', { class: 'fld' },
        el('span', { class: 'lbl' }, ctx.t('matchSkills')),
        el('div', { class: 'chips' }, SKILLS.map((s) =>
          el('button', { type: 'button', class: 'chip', 'aria-pressed': p.skills.includes(s) ? 'true' : 'false', onclick: () => toggleSkill(s) }, s)
        ))
      ),
      el('div', { class: 'grid2' },
        el('div', { class: 'fld' },
          el('label', { class: 'lbl', for: 'm-cap' }, ctx.t('matchCapital')),
          el('input', { id: 'm-cap', type: 'number', min: 0, value: p.capital ?? '', onchange: (e) => updateP({ capital: e.target.value === '' ? '' : Number(e.target.value) }) })
        ),
        el('div', { class: 'fld' },
          el('label', { class: 'lbl', for: 'm-aud' }, ctx.t('matchAudience')),
          el('input', { id: 'm-aud', type: 'number', min: 0, value: p.audience ?? '', onchange: (e) => updateP({ audience: e.target.value === '' ? '' : Number(e.target.value) }) })
        ),
        el('div', { class: 'fld' },
          el('label', { class: 'lbl', for: 'm-lvl' }, ctx.t('matchLevel')),
          el('select', { id: 'm-lvl', onchange: (e) => updateP({ level: e.target.value }) },
            [['', 'level_any'], ['beginner', 'level_beginner'], ['intermediate', 'level_intermediate'], ['advanced', 'level_advanced']].map(([v, k]) =>
              el('option', { value: v, selected: (p.level || '') === v }, ctx.t(k))
            )
          )
        ),
        el('label', { class: 'chk', style: 'align-self:end' },
          el('input', { type: 'checkbox', checked: p.kycOk !== false, onchange: (e) => updateP({ kycOk: e.target.checked }) }),
          ctx.t('matchKycOk')
        )
      )
    ),
    el('div', { class: 'rows' }, ranked.map(({ o, m }) => {
      const box = el('article', { class: 'row match' },
        el('div', { class: 'row-main' },
          el('div', { class: 'row-meta mono' }, el('span', { class: 'plat' }, o.platform || o.project), rightsBadge(ctx, o.rightsState)),
          el('h3', { class: 'row-title' }, el('button', { type: 'button', class: 'linkbtn', onclick: () => ctx.openOpp(o.id) }, title(ctx, o))),
          el('p', { class: 'score' }, m.score ? ctx.t('matchScore', { m: m.score.matched, o: m.score.of }) : ctx.t('matchNeedMore')),
          el('div', { class: 'crit' },
            ...m.matched.map((x) => el('span', { class: 'yes' }, `✓ ${x.key}${x.detail ? ': ' + x.detail : ''}`)),
            ...m.blockers.map((b) => el('span', { class: 'no' }, `✕ ${ctx.t('matchBlocker', { k: b })}`)),
            ...m.unknown.map((u) => el('span', { class: 'unk' }, `? ${ctx.t('matchUnk', { k: u.key })}`))
          )
        )
      );
      return box;
    }))
  );
}

// ---------- 4. DELTA ----------
export function delta(ctx) {
  const d = ctx.data.delta || {};
  const hist = (ctx.hist?.entries || []).slice().reverse().slice(0, 30);

  return el('div', { class: 'page narrow' },
    el('h1', null, ctx.t('deltaTitle')),
    el('p', { class: 'lede' }, ctx.t('deltaLede')),
    d.isBaseline ? el('p', { class: 'note warn' }, ctx.t('deltaBaseline')) : null,
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('deltaNetTitle'), fmtDate(ctx, d.computedAt, true)),
      (d.networkAdvances?.length || d.networkRevisions?.length)
        ? el('ul', { class: 'plain evs' },
          ...(d.networkAdvances || []).map((a) => el('li', null, `${a.metricName} (${a.date} UTC): ${formatInt(a.value, ctx.lang)}`)),
          ...(d.networkRevisions || []).map((r) => el('li', { class: 'warn-t' }, `Revision ${r.metricId} (${r.date}): ${formatInt(r.previous, ctx.lang)} → ${formatInt(r.current, ctx.lang)}`))
        )
        : el('p', { class: 'muted' }, ctx.t('deltaNoNet'))
    ),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('deltaRoutesTitle')),
      (d.routesAdded?.length || d.routesChanged?.length || d.routesRemoved?.length)
        ? el('ul', { class: 'plain evs' },
          ...(d.routesAdded || []).map((r) => el('li', null, `+ ${ctx.lang === 'tr' ? r.title_tr : r.title}`)),
          ...(d.routesChanged || []).map((r) => el('li', null, `~ ${ctx.lang === 'tr' ? r.title_tr : r.title}`)),
          ...(d.routesRemoved || []).map((r) => el('li', null, `− ${ctx.lang === 'tr' ? r.title_tr : r.title}`))
        )
        : el('p', { class: 'muted' }, ctx.t('deltaNoRoutes'))
    ),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('deltaHistoryTitle')),
      el('div', { class: 'tablewrap' },
        el('table', null,
          el('thead', null, el('tr', null,
            el('th', null, ctx.t('deltaDate')),
            el('th', { class: 'num' }, ctx.t('deltaTx')),
            el('th', { class: 'num' }, ctx.t('deltaDaa')),
            el('th', { class: 'num' }, ctx.t('deltaRoutesCol')),
            el('th', null, ctx.t('deltaStateCol'))
          )),
          el('tbody', null, hist.map((row) => el('tr', null,
            el('td', { class: 'mono' }, row.date),
            el('td', { class: 'num mono' }, row.txcount != null ? formatInt(row.txcount, ctx.lang) : '—'),
            el('td', { class: 'num mono' }, row.daa != null ? formatInt(row.daa, ctx.lang) : '—'),
            el('td', { class: 'num mono' }, formatInt(row.curatedRoutes, ctx.lang)),
            el('td', null, transportBadge(ctx, row.networkTransportState))
          )))
        )
      )
    )
  );
}

// ---------- 5. AGENTS ----------
const profitState = { asset: 'USDC', pricePerJob: 0.5, jobsPerMonth: 400, apiCostPerJob: 0.08, hostingPerMonth: 25, gasFeePerJob: 0.005, platformFeePct: 5, failRatePct: 10, fixedSetupCost: 150 };
const x402State = { pricePerCall: 0.02, callsPerMonth: 5000, facilitatorFeePct: 1, computePerCall: 0.004, monthlyHosting: 20, failRatePct: 5 };

export function agents(ctx) {
  const sub = ctx.agentSub || 'profit';
  const tabs = ['profit', 'compare', 'x402', 'network'];
  const subBar = el('div', { class: 'subtabs' }, tabs.map((k) =>
    el('button', { type: 'button', 'aria-pressed': sub === k ? 'true' : 'false', onclick: () => ctx.nav(`agents&sub=${k}`) }, ctx.t('asub_' + k))
  ));

  let body;
  if (sub === 'profit') {
    const outBox = el('div', { class: 'calc-out' });
    const renderOut = () => {
      clear(outBox);
      const r = calcAgentProfit(profitState);
      if (r.error) { outBox.append(el('p', { class: 'note warn' }, ctx.t('invalidInput'))); return; }
      const fa = (v) => formatAsset(v, r.asset, ctx.lang);
      outBox.append(
        r.unitUnprofitable ? el('p', { class: 'note warn' }, ctx.t('unitUnprofitable')) : null,
        el('div', { class: 'res' }, el('span', null, ctx.t('resPaidJobs')), el('span', { class: 'mono' }, r.effectivePaidJobs.toFixed(1))),
        el('div', { class: 'res' }, el('span', null, ctx.t('resGross')), el('span', { class: 'mono' }, fa(r.assumedGrossRevenue))),
        el('div', { class: 'res' }, el('span', null, ctx.t('resTotalCost')), el('span', { class: 'mono' }, fa(r.totalMonthlyCost))),
        el('div', { class: 'res' }, el('span', null, ctx.t('resWasted')), el('span', { class: 'mono' }, fa(r.wastedFailedCost))),
        el('div', { class: 'res strong' }, el('span', null, ctx.t('resNetProfit')), el('span', { class: 'mono' }, fa(r.estimatedNetProfit))),
        el('div', { class: 'res' }, el('span', null, ctx.t('resMargin')), el('span', { class: 'mono' }, r.marginPct == null ? '—' : `${r.marginPct.toFixed(1)}%`)),
        el('div', { class: 'res' }, el('span', null, ctx.t('resUnitContrib')), el('span', { class: 'mono' }, fa(r.unitContribution))),
        el('div', { class: 'res' }, el('span', null, ctx.t('resBreakEvenJobs')), el('span', { class: 'mono' }, r.breakEvenJobs == null ? '—' : formatInt(r.breakEvenJobs, ctx.lang))),
        el('div', { class: 'res' }, el('span', null, ctx.t('resPayback')), el('span', { class: 'mono' }, r.paybackMonths == null ? '—' : r.paybackMonths.toFixed(1)))
      );
    };
    const fld = (id, key, prop, step = 'any') => el('div', { class: 'fld' },
      el('label', { class: 'lbl', for: id }, ctx.t(key)),
      el('input', { id, type: 'number', step, min: 0, value: profitState[prop], oninput: (e) => { profitState[prop] = e.target.value; renderOut(); } })
    );
    renderOut();
    body = el('div', { class: 'calc' },
      el('p', { class: 'note' }, ctx.t('profitNote')),
      el('div', { class: 'grid2' },
        el('div', { class: 'fld' },
          el('label', { class: 'lbl', for: 'ap-asset' }, ctx.t('assetLabel')),
          el('select', { id: 'ap-asset', onchange: (e) => { profitState.asset = e.target.value; renderOut(); } },
            ASSETS.map((a) => el('option', { value: a, selected: profitState.asset === a }, a))
          )
        ),
        fld('ap-price', 'pPrice', 'pricePerJob'),
        fld('ap-jobs', 'pJobs', 'jobsPerMonth', '1'),
        fld('ap-api', 'pApi', 'apiCostPerJob'),
        fld('ap-host', 'pHost', 'hostingPerMonth'),
        fld('ap-gas', 'pGas', 'gasFeePerJob'),
        fld('ap-fee', 'pFee', 'platformFeePct'),
        fld('ap-fail', 'pFail', 'failRatePct'),
        fld('ap-setup', 'pSetup', 'fixedSetupCost')
      ),
      outBox
    );
  } else if (sub === 'compare') {
    const quotes = ctx.ws.manualQuotes || [];
    const summary = summarizeManualQuotes(quotes);
    body = el('div', null,
      el('p', { class: 'note' }, ctx.t('compareNote')),
      el('form', {
        class: 'form',
        onsubmit: (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          if (ctx.addManualQuote(Object.fromEntries(fd.entries()))) e.target.reset();
        }
      },
        el('div', { class: 'grid2' },
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-s' }, ctx.t('qService')), el('input', { id: 'mq-s', name: 'service', type: 'text', required: true })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-p' }, ctx.t('qProvider')), el('input', { id: 'mq-p', name: 'provider', type: 'text' })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-pr' }, ctx.t('qPrice')), el('input', { id: 'mq-pr', name: 'price', type: 'number', step: 'any', min: 0, required: true })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-a' }, ctx.t('assetLabel')), el('select', { id: 'mq-a', name: 'asset' }, ASSETS.map((a) => el('option', { value: a }, a)))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-u' }, ctx.t('qUnit')), el('select', { id: 'mq-u', name: 'unit' }, ['per_call', 'per_job', 'per_month', 'per_1k_tokens'].map((u) => el('option', { value: u }, u)))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-m' }, ctx.t('qPay')), el('input', { id: 'mq-m', name: 'paymentMethod', type: 'text', value: 'x402 / Base' })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-f' }, ctx.t('qFee')), el('input', { id: 'mq-f', name: 'feePolicy', type: 'text', placeholder: 'e.g. 0% facilitator' })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'mq-d' }, ctx.t('qDate')), el('input', { id: 'mq-d', name: 'observedDate', type: 'date', value: new Date().toISOString().slice(0, 10) }))
        ),
        el('div', { class: 'btnrow' }, el('button', { type: 'submit', class: 'btn' }, ctx.t('qAdd')))
      ),
      summary.length ? el('section', { class: 'block' },
        sectionHead('h2', ctx.t('qSummaryTitle')),
        el('div', { class: 'tablewrap' }, el('table', null,
          el('thead', null, el('tr', null, el('th', null, 'Unit'), el('th', null, 'Asset'), el('th', { class: 'num' }, 'N'), el('th', { class: 'num' }, 'Min'), el('th', { class: 'num' }, 'Median'), el('th', { class: 'num' }, 'Max'))),
          el('tbody', null, summary.map((g) => el('tr', null,
            el('td', { class: 'mono' }, g.unit),
            el('td', { class: 'mono' }, g.asset),
            el('td', { class: 'num mono' }, String(g.count)),
            el('td', { class: 'num mono' }, formatAsset(g.min, g.asset, ctx.lang)),
            el('td', { class: 'num mono' }, formatAsset(g.median, g.asset, ctx.lang)),
            el('td', { class: 'num mono' }, formatAsset(g.max, g.asset, ctx.lang))
          )))
        ))
      ) : null,
      quotes.length ? el('div', { class: 'tablewrap block' }, el('table', null,
        el('thead', null, el('tr', null, el('th', null, 'Service'), el('th', null, 'Provider'), el('th', { class: 'num' }, 'Price'), el('th', null, 'Unit / Method'), el('th', null, 'Date'), el('th', null, ''))),
        el('tbody', null, quotes.map((q) => el('tr', null,
          el('td', null, q.service),
          el('td', null, q.provider || '—'),
          el('td', { class: 'num mono' }, formatAsset(q.price, q.asset, ctx.lang)),
          el('td', { class: 'mono muted' }, `${q.unit} · ${q.paymentMethod}`),
          el('td', { class: 'mono muted' }, q.observedDate),
          el('td', null, el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.deleteManualQuote(q.id) }, ctx.t('wsDelete')))
        )))
      )) : empty(ctx, 'qEmpty')
    );
  } else if (sub === 'x402') {
    const outBox = el('div', { class: 'calc-out' });
    const renderOut = () => {
      clear(outBox);
      const r = calcX402Scenario(x402State);
      if (r.error) { outBox.append(el('p', { class: 'note warn' }, ctx.t('invalidInput'))); return; }
      const fu = (v) => formatAsset(v, 'USDC', ctx.lang);
      outBox.append(
        r.unitUnprofitable ? el('p', { class: 'note warn' }, ctx.t('unitUnprofitable')) : null,
        el('div', { class: 'res' }, el('span', null, ctx.t('xSettled')), el('span', { class: 'mono' }, formatInt(r.settledCalls, ctx.lang))),
        el('div', { class: 'res' }, el('span', null, ctx.t('xGross')), el('span', { class: 'mono' }, fu(r.grossUsdc))),
        el('div', { class: 'res strong' }, el('span', null, ctx.t('xNet')), el('span', { class: 'mono' }, fu(r.netUsdc))),
        el('div', { class: 'res' }, el('span', null, ctx.t('xUnitNet')), el('span', { class: 'mono' }, `${r.unitNet.toFixed(5)} USDC`)),
        el('div', { class: 'res' }, el('span', null, ctx.t('xBreakEven')), el('span', { class: 'mono' }, r.breakEvenCalls == null ? '—' : formatInt(r.breakEvenCalls, ctx.lang)))
      );
    };
    const fld = (id, key, prop) => el('div', { class: 'fld' },
      el('label', { class: 'lbl', for: id }, ctx.t(key)),
      el('input', { id, type: 'number', step: 'any', min: 0, value: x402State[prop], oninput: (e) => { x402State[prop] = e.target.value; renderOut(); } })
    );
    renderOut();
    body = el('div', { class: 'calc' },
      el('p', { class: 'note' }, ctx.t('x402Note')),
      el('div', { class: 'grid2' },
        fld('x-p', 'xPrice', 'pricePerCall'),
        fld('x-c', 'xCalls', 'callsPerMonth'),
        fld('x-f', 'xFacFee', 'facilitatorFeePct'),
        fld('x-co', 'xComp', 'computePerCall'),
        fld('x-h', 'xHost', 'monthlyHosting'),
        fld('x-fa', 'xFail', 'failRatePct')
      ),
      outBox
    );
  } else {
    // Licensed Base Network 90d series + Official Link-Only Portals
    if (!ctx.networkData) {
      ctx.loadNetwork().then(() => { if (ctx.tab === 'agents' && ctx.agentSub === 'network') ctx.rerender(); });
      body = el('p', { class: 'muted' }, ctx.t('loadingData'));
    } else if (ctx.networkData.error) {
      body = el('div', null, el('p', { class: 'note warn' }, ctx.t('netUnavailable', { state: 'UNAVAILABLE' })), el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.loadNetwork(true).then(() => ctx.rerender()) }, ctx.t('retryLoad')));
    } else {
      const txDays = (ctx.networkData.metrics?.txcount?.daily90d || []).slice(-30).reverse();
      const daaMap = new Map((ctx.networkData.metrics?.daa?.daily90d || []).map((x) => [x.date, x.value]));
      const aiRoutes = ctx.data.routes.filter((r) => r.category === 'ai_services');
      body = el('div', null,
        el('section', { class: 'block' },
          sectionHead('h2', ctx.t('netPortalsTitle')),
          el('p', { class: 'note' }, ctx.t('netPortalsNote')),
          el('div', { class: 'rows' }, aiRoutes.map((o) => oppRow(ctx, o)))
        ),
        txDays.length ? el('section', { class: 'block' },
          sectionHead('h2', ctx.t('net90Title'), 'CC BY 4.0 · growthepie'),
          el('p', { class: 'note' }, ctx.networkData.license?.attribution, ' — ', ctx.t('netCaveat')),
          el('div', { class: 'tablewrap' }, el('table', null,
            el('thead', null, el('tr', null, el('th', null, ctx.t('deltaDate')), el('th', { class: 'num' }, ctx.t('deltaTx')), el('th', { class: 'num' }, ctx.t('deltaDaa')))),
            el('tbody', null, txDays.map((d) => el('tr', null,
              el('td', { class: 'mono' }, d.date),
              el('td', { class: 'num mono' }, d.value == null ? '—' : formatInt(d.value, ctx.lang)),
              el('td', { class: 'num mono' }, daaMap.get(d.date) == null ? '—' : formatInt(daaMap.get(d.date), ctx.lang))
            )))
          ))
        ) : el('p', { class: 'note warn' }, ctx.t('netUnavailable', { state: ctx.networkData.transportState }))
      );
    }
  }

  return el('div', { class: 'page narrow' },
    el('h1', null, ctx.t('agentsTitle')),
    el('p', { class: 'lede' }, ctx.t('agentsLede')),
    subBar,
    body
  );
}

// ---------- 6. CREATORS ----------
export function creators(ctx) {
  const cRoutes = ctx.data.routes.filter((r) => r.category === 'creator');
  return el('div', { class: 'page narrow' },
    el('h1', null, ctx.t('creatorsTitle')),
    el('p', { class: 'lede' }, ctx.t('creatorsLede')),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('kaitoModesTitle')),
      el('p', { class: 'note warn' }, ctx.t('kaitoSunset')),
      el('div', { class: 'modes' },
        [1, 2, 3].map((n) => el('div', { class: 'mode' }, el('h3', null, ctx.t(`kMode${n}T`)), el('p', null, ctx.t(`kMode${n}D`))))
      )
    ),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('creatorRoutesTitle'), String(cRoutes.length)),
      el('div', { class: 'rows' }, cRoutes.map((o) => oppRow(ctx, o))),
      el('div', { class: 'btnrow' },
        el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.nav('index&sub=math') }, ctx.t('creatorCalcCta'))
      )
    )
  );
}

// ---------- 7. PROJECTS ----------
let projQ = '';
let projCat = 'all';

export function projects(ctx) {
  if (!ctx.projectsData) {
    ctx.loadProjects().then(() => { if (ctx.tab === 'projects') ctx.rerender(); });
    return el('div', { class: 'page' }, el('h1', null, ctx.t('projectsTitle')), el('p', { class: 'muted' }, ctx.t('loadingData')));
  }
  if (ctx.projectsData.error) {
    return el('div', { class: 'page' },
      el('h1', null, ctx.t('projectsTitle')),
      el('p', { class: 'note warn' }, ctx.t('snapshotCorrupt')),
      el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.loadProjects(true).then(() => ctx.rerender()) }, ctx.t('retryLoad'))
    );
  }
  const all = ctx.projectsData.projects || [];
  const cats = ['all', ...new Set(all.map((p) => p.category))];
  const q = projQ.trim().toLowerCase();
  const list = all.filter((p) => {
    if (projCat !== 'all' && p.category !== projCat) return false;
    if (!q) return true;
    return [p.name, p.category, p.summary, p.summary_tr, p.contribute, p.contribute_tr, p.baseEvidence].join(' ').toLowerCase().includes(q);
  });

  return el('div', { class: 'page' },
    el('h1', null, ctx.t('projectsTitle')),
    el('p', { class: 'lede' }, ctx.t('projectsLede')),
    el('div', { class: 'grid2' },
      el('input', {
        id: 'proj-q', type: 'search', value: projQ, placeholder: ctx.t('projSearch'),
        oninput: (e) => { projQ = e.target.value; ctx.rerender(); setTimeout(() => document.getElementById('proj-q')?.focus(), 0); }
      }),
      el('select', { 'aria-label': ctx.t('category'), onchange: (e) => { projCat = e.target.value; ctx.rerender(); } },
        cats.map((c) => el('option', { value: c, selected: projCat === c }, c === 'all' ? ctx.t('projAllCats') : c))
      )
    ),
    el('div', { class: 'pgrid' }, list.map((p) => el('article', { class: 'proj' },
      el('div', { class: 'row-meta mono' }, el('span', { class: 'plat' }, p.category), rightsBadge(ctx, p.rightsState), el('span', { class: 'muted' }, p.reviewedAt)),
      el('h3', null, p.name),
      el('p', null, ctx.lang === 'tr' ? p.summary_tr : p.summary),
      el('p', null, el('strong', null, ctx.t('projEvidence') + ': '), ctx.lang === 'tr' ? p.baseEvidence_tr : p.baseEvidence),
      el('p', null, el('strong', null, ctx.t('projContrib') + ': '), ctx.lang === 'tr' ? p.contribute_tr : p.contribute),
      el('div', { class: 'btnrow' },
        extLink(p.website, ctx.t('projSite'), { class: 'btn-s' }),
        p.docsUrl ? extLink(p.docsUrl, ctx.t('projDocs'), { class: 'btn-s' }) : null,
        p.repoUrl ? extLink(p.repoUrl, ctx.t('projRepo'), { class: 'btn-s' }) : null
      )
    )))
  );
}

// ---------- 8. INDEX / REWARD MATH / SOURCES / PRIVACY ----------
const mathState = {
  model: 'fixed_fee', asset: 'USDC', amount: 1500, count: 5, ratePct: 8, days: 90,
  unitValue: 0.25, hours: 15, upfront: 0, fees: 5, bond: 0, bondForfeitedOnReject: false,
  hourlyValue: 30, successPct: 80
};

export function index(ctx) {
  const sub = ctx.indexSub || 'index';
  const subBar = el('div', { class: 'subtabs' }, ['index', 'math', 'sources', 'privacy'].map((k) =>
    el('button', { type: 'button', 'aria-pressed': sub === k ? 'true' : 'false', onclick: () => ctx.nav(`index&sub=${k}`) }, ctx.t('isub_' + k))
  ));

  let body;
  if (sub === 'index') {
    const idx = ctx.data.index || {};
    body = el('div', null,
      el('div', { class: 'stats' },
        el('div', { class: 'stat' }, el('span', { class: 'mono muted' }, ctx.t('idxRoutes')), el('b', null, formatInt(idx.activeCuratedRoutes, ctx.lang))),
        el('div', { class: 'stat' }, el('span', { class: 'mono muted' }, ctx.t('idxZeroCap')), el('b', null, formatInt(idx.noCapitalRoutes, ctx.lang))),
        el('div', { class: 'stat' }, el('span', { class: 'mono muted' }, ctx.t('idxProjects')), el('b', null, formatInt(idx.curatedProjects, ctx.lang)))
      ),
      el('p', { class: 'note warn' }, ctx.t('idxScopeWarn')),
      el('section', { class: 'block' },
        sectionHead('h2', ctx.t('settlementsTitle'), 'LINK_ONLY'),
        el('p', { class: 'note' }, ctx.t('settlementsBody')),
        el('div', { class: 'btnrow' },
          extLink('https://www.basebounty.app/', 'BaseBounty ↗', { class: 'btn-s' }),
          el('button', { type: 'button', class: 'btn-s', onclick: () => ctx.nav('agents&sub=network') }, ctx.t('asub_network') + ' →')
        )
      ),
      el('section', { class: 'block' },
        sectionHead('h2', ctx.t('category')),
        el('div', { class: 'tablewrap' }, el('table', null,
          el('thead', null, el('tr', null, el('th', null, ctx.t('category')), el('th', { class: 'num' }, ctx.t('idxRoutes')))),
          el('tbody', null, Object.entries(idx.categories || {}).map(([c, n]) => el('tr', null,
            el('td', null, ctx.t('cat_' + c)),
            el('td', { class: 'num mono' }, formatInt(n, ctx.lang))
          )))
        ))
      )
    );
  } else if (sub === 'math') {
    const outBox = el('div', { class: 'calc-out' });
    const renderOut = () => {
      clear(outBox);
      const r = calcReward(mathState);
      if (r.error) { outBox.append(el('p', { class: 'note warn' }, ctx.t('invalidInput'))); return; }
      const fa = (v) => formatAsset(v, r.asset, ctx.lang);
      outBox.append(
        el('div', { class: 'res' }, el('span', null, ctx.t('mResGross')), el('span', { class: 'mono' }, fa(r.gross))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResExpGross')), el('span', { class: 'mono' }, fa(r.expectedGross))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResCosts')), el('span', { class: 'mono' }, fa(r.costs))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResCapital')), el('span', { class: 'mono' }, fa(r.capitalTiedUp))),
        r.bond > 0 ? el('div', { class: 'res' }, el('span', null, ctx.t('mResExpBondLoss')), el('span', { class: 'mono' }, fa(r.expectedBondLoss))) : null,
        el('div', { class: 'res strong' }, el('span', null, ctx.t('mResNet')), el('span', { class: 'mono' }, fa(r.net))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResBest')), el('span', { class: 'mono' }, fa(r.bestCaseNet))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResWorst')), el('span', { class: 'mono' }, fa(r.worstCaseNet))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResHourly')), el('span', { class: 'mono' }, r.hourlyUndefined ? ctx.t('mResHourlyUndef') : fa(r.netPerHour))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResAfterTime')), el('span', { class: 'mono' }, fa(r.netAfterTime))),
        el('div', { class: 'res' }, el('span', null, ctx.t('mResBreakEven')), el('span', { class: 'mono' },
          r.breakEvenPct == null ? '—' : (r.breakEvenReachable ? `${r.breakEvenPct.toFixed(1)}%` : ctx.t('mResUnreachable'))
        ))
      );
    };
    const fld = (id, key, prop) => el('div', { class: 'fld' },
      el('label', { class: 'lbl', for: id }, ctx.t(key)),
      el('input', { id, type: 'number', step: 'any', min: 0, value: mathState[prop], oninput: (e) => { mathState[prop] = e.target.value; renderOut(); } })
    );
    const m = mathState.model;
    renderOut();
    body = el('div', { class: 'calc' },
      el('p', { class: 'note' }, ctx.t('mathNote')),
      el('div', { class: 'grid2' },
        el('div', { class: 'fld' },
          el('label', { class: 'lbl', for: 'rm-mod' }, ctx.t('mModel')),
          el('select', { id: 'rm-mod', onchange: (e) => { mathState.model = e.target.value; ctx.rerender(); } },
            REWARD_MODELS.map((k) => el('option', { value: k, selected: m === k }, ctx.t('model_' + k)))
          )
        ),
        el('div', { class: 'fld' },
          el('label', { class: 'lbl', for: 'rm-asset' }, ctx.t('assetLabel')),
          el('select', { id: 'rm-asset', onchange: (e) => { mathState.asset = e.target.value; renderOut(); } },
            ASSETS.map((a) => el('option', { value: a, selected: mathState.asset === a }, a))
          )
        ),
        !['uncertain_airdrop', 'points'].includes(m) ? fld('rm-amt', 'mAmount', 'amount') : null,
        ['contest_pool', 'per_task', 'commission', 'service_sale', 'uncertain_airdrop', 'points'].includes(m) ? fld('rm-cnt', 'mCount', 'count') : null,
        m === 'capital_incentive' ? fld('rm-rate', 'mRate', 'ratePct') : null,
        m === 'capital_incentive' ? fld('rm-days', 'mDays', 'days') : null,
        ['uncertain_airdrop', 'points'].includes(m) ? fld('rm-uv', 'mUnitVal', 'unitValue') : null,
        fld('rm-hrs', 'mHours', 'hours'),
        fld('rm-up', 'mUpfront', 'upfront'),
        fld('rm-fee', 'mFees', 'fees'),
        fld('rm-bond', 'mBond', 'bond'),
        fld('rm-hv', 'mHourlyVal', 'hourlyValue'),
        fld('rm-suc', 'mSuccess', 'successPct')
      ),
      el('label', { class: 'chk' },
        el('input', { type: 'checkbox', checked: mathState.bondForfeitedOnReject, onchange: (e) => { mathState.bondForfeitedOnReject = e.target.checked; renderOut(); } }),
        ctx.t('mBondForfeit')
      ),
      outBox
    );
  } else if (sub === 'sources') {
    const allVis = visibleSources(ctx);
    const activeRows = allVis.filter((s) => s.rightsState !== 'LINK_ONLY');
    const portalRows = allVis.filter((s) => s.rightsState === 'LINK_ONLY');

    const activeMeta = (s) => {
      if (s.source_id === 'growthepie_base_chain') {
        return {
          link: extLink('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0'),
          desc: ctx.t('srcDescGrowthepie')
        };
      }
      if (s.source_id === 'curated_routes') {
        return {
          link: el('a', { href: './LICENSE', target: '_blank', rel: 'noopener noreferrer' }, 'MIT'),
          desc: ctx.t('srcDescRoutes')
        };
      }
      return {
        link: el('a', { href: './LICENSE', target: '_blank', rel: 'noopener noreferrer' }, 'MIT'),
        desc: ctx.t('srcDescProjects')
      };
    };

    const makeTable = (rows, isPortal) => el('div', { class: 'tablewrap' }, el('table', null,
      el('thead', null, el('tr', null,
        el('th', null, ctx.t('colSource')),
        el('th', null, ctx.t('colStatus')),
        el('th', null, ctx.t('colLicense')),
        el('th', null, ctx.t('colNotes'))
      )),
      el('tbody', null, rows.map((s) => {
        if (isPortal) {
          return el('tr', null,
            el('td', null, el('strong', null, s.name)),
            el('td', null, cleanSourceStatusBadge(ctx, s)),
            el('td', null, extLink(PORTAL_URLS[s.source_id] || s.evidenceUrl, ctx.t('srcOpenPortal'))),
            el('td', null, ctx.t('srcDescPortal'))
          );
        }
        const m = activeMeta(s);
        return el('tr', null,
          el('td', null, el('strong', null, s.name)),
          el('td', null, cleanSourceStatusBadge(ctx, s)),
          el('td', null, m.link),
          el('td', null, m.desc)
        );
      }))
    ));

    body = el('div', null,
      el('p', { class: 'note' }, ctx.t('sourcesTableNote')),
      el('section', { class: 'block' },
        sectionHead('h2', ctx.t('srcSecActive'), String(activeRows.length)),
        makeTable(activeRows, false)
      ),
      el('section', { class: 'block' },
        sectionHead('h2', ctx.t('srcSecPortals'), String(portalRows.length)),
        makeTable(portalRows, true)
      ),
      el('p', { class: 'note' },
        ctx.t('srcGovPrefix'),
        extLink('https://github.com/dogukanerer/earnerer/blob/main/SOURCES.md', 'SOURCES.md')
      )
    );
  } else {
    body = el('div', { class: 'block' },
      el('h2', null, ctx.t('privacyTitle')),
      el('p', null, ctx.t('privP1')),
      el('p', { class: 'note warn' }, ctx.t('privP2')),
      el('p', null, ctx.t('privP3')),
      el('p', null, ctx.t('privP4')),
      el('p', null, ctx.t('privP5')),
      el('div', { class: 'btnrow' },
        extLink('https://github.com/dogukanerer/earnerer/issues', ctx.t('privRepoLink'), { class: 'btn-s' }),
        el('a', { class: 'btn-s', href: './LICENSE', target: '_blank', rel: 'noopener noreferrer' }, 'Code License (MIT)'),
        el('a', { class: 'btn-s', href: './DATA_LICENSE.md', target: '_blank', rel: 'noopener noreferrer' }, 'Data License (CC BY 4.0)'),
        el('a', { class: 'btn-s', href: './NOTICE', target: '_blank', rel: 'noopener noreferrer' }, 'NOTICE'),
        el('a', { class: 'btn-s', href: './assets/fonts/OFL-IBM-Plex.txt', target: '_blank', rel: 'noopener noreferrer' }, 'IBM Plex OFL'),
        el('a', { class: 'btn-s', href: './assets/fonts/OFL-Instrument-Serif.txt', target: '_blank', rel: 'noopener noreferrer' }, 'Instrument Serif OFL')
      )
    );
  }

  return el('div', { class: 'page narrow' },
    el('h1', null, ctx.t('indexTitle')),
    el('p', { class: 'lede' }, ctx.t('indexLede')),
    subBar,
    body
  );
}

// ---------- 9. WORKSPACE ----------
export function workspace(ctx) {
  const savedEntries = Object.entries(ctx.ws.saved || {});
  const oppMap = new Map(ctx.allOpps().map((o) => [o.id, o]));

  const exportJson = () => download('earnerer-workspace-v3.json', 'application/json', JSON.stringify(ctx.ws, null, 2));
  const exportCsv = () => {
    const rows = savedEntries.map(([id, s]) => ({
      id, title: oppMap.get(id)?.title || s.title || '(unavailable legacy)', status: s.status, deadline: s.myDeadline || '', notes: s.notes || ''
    }));
    download('earnerer-shortlist.csv', 'text/csv', buildCSV(rows, ['id', 'title', 'status', 'deadline', 'notes']));
  };
  const exportIcs = () => {
    const evs = savedEntries.filter(([, s]) => s.myDeadline).map(([id, s]) => ({
      id, title: oppMap.get(id)?.title || s.title || id, date: s.myDeadline, url: oppMap.get(id)?.url || s.url || null
    }));
    download('earnerer-deadlines.ics', 'text/calendar', buildICS(evs, new Date().toISOString()));
  };
  const onImport = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    file.text().then((txt) => {
      const next = importWorkspace(txt);
      Object.assign(ctx.ws, next);
      ctx.saveWs();
      ctx.toast(ctx.t('wsImportOk'));
      ctx.rerender();
    }).catch(() => ctx.toast(ctx.t('wsImportFail')));
  };

  const totals = (ctx.ws.log || []).reduce((acc, r) => ({
    h: acc.h + r.hours, e: acc.e + r.expenses, p: acc.p + r.payout
  }), { h: 0, e: 0, p: 0 });

  return el('div', { class: 'page narrow' },
    el('h1', null, ctx.t('wsTitle')),
    el('p', { class: 'lede' }, ctx.t('wsLede')),
    el('p', { class: 'note warn' }, ctx.t('wsSharedOriginWarn')),
    el('div', { class: 'btnrow' },
      el('button', { type: 'button', class: 'btn-s', onclick: exportJson }, ctx.t('wsExportJson')),
      el('label', { class: 'btn-s filebtn' }, ctx.t('wsImportJson'), el('input', { type: 'file', accept: '.json', class: 'sr', onchange: onImport })),
      el('button', { type: 'button', class: 'btn-s', onclick: exportCsv }, ctx.t('wsExportCsv')),
      el('button', { type: 'button', class: 'btn-s', onclick: exportIcs }, ctx.t('wsExportIcs'))
    ),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('wsSavedTitle'), String(savedEntries.length)),
      savedEntries.length
        ? el('div', { class: 'rows' }, savedEntries.map(([id, s]) => {
          const opp = oppMap.get(id);
          return el('article', { class: 'row' },
            el('div', { class: 'row-main' },
              el('h3', { class: 'row-title' },
                opp ? el('button', { type: 'button', class: 'linkbtn', onclick: () => ctx.openOpp(id) }, title(ctx, opp))
                  : el('span', { class: 'muted' }, s.title || id)
              ),
              !opp ? el('p', { class: 'note warn' }, ctx.t('wsLegacyUnavailable')) : null,
              s.notes ? el('p', { class: 'row-desc' }, s.notes) : null,
              el('div', { class: 'row-facts' },
                statusSelect(ctx, id),
                s.myDeadline ? el('span', { class: 'mono muted' }, `${ctx.t('deadline')}: ${s.myDeadline}`) : null
              )
            ),
            el('div', { class: 'row-act' },
              el('button', { type: 'button', class: 'btn-s', onclick: () => { delete ctx.ws.saved[id]; ctx.saveWs(); ctx.rerender(); } }, ctx.t('wsDelete'))
            )
          );
        }))
        : empty(ctx, 'wsSavedEmpty')
    ),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('wsLogTitle')),
      el('form', {
        class: 'form',
        onsubmit: (e) => {
          e.preventDefault();
          const fd = new FormData(e.target);
          const chk = validateLogEntry({ hours: fd.get('hours'), expenses: fd.get('expenses'), payout: fd.get('payout') });
          if (chk.error) { ctx.toast(ctx.t('invalidInput')); return; }
          ctx.ws.log.unshift({ at: new Date().toISOString(), opp: String(fd.get('opp') || '').trim().slice(0, 120), ...chk, asset: String(fd.get('asset') || 'USDC') });
          ctx.saveWs();
          e.target.reset();
          ctx.rerender();
        }
      },
        el('div', { class: 'grid2' },
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'lg-o' }, ctx.t('wsLogOpp')), el('input', { id: 'lg-o', name: 'opp', type: 'text', required: true })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'lg-a' }, ctx.t('assetLabel')), el('select', { id: 'lg-a', name: 'asset' }, ASSETS.map((a) => el('option', { value: a }, a)))),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'lg-h' }, ctx.t('wsLogHours')), el('input', { id: 'lg-h', name: 'hours', type: 'number', step: 'any', min: 0, value: '1', required: true })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'lg-e' }, ctx.t('wsLogExp')), el('input', { id: 'lg-e', name: 'expenses', type: 'number', step: 'any', min: 0, value: '0', required: true })),
          el('div', { class: 'fld' }, el('label', { class: 'lbl', for: 'lg-p' }, ctx.t('wsLogPay')), el('input', { id: 'lg-p', name: 'payout', type: 'number', step: 'any', min: 0, value: '0', required: true }))
        ),
        el('div', { class: 'btnrow' }, el('button', { type: 'submit', class: 'btn' }, ctx.t('wsLogAdd')))
      ),
      ctx.ws.log.length ? el('p', { class: 'note mono' }, ctx.t('wsLogSummary', { h: totals.h.toFixed(1), e: totals.e.toFixed(2), p: totals.p.toFixed(2), n: (totals.p - totals.e).toFixed(2) })) : el('p', { class: 'muted' }, ctx.t('wsLogEmpty')),
      ctx.ws.log.length ? el('div', { class: 'tablewrap' }, el('table', null,
        el('thead', null, el('tr', null, el('th', null, 'Item'), el('th', { class: 'num' }, 'Hours'), el('th', { class: 'num' }, 'Expenses'), el('th', { class: 'num' }, 'Payout'), el('th', null, ''))),
        el('tbody', null, ctx.ws.log.map((r, idx) => el('tr', null,
          el('td', null, r.opp),
          el('td', { class: 'num mono' }, String(r.hours)),
          el('td', { class: 'num mono' }, formatAsset(r.expenses, r.asset || 'USDC', ctx.lang)),
          el('td', { class: 'num mono' }, formatAsset(r.payout, r.asset || 'USDC', ctx.lang)),
          el('td', null, el('button', { type: 'button', class: 'btn-s', onclick: () => { ctx.ws.log.splice(idx, 1); ctx.saveWs(); ctx.rerender(); } }, ctx.t('wsDelete')))
        )))
      )) : null
    ),
    el('section', { class: 'block' },
      sectionHead('h2', ctx.t('wsPresetsTitle')),
      ctx.ws.presets.length ? el('ul', { class: 'plain evs' }, ctx.ws.presets.map((pr, idx) => el('li', { class: 'btnrow' },
        el('strong', null, pr.name),
        el('button', { type: 'button', class: 'btn-s', onclick: () => { ctx.filters = { ...DEFAULT_FILTERS, ...pr.filters }; ctx.nav('explore'); } }, ctx.t('wsApply')),
        el('button', { type: 'button', class: 'btn-s', onclick: () => { ctx.ws.presets.splice(idx, 1); ctx.saveWs(); ctx.rerender(); } }, ctx.t('wsDelete'))
      ))) : el('p', { class: 'muted' }, ctx.t('wsPresetsEmpty'))
    )
  );
}
