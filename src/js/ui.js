// Shared UI components for EarnErer V3.2. Zero innerHTML — all text via textContent.
import { el, extLink } from './dom.js';
import { formatAsset, daysUntil, STATUSES } from './logic.js';

export const CATS = ['bounties', 'creator', 'grants', 'hackathons', 'freelance', 'ai_services', 'beta_testing', 'referral', 'security', 'incentives'];

export const title = (ctx, o) => (ctx.lang === 'tr' && o.title_tr) || o.title;
export const desc = (ctx, o) => (ctx.lang === 'tr' && o.desc_tr) || o.desc;
export const reqs = (ctx, o) => (ctx.lang === 'tr' && o.requirements_tr) || o.requirements;
export const scopeWarn = (ctx, o) => (ctx.lang === 'tr' && o.scopeWarning_tr) || o.scopeWarning;
export const baseEv = (ctx, o) => (ctx.lang === 'tr' && o.baseEvidence_tr) || o.baseEvidence;

export function fmtDate(ctx, iso, withTime = false) {
  if (!iso) return null;
  const d = new Date(iso);
  if (!Number.isFinite(d.getTime())) return null;
  return new Intl.DateTimeFormat(ctx.lang === 'tr' ? 'tr-TR' : 'en-GB', {
    timeZone: 'UTC', year: 'numeric', month: 'short', day: '2-digit',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {})
  }).format(d) + (withTime ? ' UTC' : '');
}

export function ago(ctx, iso, now = Date.now()) {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return ctx.t('unknown');
  const m = Math.max(0, Math.round((now - t) / 6e4));
  if (m < 60) return ctx.t('agoMin', { n: m });
  if (m < 2880) return ctx.t('agoHr', { n: Math.round(m / 60) });
  return ctx.t('agoDay', { n: Math.round(m / 1440) });
}

export function rewardText(ctx, o) {
  return (ctx.lang === 'tr' && o.rewardLabel_tr) || o.rewardLabel || ctx.t('notStated');
}

export function modelLabel(ctx, m) { return m ? ctx.t('model_' + m) : ctx.t('model_none'); }

export function rightsBadge(ctx, state) {
  const s = state || 'LINK_ONLY';
  const cls = s === 'LICENSED' ? 'tag-ok'
    : s === 'OWN_ORIGINAL' || s === 'USER_LOCAL' ? 'tag-ref'
    : s === 'DISABLED_RIGHTS' ? 'tag-bad'
    : 'tag-ref';
  return el('span', { class: `tag ${cls}` }, ctx.t('rs_' + s));
}

export function transportBadge(ctx, state) {
  const s = state || 'NOT_INGESTED';
  const cls = s === 'FEED_VERIFIED' || s === 'LOCAL_VALIDATED' ? 'tag-ok'
    : s === 'FEED_STALE' || s === 'STALE' || s === 'DEGRADED' ? 'tag-warn'
    : s === 'UNAVAILABLE' || s === 'FEED_DISABLED_RIGHTS' ? 'tag-bad'
    : 'tag-ref';
  return el('span', { class: `tag ${cls}` }, ctx.t('ts_' + s));
}

export function kindLabel(ctx, o) {
  return o.kind === 'private' ? ctx.t('kind_private') : ctx.t('kind_route');
}

export function empty(ctx, key, extra) {
  return el('div', { class: 'empty', role: 'status' }, el('p', { class: 'empty-t' }, ctx.t(key)), extra || null);
}

export function sectionHead(h, text, aside) {
  return el('div', { class: 'sechead' }, el(h, null, text), aside ? el('span', { class: 'mono muted' }, aside) : null);
}

export function oppRow(ctx, o, opts = {}) {
  const saved = ctx.ws.saved[o.id];
  const dd = daysUntil(o.deadline);
  const urgent = dd != null && dd >= 0 && dd <= 14;
  const row = el('article', { class: 'row' + (o.status === 'closed' ? ' is-closed' : ''), 'data-id': o.id });
  const meta = el('div', { class: 'row-meta mono' },
    el('span', { class: 'plat' }, o.platform || o.project),
    el('span', null, kindLabel(ctx, o)),
    rightsBadge(ctx, o.rightsState),
    o.status === 'closed' ? el('span', { class: 'tag tag-bad' }, ctx.t('closed')) : null
  );
  const head = el('h3', { class: 'row-title' },
    el('button', { class: 'linkbtn', type: 'button', onclick: () => ctx.openOpp(o.id), 'aria-label': ctx.t('openDetail', { t: title(ctx, o) }) }, title(ctx, o))
  );
  const facts = el('div', { class: 'row-facts' },
    el('span', { class: 'reward' }, rewardText(ctx, o)),
    el('span', { class: 'muted' }, modelLabel(ctx, o.rewardModel)),
    el('span', { class: urgent ? 'warn-t' : 'muted' }, o.deadline ? `${ctx.t('deadline')}: ${fmtDate(ctx, o.deadline)}` : ctx.t('verifyAtSource')),
    o.capitalRequired === 0 ? el('span', { class: 'muted' }, ctx.t('zeroCapital')) : null
  );
  const save = el('button', {
    class: 'btn-s', type: 'button',
    'aria-pressed': saved ? 'true' : 'false',
    onclick: (e) => { e.stopPropagation(); ctx.toggleSave(o); }
  }, saved ? '✓ ' + ctx.t('saved') : '+ ' + ctx.t('save'));
  row.append(
    el('div', { class: 'row-main' }, meta, head, opts.noDesc ? null : el('p', { class: 'row-desc' }, desc(ctx, o)), facts),
    el('div', { class: 'row-act' }, save)
  );
  return row;
}

