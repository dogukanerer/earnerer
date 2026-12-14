// DOM helpers. Nothing here ever uses innerHTML: all external text goes through textContent.
import { safeUrl } from './logic.js';

export function el(tag, attrs, ...kids) {
  const n = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v === false || v == null) continue;
      if (k === 'class') n.className = v;
      else if (k === 'text') n.textContent = v;
      else if (k.startsWith('on') && typeof v === 'function') n.addEventListener(k.slice(2), v);
      else if (k === 'dataset') Object.assign(n.dataset, v);
      else if (k === 'value' || k === 'checked' || k === 'disabled' || k === 'selected' || k === 'open') n[k] = v;
      else n.setAttribute(k, v === true ? '' : String(v));
    }
  }
  for (const c of kids.flat()) {
    if (c == null || c === false) continue;
    n.append(c.nodeType ? c : document.createTextNode(String(c)));
  }
  return n;
}

export function extLink(url, text, attrs = {}) {
  const u = safeUrl(url);
  if (!u) return el('span', { class: 'nolink', ...attrs }, text);
  return el('a', { href: u, target: '_blank', rel: 'noopener noreferrer', ...attrs }, text, el('span', { class: 'sr' }, ' (opens in new tab)'));
}

export function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }

export function download(name, mime, text) {
  const a = el('a', { href: URL.createObjectURL(new Blob([text], { type: mime })), download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
