import { el, clear } from './dom.js';
import { makeT } from './i18n.js';
import {
  DEFAULT_FILTERS, loadWorkspace, saveWorkspaceDetailed,
  safeUrl, safeDecodeHash, sanitizePrivateOpp, sanitizeManualQuote, formatInt
} from './logic.js';
import { loadDecisionLabState, saveDecisionLabState } from './decision_lab.js';
import { renderDrawer, ago, title } from './ui.js';
import * as views from './views.js';

const CACHE_DATA = 'earnerer_cache_v3_main';
const CACHE_STATUS = 'earnerer_cache_v3_status';
const CACHE_HIST = 'earnerer_cache_v3_history';
const CACHE_BRIEF = 'earnerer_cache_v3_brief';
const TABS = ['today', 'lab', 'explore', 'match', 'delta', 'agents', 'creators', 'projects', 'index', 'workspace'];

const ls = {
  get(k) { try { return localStorage.getItem(k); } catch { return null; } },
  set(k, v) { localStorage.setItem(k, v); return true; },
  trySet(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }
};

// Strictly same-origin JSON fetcher (no third-party browser requests)
async function fetchSameOriginJson(relPath, timeoutMs = 9000, bust = false) {
  if (!String(relPath).startsWith('./')) throw new Error('Only same-origin relative JSON paths permitted');
  const c = new AbortController();
  const id = setTimeout(() => c.abort(), timeoutMs);
  const finalUrl = bust ? `${relPath}${relPath.includes('?') ? '&' : '?'}t=${Date.now()}` : relPath;
  try {
    const r = await fetch(finalUrl, { signal: c.signal, cache: 'no-cache' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(id);
  }
}

function setHash(tab, extra = {}) {
  const parts = [tab];
  for (const [k, v] of Object.entries(extra)) {
    if (v) parts.push(`${k}=${encodeURIComponent(v)}`);
  }
  const h = '#' + parts.join('&');
  if (location.hash !== h) history.replaceState(null, '', h);
}

const ws = loadWorkspace((k) => ls.get(k));
const labState = loadDecisionLabState((k) => ls.get(k));
const nowIso = new Date().toISOString();
if (ws.lastVisit && Date.now() - Date.parse(ws.lastVisit) > 10 * 60 * 1000) {
  ws.prevVisit = ws.lastVisit;
}
ws.lastVisit = nowIso;
saveWorkspaceDetailed((k, v) => ls.set(k, v), ws);

const ctx = {
  lang: ws.lang === 'tr' ? 'tr' : 'en',
  t: makeT(ws.lang === 'tr' ? 'tr' : 'en'),
  ws,
  lab: labState,
  data: null,
  statusDoc: null,
  hist: null,
  brief: null,
  networkData: null,
  projectsData: null,
  offline: false,
  tab: 'today',
  filters: { ...DEFAULT_FILTERS },
  indexSub: 'index',
  agentSub: 'profit',
  labSub: 'airdrop',
  openId: null,
  prevFocus: null,
  toastTimer: null,
  allOpps() {
    const routes = ctx.data?.routes || [];
    const priv = ctx.ws.privateOpps || [];
    return [...priv, ...routes];
  },
  saveWs() {
    ctx.ws.lang = ctx.lang;
    const res = saveWorkspaceDetailed((k, v) => ls.set(k, v), ctx.ws);
    if (!res.ok) ctx.toast(ctx.t(res.quota ? 'storageQuota' : 'storageFail'));
  },
  saveLab() {
    const res = saveDecisionLabState((k, v) => ls.set(k, v), ctx.lab);
    if (!res.ok) ctx.toast(ctx.t(res.quota ? 'storageQuota' : 'storageFail'));
  },
  toast(msg) {
    const node = document.getElementById('toast');
    if (!node) return;
    node.textContent = msg;
    node.hidden = false;
    clearTimeout(ctx.toastTimer);
    ctx.toastTimer = setTimeout(() => { node.hidden = true; }, 3400);
  },
  nav(target) {
    const [tab, ...rest] = target.split('&');
    const params = {};
    for (const r of rest) {
      const i = r.indexOf('=');
      if (i > 0) {
        try { params[r.slice(0, i)] = decodeURIComponent(r.slice(i + 1)); } catch { /* ignore */ }
      }
    }
    if (TABS.includes(tab)) ctx.tab = tab;
    if (ctx.tab === 'index' && params.sub) ctx.indexSub = params.sub;
    if (ctx.tab === 'agents' && params.sub) ctx.agentSub = params.sub;
    if (ctx.tab === 'lab' && params.sub) ctx.labSub = params.sub;
    ctx.openId = params.opp || null;
    setHash(ctx.tab, { sub: params.sub, opp: ctx.openId });
    ctx.rerender();
    window.scrollTo({ top: 0, behavior: 'auto' });
  },
  openOpp(id) {
    if (!ctx.openId) ctx.prevFocus = document.activeElement;
    ctx.openId = id;
    setHash(ctx.tab, { sub: ctx.tab === 'index' ? ctx.indexSub : ctx.tab === 'agents' ? ctx.agentSub : ctx.tab === 'lab' ? ctx.labSub : null, opp: id });
    renderDrawerState();
  },
  closeOpp() {
    if (!ctx.openId) return;
    ctx.openId = null;
    setHash(ctx.tab, { sub: ctx.tab === 'index' ? ctx.indexSub : ctx.tab === 'agents' ? ctx.agentSub : ctx.tab === 'lab' ? ctx.labSub : null });
    renderDrawerState();
    const prev = ctx.prevFocus;
    ctx.prevFocus = null;
    if (prev && typeof prev.focus === 'function' && document.contains(prev)) prev.focus();
  },
  toggleSave(o) {
    if (ctx.ws.saved[o.id]) {
      delete ctx.ws.saved[o.id];
      ctx.toast(ctx.t('removedToast'));
    } else {
      ctx.ws.saved[o.id] = {
        savedAt: new Date().toISOString(),
        status: 'saved',
        notes: '',
        myDeadline: o.deadline ? o.deadline.slice(0, 10) : null,
        title: title(ctx, o),
        url: safeUrl(o.url),
        unavailableLegacy: false
      };
      ctx.toast(ctx.t('savedToast'));
    }
    ctx.saveWs();
    ctx.rerender();
  },
  addPrivateOpp(raw) {
    const clean = sanitizePrivateOpp(raw);
    if (!clean) { ctx.toast(ctx.t('invalidInput')); return false; }
    ctx.ws.privateOpps.unshift(clean);
    ctx.saveWs();
    ctx.toast(ctx.t('privateAdded'));
    ctx.rerender();
    return true;
  },
  deletePrivateOpp(id) {
    ctx.ws.privateOpps = ctx.ws.privateOpps.filter((p) => p.id !== id);
    if (ctx.ws.saved[id]) delete ctx.ws.saved[id];
    if (ctx.openId === id) ctx.openId = null;
    ctx.saveWs();
    ctx.toast(ctx.t('privateDeleted'));
    ctx.rerender();
  },
  addManualQuote(raw) {
    const clean = sanitizeManualQuote(raw);
    if (!clean) { ctx.toast(ctx.t('invalidInput')); return false; }
    ctx.ws.manualQuotes.unshift(clean);
    ctx.saveWs();
    ctx.toast(ctx.t('quoteAdded'));
    ctx.rerender();
    return true;
  },
  deleteManualQuote(id) {
    ctx.ws.manualQuotes = ctx.ws.manualQuotes.filter((q) => q.id !== id);
    ctx.saveWs();
    ctx.rerender();
  },
  async loadNetwork(force = false) {
    if (force) { ctx._loadingNetwork = null; ctx.networkData = null; }
    if (ctx._loadingNetwork) return ctx._loadingNetwork;
    ctx._loadingNetwork = fetchSameOriginJson('./data/network.json', 9000, force)
      .then((d) => {
        if (!d || typeof d !== 'object') throw new Error('Invalid network schema');
        ctx.networkData = d;
        return d;
      })
      .catch(() => {
        ctx._loadingNetwork = null;
        ctx.networkData = { error: true };
        return ctx.networkData;
      });
    return ctx._loadingNetwork;
  },
  async loadProjects(force = false) {
    if (force) { ctx._loadingProjects = null; ctx.projectsData = null; }
    if (ctx._loadingProjects) return ctx._loadingProjects;
    ctx._loadingProjects = fetchSameOriginJson('./data/projects.json', 9000, force)
      .then((d) => {
        if (!d || !Array.isArray(d.projects)) throw new Error('Invalid projects schema');
        ctx.projectsData = d;
        return d;
      })
      .catch(() => {
        ctx._loadingProjects = null;
        ctx.projectsData = { error: true, projects: [] };
        return ctx.projectsData;
      });
    return ctx._loadingProjects;
  },
  // Reloads ONLY published same-origin JSON snapshots (never contacts third-party hosts from the browser)
  async refreshPublishedData() {
    const btn = document.getElementById('refresh-btn');
    if (btn) { btn.disabled = true; btn.textContent = ctx.t('refreshing'); }
    try {
      const [freshMain, freshStatus, freshHist, freshBrief] = await Promise.all([
        fetchSameOriginJson('./data/earnerer.json', 9000, true),
        fetchSameOriginJson('./data/status.json', 9000, true).catch(() => null),
        fetchSameOriginJson('./data/history.json', 9000, true).catch(() => null),
        fetchSameOriginJson('./data/brief.json', 9000, true).catch(() => null)
      ]);
      if (!freshMain || freshMain.schemaVersion !== '3.2.0' || !Array.isArray(freshMain.routes)) {
        throw new Error('Malformed EarnErer payload');
      }
      ctx.data = freshMain;
      if (freshStatus) ctx.statusDoc = freshStatus;
      if (freshHist) ctx.hist = freshHist;
      if (freshBrief) ctx.brief = freshBrief;
      ctx.offline = false;
      ls.trySet(CACHE_DATA, JSON.stringify(freshMain));
      if (freshStatus) ls.trySet(CACHE_STATUS, JSON.stringify(freshStatus));
      if (freshHist) ls.trySet(CACHE_HIST, JSON.stringify(freshHist));
      if (freshBrief) ls.trySet(CACHE_BRIEF, JSON.stringify(freshBrief));
      const reloads = [];
      if (ctx.networkData) reloads.push(ctx.loadNetwork(true));
      if (ctx.projectsData) reloads.push(ctx.loadProjects(true));
      if (reloads.length) await Promise.all(reloads);
      ctx.toast(ctx.t('refreshDone'));
    } catch {
      ctx.offline = true;
      ctx.toast(ctx.t('refreshOffline'));
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = ctx.t('refresh'); }
      ctx.rerender();
    }
  },
  rerender() {
    renderShell();
    renderMain();
    renderDrawerState();
  }
};

function renderShell() {
  document.documentElement.lang = ctx.lang;
  const skip = document.getElementById('skip-link');
  if (skip) skip.textContent = ctx.t('skipToMain');
  const tag = document.getElementById('tagline');
  if (tag) tag.textContent = ctx.t('tagline');
  const langBtn = document.getElementById('lang-btn');
  if (langBtn) {
    langBtn.textContent = ctx.lang === 'tr' ? 'EN' : 'TR';
    langBtn.title = ctx.lang === 'tr' ? 'Switch to English' : 'Türkçeye geç';
  }
  const qBtn = document.getElementById('search-jump');
  if (qBtn) qBtn.textContent = `${ctx.t('quickSearch')} (/)`;
  const refBtn = document.getElementById('refresh-btn');
  if (refBtn && !refBtn.disabled) refBtn.textContent = ctx.t('refresh');

  const pill = document.getElementById('health-pill');
  if (pill && ctx.data) {
    const netState = ctx.data.networkSummary?.transportState || 'UNAVAILABLE';
    const pillKey = ['FEED_VERIFIED', 'FEED_STALE', 'DEGRADED', 'UNAVAILABLE', 'FEED_DISABLED_RIGHTS'].includes(netState)
      ? 'pill_' + netState
      : 'pill_UNAVAILABLE';
    pill.textContent = ctx.t(pillKey);
    pill.className = 'pill ' + (netState === 'FEED_VERIFIED' ? 'pill-ok' : 'pill-warn');
  }

  const ticker = document.getElementById('ticker');
  if (ticker && ctx.data) {
    clear(ticker);
    const ns = ctx.data.networkSummary || {};
    const tx = ns.metrics?.txcount?.latestCompleteDay;
    const daa = ns.metrics?.daa?.latestCompleteDay;
    const idx = ctx.data.index || {};
    const item = (k, v) => el('div', { class: 'tick' }, el('span', { class: 'mono muted' }, ctx.t(k)), el('strong', { class: 'mono' }, v));
    ticker.append(
      item('tickerTx', tx ? formatInt(tx.value, ctx.lang) : ctx.t('ts_' + (ns.transportState || 'UNAVAILABLE'))),
      item('tickerDaa', daa ? formatInt(daa.value, ctx.lang) : '—'),
      item('tickerRoutes', formatInt(idx.activeCuratedRoutes, ctx.lang)),
      item('tickerProjects', formatInt(idx.curatedProjects, ctx.lang)),
      item('tickerUpdated', ago(ctx, ctx.data.generatedAt))
    );
  }

  const nav = document.getElementById('main-nav');
  if (nav) {
    clear(nav);
    const savedN = Object.keys(ctx.ws.saved).length + ctx.ws.privateOpps.length;
    for (const k of TABS) {
      const btn = el('button', {
        type: 'button',
        class: 'tab',
        'aria-current': ctx.tab === k ? 'page' : 'false',
        'data-tab': k,
        onclick: () => ctx.nav(k)
      }, ctx.t('tab_' + k), k === 'workspace' && savedN > 0 ? el('span', { class: 'badge mono' }, String(savedN)) : null);
      nav.append(btn);
    }
  }

  const banner = document.getElementById('offline-banner');
  if (banner) {
    banner.hidden = !ctx.offline;
    banner.textContent = ctx.t('offlineBanner');
  }

  const foot = document.getElementById('footer-disclaimer');
  if (foot) foot.textContent = ctx.t('footerDisclaimer');
  const fp = document.getElementById('footer-privacy-link');
  if (fp) fp.textContent = ctx.t('privacyTitle');
}

function renderMain() {
  const main = document.getElementById('main');
  if (!main) return;
  clear(main);
  if (!ctx.data) {
    main.append(el('div', { class: 'page narrow' }, el('p', { class: 'note warn', role: 'alert' }, ctx.t('snapshotCorrupt'))));
    return;
  }
  const fn = views[ctx.tab] || views.today;
  main.append(fn(ctx));
}

function renderDrawerState() {
  const backdrop = document.getElementById('drawer-backdrop');
  const content = document.getElementById('drawer-content');
  const closeBtn = document.getElementById('drawer-close');
  if (!backdrop || !content) return;
  if (closeBtn) closeBtn.textContent = ctx.t('close');
  if (!ctx.openId || !ctx.data) {
    backdrop.hidden = true;
    document.body.classList.remove('drawer-open');
    return;
  }
  const opp = ctx.allOpps().find((o) => o.id === ctx.openId);
  clear(content);
  if (!opp) {
    content.append(el('h2', { id: 'drawer-title' }, ctx.t('oppNotFoundTitle')), el('p', { class: 'muted' }, ctx.t('oppNotFound')));
  } else {
    content.append(renderDrawer(ctx, opp));
  }
  backdrop.hidden = false;
  document.body.classList.add('drawer-open');
  if (closeBtn) closeBtn.focus();
}

function trapDrawerFocus(e) {
  if (e.key !== 'Tab' || !ctx.openId) return;
  const drawer = document.querySelector('#drawer-backdrop .drawer');
  if (!drawer) return;
  const focusables = [...drawer.querySelectorAll('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])')];
  if (!focusables.length) return;
  const first = focusables[0], last = focusables[focusables.length - 1];
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}

async function boot() {
  const route = safeDecodeHash(location.hash, TABS);
  ctx.tab = route.tab;
  if (ctx.tab === 'index' && route.sub) ctx.indexSub = route.sub;
  if (ctx.tab === 'agents' && route.sub) ctx.agentSub = route.sub;
  if (ctx.tab === 'lab' && route.sub) ctx.labSub = route.sub;
  ctx.openId = route.opp;

  document.getElementById('home-link')?.addEventListener('click', (e) => { e.preventDefault(); ctx.nav('today'); });
  document.getElementById('health-pill')?.addEventListener('click', () => ctx.nav('index&sub=sources'));
  document.getElementById('footer-privacy-link')?.addEventListener('click', (e) => { e.preventDefault(); ctx.nav('index&sub=privacy'); });
  document.getElementById('refresh-btn')?.addEventListener('click', () => ctx.refreshPublishedData());
  document.getElementById('lang-btn')?.addEventListener('click', () => {
    ctx.lang = ctx.lang === 'tr' ? 'en' : 'tr';
    ctx.t = makeT(ctx.lang);
    ctx.saveWs();
    ctx.rerender();
  });
  document.getElementById('search-jump')?.addEventListener('click', () => {
    ctx.nav('explore');
    setTimeout(() => document.getElementById('q')?.focus(), 20);
  });
  document.getElementById('drawer-close')?.addEventListener('click', () => ctx.closeOpp());
  document.getElementById('drawer-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'drawer-backdrop') ctx.closeOpp();
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && ctx.openId) { ctx.closeOpp(); return; }
    if (e.key === 'Tab' && ctx.openId) { trapDrawerFocus(e); return; }
    if (e.key === '/' && !ctx.openId && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || '')) {
      e.preventDefault();
      ctx.nav('explore');
      setTimeout(() => document.getElementById('q')?.focus(), 20);
    }
  });

  window.addEventListener('hashchange', () => {
    const r = safeDecodeHash(location.hash, TABS);
    ctx.tab = r.tab;
    if (ctx.tab === 'index' && r.sub) ctx.indexSub = r.sub;
    if (ctx.tab === 'agents' && r.sub) ctx.agentSub = r.sub;
    if (ctx.tab === 'lab' && r.sub) ctx.labSub = r.sub;
    ctx.openId = r.opp;
    ctx.rerender();
  });

  try {
    const [mainData, statusDoc, hist, brief] = await Promise.all([
      fetchSameOriginJson('./data/earnerer.json'),
      fetchSameOriginJson('./data/status.json').catch(() => null),
      fetchSameOriginJson('./data/history.json').catch(() => null),
      fetchSameOriginJson('./data/brief.json').catch(() => null)
    ]);
    if (!mainData || mainData.schemaVersion !== '3.2.0' || !Array.isArray(mainData.routes)) {
      throw new Error('Malformed EarnErer payload');
    }
    ctx.data = mainData;
    ctx.statusDoc = statusDoc;
    ctx.hist = hist;
    ctx.brief = brief;
    ls.trySet(CACHE_DATA, JSON.stringify(mainData));
    if (statusDoc) ls.trySet(CACHE_STATUS, JSON.stringify(statusDoc));
    if (hist) ls.trySet(CACHE_HIST, JSON.stringify(hist));
    if (brief) ls.trySet(CACHE_BRIEF, JSON.stringify(brief));
  } catch {
    ctx.offline = true;
    try {
      const cached = JSON.parse(ls.get(CACHE_DATA) || 'null');
      if (cached && cached.schemaVersion === '3.2.0' && Array.isArray(cached.routes)) ctx.data = cached;
      ctx.statusDoc = JSON.parse(ls.get(CACHE_STATUS) || 'null');
      ctx.hist = JSON.parse(ls.get(CACHE_HIST) || 'null');
      ctx.brief = JSON.parse(ls.get(CACHE_BRIEF) || 'null');
    } catch { ctx.data = null; }
  }

  ctx.rerender();
  if (route.malformed) ctx.toast(ctx.t('badHashNotice'));
}

boot();