export function kv(label, value) {
  return el('div', { class: 'kv' }, el('dt', null, label), el('dd', null, value));
}

export function statusSelect(ctx, id) {
  const s = ctx.ws.saved[id];
  return el('select', { 'aria-label': ctx.t('appStatus'), onchange: (e) => { s.status = e.target.value; ctx.saveWs(); ctx.rerender(); } },
    STATUSES.map((v) => el('option', { value: v, selected: s.status === v }, ctx.t('st_' + v))));
}

export function renderDrawer(ctx, o) {
  const saved = ctx.ws.saved[o.id];
  const unknown = el('span', { class: 'muted' }, ctx.t('notStated'));
  const yn = (v) => (v === true ? ctx.t('yes') : v === false ? ctx.t('no') : unknown);
  const cap = o.capitalRequired === 0 ? ctx.t('none') : o.capitalRequired == null ? unknown : formatAsset(o.capitalRequired, o.currency || 'USDC', ctx.lang);
  const dl = el('dl', { class: 'kvs' },
    kv(ctx.t('platform'), o.platform || o.project),
    kv(ctx.t('project'), o.project),
    kv(ctx.t('category'), ctx.t('cat_' + o.category)),
    kv(ctx.t('rewardModel'), modelLabel(ctx, o.rewardModel)),
    kv(ctx.t('reward'), rewardText(ctx, o)),
    kv(ctx.t('deadline'), fmtDate(ctx, o.deadline) || ctx.t('verifyAtSource')),
    kv(ctx.t('capital'), cap),
    kv(ctx.t('kyc'), yn(o.kycRequired)),
    kv(ctx.t('beginner'), yn(o.beginnerFriendly)),
    kv(ctx.t('followers'), o.followerReq === true ? ctx.t('required') : o.followerReq === false ? ctx.t('notRequired') : unknown),
    kv(ctx.t('time'), o.estimatedTime || unknown),
    kv(ctx.t('skills'), (o.skills || []).length ? o.skills.join(', ') : unknown),
    kv(ctx.t('regions'), o.regions || unknown),
    kv(ctx.t('baseEvidence'), baseEv(ctx, o) || unknown),
    kv(ctx.t('reviewedAt'), o.reviewedAt || unknown),
    kv(ctx.t('rightsPolicy'), rightsBadge(ctx, o.rightsState))
  );
  const share = () => {
    const u = new URL(location.href);
    u.hash = `explore&opp=${encodeURIComponent(o.id)}`;
    (navigator.clipboard ? navigator.clipboard.writeText(u.href) : Promise.reject()).then(
      () => ctx.toast(ctx.t('linkCopied')),
      () => ctx.toast(u.href)
    );
  };
  return el('div', { class: 'drawer-body' },
    el('p', { class: 'mono muted' }, `${o.platform || o.project} · ${kindLabel(ctx, o)}`),
    el('h2', { id: 'drawer-title' }, title(ctx, o)),
    scopeWarn(ctx, o) ? el('p', { class: 'note warn' }, scopeWarn(ctx, o)) : null,
    el('p', null, desc(ctx, o)),
    reqs(ctx, o) ? el('p', { class: 'note' }, el('strong', null, ctx.t('requirements') + ': '), reqs(ctx, o)) : null,
    dl,
    el('p', { class: 'note' }, ctx.t('noGuarantee')),
    el('div', { class: 'btnrow' },
      o.url ? extLink(o.url, ctx.t('openSource'), { class: 'btn' }) : null,
      el('button', { class: 'btn-s', type: 'button', onclick: () => ctx.toggleSave(o), 'aria-pressed': saved ? 'true' : 'false' }, saved ? '✓ ' + ctx.t('saved') : '+ ' + ctx.t('save')),
      o.kind !== 'private' ? el('button', { class: 'btn-s', type: 'button', onclick: share }, ctx.t('copyLink')) : null,
      o.kind === 'private' ? el('button', { class: 'btn-s', type: 'button', onclick: () => ctx.deletePrivateOpp(o.id) }, ctx.t('deletePrivate')) : null
    ),
    saved ? el('div', { class: 'track' },
      el('label', null, ctx.t('appStatus'), statusSelect(ctx, o.id)),
      el('label', null, ctx.t('notes'), el('textarea', { rows: 3, maxlength: 600, onchange: (e) => { saved.notes = e.target.value.slice(0, 600); ctx.saveWs(); } }, saved.notes || '')),
      el('label', null, ctx.t('myDeadline'), el('input', { type: 'date', value: saved.myDeadline || '', onchange: (e) => { saved.myDeadline = e.target.value || null; ctx.saveWs(); } }))
    ) : null
  );
}
