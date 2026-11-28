'use strict';
/* global vpn, I18N, Countries */

// ------------------------------------------------------------ state
let S = null;          // app state from main
let ST = { phase: 'off' }; // connection status
let TR = { up: 0, down: 0, totalUp: 0, totalDown: 0 };
let LOGS = [];
let CHECKS = {}; // site check results by id
let chkDraft = ''; // text typed into the "add site" field (survives re-renders)
let page = 'home';
let query = '';
let countryFilter = 'all';
const collapsedCountries = new Set();
let clearingConfigurations = false;
const pinging = new Set();
let measuringSpeed = false;
const refreshingSources = new Set();

const $ = (sel, root = document) => root.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const lang = () => (S && S.lang) || 'ru';
const t = (key, params) => I18N.translate(lang(), key, params);
/** Translate a message from main: a key like 'err.badLink' or already-final text. */
const tm = (msg) => (msg ? t(msg) : '');

const ICON = {
  power: '<svg viewBox="0 0 24 24"><path d="M12 3v8M6.3 6.3a8 8 0 1 0 11.4 0"/></svg>',
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  clip: '<svg viewBox="0 0 24 24"><rect x="8" y="3" width="8" height="4" rx="1"/><path d="M8 5H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-2"/></svg>',
  link: '<svg viewBox="0 0 24 24"><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/></svg>',
  qr: '<svg viewBox="0 0 24 24"><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><path d="M14 14h3v3M21 14v.01M17 21h4v-4M14 18v3"/></svg>',
  image: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="M21 16l-5-5-8 9"/></svg>',
  rss: '<svg viewBox="0 0 24 24"><path d="M5 11a8 8 0 0 1 8 8M5 5a14 14 0 0 1 14 14"/><circle cx="6" cy="18" r="1.4"/></svg>',
  bolt: '<svg viewBox="0 0 24 24"><path d="M13 3L5 13h6l-1 8 8-10h-6z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24"><path d="M20 11a8 8 0 0 0-14.7-4.3L4 8M4 4v4h4M4 13a8 8 0 0 0 14.7 4.3L20 16M20 20v-4h-4"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  edit: '<svg viewBox="0 0 24 24"><path d="M4 20h4L19 9l-4-4L4 16zM14 6l4 4"/></svg>',
  copy: '<svg viewBox="0 0 24 24"><rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>',
  trash: '<svg viewBox="0 0 24 24"><path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/></svg>',
  chev: '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>',
  up: '<svg viewBox="0 0 24 24"><path d="M12 19V5M6 11l6-6 6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24"><path d="M12 5v14M6 13l6 6 6-6"/></svg>',
  alert: '<svg viewBox="0 0 24 24"><path d="M12 9v4M12 17h.01M10.3 3.9L2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/></svg>',
  servers: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="7" rx="2"/><rect x="3" y="13" width="18" height="7" rx="2"/><path d="M7 7.5h.01M7 16.5h.01"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};

// ------------------------------------------------------------ formatting
const UNITS = { ru: ['Б', 'КБ', 'МБ', 'ГБ', 'ТБ'], en: ['B', 'KB', 'MB', 'GB', 'TB'] };
function fmtBytes(b) {
  const u = UNITS[lang()] || UNITS.en;
  if (!b) return `0 ${u[0]}`;
  const i = Math.min(u.length - 1, Math.floor(Math.log(b) / Math.log(1024)));
  return `${(b / 1024 ** i).toFixed(i ? 1 : 0)} ${u[i]}`;
}
function fmtSpeed(b) {
  const u = UNITS[lang()] || UNITS.en;
  const ps = lang() === 'ru' ? '/с' : '/s';
  if (b < 1024) return `${b} ${u[0]}${ps}`;
  if (b < 1048576) return `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} ${u[1]}${ps}`;
  return `${(b / 1048576).toFixed(1)} ${u[2]}${ps}`;
}
function fmtDur(ms) {
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  const p = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(sec)}` : `${p(m)}:${p(sec)}`;
}
function fmtAgo(ts) {
  if (!ts) return t('sub.never');
  const m = Math.round((Date.now() - ts) / 60000);
  if (m < 1) return t('sub.justNow');
  if (m < 60) return t('sub.minAgo', { n: m });
  const h = Math.round(m / 60);
  if (h < 48) return t('sub.hAgo', { n: h });
  return t('sub.dAgo', { n: Math.round(h / 24) });
}
function pingClass(p) {
  if (p === undefined || p === null) return '';
  if (p < 0) return 'fail';
  if (p < 150) return 'good';
  if (p < 400) return 'mid';
  return 'slow';
}
function pingText(srv) {
  if (pinging.has(srv.id)) return '···';
  if (srv.ping === undefined || srv.ping === null) return '';
  if (srv.pingKind === 'icmp') return srv.ping < 0 ? t('servers.icmpNone') : `ICMP · ${srv.ping} ${t('ms')}`;
  if (srv.pingKind === 'tunnel' && srv.ping >= 0) return `VPN · ${srv.ping} ${t('ms')}`;
  return srv.ping < 0 ? t('servers.pingFail') : `${srv.ping} ${t('ms')}`;
}
function unsupportedText(u) {
  if (!u) return '';
  if (u.startsWith('transport:')) return t('unsupported.transport', { t: u.slice(10) });
  if (u === 'reality-nopbk') return t('unsupported.reality-nopbk');
  return u; // stored by an older version as plain text
}
function serverMeta(s) {
  if (s.protocol === 'amneziawg') return 'AmneziaWG · UDP';
  if (s.protocol === 'xray-group') return t('servers.balancer', { n: s.memberCount });
  const parts = [s.protocol === 'hysteria2' ? 'Hysteria 2' : 'VLESS'];
  if (s.security === 'reality') parts.push('Reality'); else if (s.security === 'tls') parts.push('TLS');
  parts.push(s.protocol === 'hysteria2' ? 'QUIC' : s.type === 'tcp' ? 'TCP' : s.type.toUpperCase());
  if (s.flow) parts.push('Vision');
  return parts.join(' · ');
}
function groupName(id) {
  if (id === 'manual') return t('servers.manual');
  const sub = S.subscriptions.find((x) => x.id === id);
  return sub ? sub.name : t('servers.subscription');
}
function countryOf(server) { return server.country || Countries.detectCountry(server.name) || 'ZZ'; }
function countryName(code) { return Countries.countryName(code, lang()); }
function countryBadge(code) {
  const short = code === 'MULTI' ? 'AUTO' : code === 'ZZ' ? '?' : code;
  const hue = [...code].reduce((n, c) => n + c.charCodeAt(0) * 17, 0) % 360;
  return `<span class="country-badge ${code === 'MULTI' ? 'multi' : ''}" style="--country-hue:${hue}" title="${esc(countryName(code))}">${esc(short)}</span>`;
}
function serverLabel(server) {
  return String(server.name || '').replace(/^[\u{1F1E6}-\u{1F1FF}]{2}\s*/u, '');
}
function renderActiveExit(info) {
  if (!info) return '';
  const active = ST.phase === 'on' ? ST.activeServers || [] : [];
  if (!active.length) return info.automatic ? `<div class="active-exit pending">${t(ST.phase === 'on' ? 'home.resolvingServer' : 'home.autoOnConnect')}</div>` : '';
  const lastConnection = active.some(s => s.lastConnection);
  return `<div class="active-exit"><div class="lbl">${t(lastConnection ? 'home.lastConnection' : 'home.currentServer')}</div>${active.map(s => `<div class="active-exit-row">${countryBadge(countryOf(s))}<div><strong>${esc(countryName(countryOf(s)))}</strong><div class="active-exit-name">${esc(serverLabel(s))}</div><div class="meta">${esc(s.host)}:${s.port}</div></div></div>`).join('')}${lastConnection ? `<div class="meta">${t('home.balancerHint')}</div>` : ''}</div>`;
}
function selectedInfo() {
  const sel = S.selected;
  if (!sel) return null;
  if (sel.kind === 'auto') {
    const n = S.servers.filter((x) => !x.unsupported && (sel.group === 'all' || x.group === sel.group)).length;
    return { name: sel.group === 'all' ? t('home.autoAll') : t('home.autoGroup', { name: groupName(sel.group) }), meta: t('home.autoMeta', { n }), automatic: true };
  }
  const srv = S.servers.find((x) => x.id === sel.id);
  if (!srv) return null;
  const automatic = srv.protocol === 'xray-group';
  return { name: automatic ? t('home.autoGroup', { name: serverLabel(srv) }) : serverLabel(srv),
    meta: `${countryName(countryOf(srv))} · ${serverMeta(srv)}`, automatic };
}

// ------------------------------------------------------------ toast / modal / menu
function toast(text, kind = '') {
  if (!text) return;
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  $('#toasts').appendChild(el);
  setTimeout(() => el.remove(), kind === 'err' ? 6000 : 3200);
}

function modal({ title, text = '', fields = [], ok, cancel, danger = false }) {
  ok = ok || t('dlg.ok');
  cancel = cancel === undefined ? t('dlg.cancel') : cancel;
  return new Promise((resolve) => {
    const root = $('#modal');
    root.innerHTML = `<div class="modal" role="dialog">
      <h2>${esc(title)}</h2>${text ? `<p>${esc(text)}</p>` : ''}
      ${fields.map((f, i) => `<div class="field">${f.label ? `<label>${esc(f.label)}</label>` : ''}
        ${f.multiline
          ? `<textarea class="input" data-i="${i}" rows="5" placeholder="${esc(f.placeholder || '')}">${esc(f.value || '')}</textarea>`
          : `<input class="input" data-i="${i}" placeholder="${esc(f.placeholder || '')}" value="${esc(f.value || '')}">`}
      </div>`).join('')}
      <div class="buttons">${cancel ? `<button class="btn ghost" data-a="cancel">${esc(cancel)}</button>` : ''}
        <button class="btn ${danger ? 'danger' : 'primary'}" data-a="ok">${esc(ok)}</button></div></div>`;
    root.classList.remove('hidden');
    const inputs = [...root.querySelectorAll('[data-i]')];
    if (inputs[0]) setTimeout(() => { inputs[0].focus(); if (inputs[0].select) inputs[0].select(); }, 30);
    const close = (val) => { root.classList.add('hidden'); root.innerHTML = ''; document.removeEventListener('keydown', onKey); resolve(val); };
    const okVal = () => (fields.length ? inputs.map((x) => x.value) : true);
    const onKey = (e) => {
      if (e.key === 'Escape') close(null);
      if (e.key === 'Enter' && (e.target.tagName !== 'TEXTAREA' || e.ctrlKey)) close(okVal());
    };
    document.addEventListener('keydown', onKey);
    root.onclick = (e) => {
      if (e.target === root) return close(null);
      const a = e.target.closest('[data-a]');
      if (a) close(a.dataset.a === 'ok' ? okVal() : null);
    };
  });
}

function menu(anchor, items) {
  closeMenu();
  const el = document.createElement('div');
  el.className = 'menu';
  el.id = 'menu';
  el.innerHTML = items.map((it, i) => (it === '-' ? '<hr>'
    : `<button data-i="${i}" class="${it.danger ? 'danger' : ''}">${it.icon || ''}<span>${esc(it.label)}</span></button>`)).join('');
  document.body.appendChild(el);
  const r = anchor.getBoundingClientRect();
  const w = el.offsetWidth; const h = el.offsetHeight;
  el.style.left = `${Math.min(window.innerWidth - w - 10, Math.max(10, r.right - w))}px`;
  el.style.top = `${r.bottom + h + 6 > window.innerHeight ? r.top - h - 6 : r.bottom + 6}px`;
  el.onclick = (e) => {
    const b = e.target.closest('[data-i]');
    if (!b) return;
    closeMenu();
    items[Number(b.dataset.i)].run();
  };
  setTimeout(() => document.addEventListener('mousedown', outside), 0);
}
function outside(e) { if (!e.target.closest('#menu')) closeMenu(); }
function closeMenu() { const m = $('#menu'); if (m) m.remove(); document.removeEventListener('mousedown', outside); }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });

// ------------------------------------------------------------ actions
async function call(name, ...args) {
  try { return await vpn[name](...args); } catch (e) { toast(e.message, 'err'); return { ok: false }; }
}

async function needAdminFlow() {
  const yes = await modal({ title: t('admin.title'), text: t('admin.text'), ok: t('admin.restart') });
  if (yes) {
    const r = await call('restartAsAdmin');
    if (!r.ok && r.error) toast(tm(r.error), 'err');
  }
}

async function toggle() {
  const r = await call('toggle');
  if (r && r.needAdmin) needAdminFlow();
}

function reportImport(r) {
  if (r.canceled) return;
  if (r.error) { toast(tm(r.error), 'err'); return; }
  if (!r.added && r.errors?.includes('err.awgProfile')) { toast(tm('err.awgProfile'), 'err'); return; }
  if (r.subscriptionUrl) { addSubscriptionDialog(r.subscriptionUrl); return; }
  if (r.added) toast(t('add.added', { n: r.added }), 'ok');
  else if (r.found) toast(t('add.dupes'));
  else toast(t('add.none'), 'err');
  if (r.errors && r.errors.length) toast(t('add.skipped', { n: r.errors.length }), 'err');
}

async function pasteLinkDialog() {
  const v = await modal({ title: t('add.title'), text: t('add.text'), fields: [{ multiline: true, placeholder: 'vless://…' }], ok: t('dlg.add') });
  if (v && v[0].trim()) reportImport(await call('importText', v[0]));
}

async function addSubscriptionDialog(url = '') {
  const v = await modal({
    title: t('subdlg.title'),
    text: t('subdlg.text'),
    fields: [{ label: t('subdlg.url'), placeholder: 'https://…', value: url }, { label: t('subdlg.name'), placeholder: t('subdlg.namePh') }],
    ok: t('dlg.add'),
  });
  if (!v) return;
  toast(t('subdlg.loading'));
  const r = await call('addSubscription', v[0], v[1]);
  if (r.ok) toast(t('subdlg.added', { n: r.count }), 'ok');
  else toast(tm(r.error) || t('subdlg.failed'), 'err');
}

async function scanScreen() {
  const r = await call('scanScreen');
  if (r.ok) reportImport(r); else toast(tm(r.error), 'err');
}

function addMenu(anchor) {
  menu(anchor, [
    { icon: ICON.clip, label: t('add.clipboard'), run: async () => reportImport(await call('importClipboard')) },
    { icon: ICON.link, label: t('add.manual'), run: pasteLinkDialog },
    { icon: ICON.down, label: t('add.file'), run: async () => reportImport(await call('importFile')) },
    '-',
    { icon: ICON.qr, label: t('add.qrScreen'), run: scanScreen },
    { icon: ICON.image, label: t('add.qrFile'), run: async () => { const r = await call('scanFile'); if (r.ok) reportImport(r); else if (!r.canceled) toast(tm(r.error), 'err'); } },
    '-',
    { icon: ICON.rss, label: t('add.sub'), run: () => addSubscriptionDialog() },
  ]);
}

async function pingGroup(group) {
  S.servers.filter((x) => group === 'all' || x.group === group).forEach((x) => pinging.add(x.id));
  render();
  await call('ping', group);
  pinging.clear();
  render();
}

function serverMenu(anchor, srv) {
  menu(anchor, [
    ...(srv.engine === 'awg' ? [{ icon: ICON.bolt, label: t('servers.ping'), run: async () => {
      pinging.add(srv.id); render();
      try { await call('ping', null, srv.id); } finally { pinging.delete(srv.id); render(); }
    } }] : []),
    { icon: ICON.edit, label: t('menu.rename'), run: async () => {
      const v = await modal({ title: t('rename.title'), fields: [{ value: srv.name }], ok: t('dlg.save') });
      if (v) call('renameServer', srv.id, v[0]);
    } },
    { icon: ICON.copy, label: t('menu.copyLink'), run: async () => { await call('copyLink', srv.id); toast(t('copied'), 'ok'); } },
    { icon: ICON.edit, label: t('menu.note'), run: async () => {
      const value = await modal({ title: t('menu.note'), fields: [{ value: srv.note, placeholder: t('note.example') }], ok: t('dlg.save') });
      if (!value) return;
      const result = await call('setServerNote', srv.id, value[0]);
      if (result.error) toast(tm(result.error), 'err');
    } },
    '-',
    { icon: ICON.trash, label: t('menu.delete'), danger: true, run: () => call('removeServer', srv.id) },
  ]);
}

function groupMenu(anchor, id) {
  const sub = S.subscriptions.find((x) => x.id === id);
  menu(anchor, [
    { icon: ICON.edit, label: t('menu.editSub'), run: async () => {
      const v = await modal({ title: t('subedit.title'), fields: [{ label: t('subedit.name'), value: sub.name }, { label: t('subedit.url'), value: sub.url }], ok: t('dlg.save') });
      if (v) { await call('editSubscription', id, { name: v[0], url: v[1] }); if (v[1].trim() !== sub.url) call('updateSubscription', id); }
    } },
    { icon: ICON.copy, label: t('menu.copySub'), run: () => { navigator.clipboard.writeText(sub.url); toast(t('copied'), 'ok'); } },
    '-',
    { icon: ICON.trash, label: t('menu.deleteSub'), danger: true, run: async () => {
      const yes = await modal({ title: t('subdel.title'), text: t('subdel.text', { name: sub.name }), ok: t('dlg.delete'), danger: true });
      if (yes) call('removeSubscription', id);
    } },
  ]);
}

// ------------------------------------------------------------ rule-set picker
let CATALOG = null; // ['geosite-youtube', 'geoip-ru', ...]
const POPULAR = [
  'geosite-blocked@ru', 'geoip-blocked@ru',
  'geosite-youtube', 'geosite-telegram', 'geoip-telegram', 'geosite-discord', 'acl-Discord',
  'geosite-instagram', 'geosite-facebook', 'geoip-facebook', 'geosite-twitter', 'geoip-twitter', 'geosite-whatsapp',
  'geosite-openai', 'geoip-openai', 'geosite-anthropic', 'geosite-google', 'geoip-google', 'geosite-netflix', 'geoip-netflix',
  'geosite-spotify', 'geosite-tiktok', 'geosite-linkedin', 'geosite-github', 'geosite-microsoft', 'geosite-apple', 'geosite-notion',
  'geosite-category-ru', 'geoip-ru',
];
const setLabel = (n) => n.replace(/^(geosite|geoip|acl)-/, '$1:');

async function openPicker(setKey) {
  const titles = { proxy: t('routing.vpnList'), direct: t('routing.directList') };
  const selected = new Set(((S.routing.sets || {})[setKey]) || []);
  const root = $('#modal');
  root.innerHTML = `<div class="modal picker" role="dialog">
    <h2>${esc(t('picker.title', { list: titles[setKey] }))}</h2>
    <p>${esc(t('picker.text'))}</p>
    <div class="search">${ICON.search}<input class="input" id="pick-q" placeholder="${esc(t('picker.search'))}" spellcheck="false"></div>
    <div class="pick-info muted small" id="pick-info"></div>
    <div class="pick-list" id="pick-list"><div class="muted small" style="padding:14px">${esc(t('picker.loading'))}</div></div>
    <div class="buttons"><span class="muted small grow" id="pick-count"></span>
      <button class="btn ghost" data-a="cancel">${esc(t('dlg.cancel'))}</button>
      <button class="btn primary" data-a="ok">${esc(t('dlg.ok'))}</button></div></div>`;
  root.classList.remove('hidden');
  const q = $('#pick-q');
  setTimeout(() => q.focus(), 30);

  const draw = () => {
    const list = $('#pick-list');
    $('#pick-count').textContent = t('picker.count', { n: selected.size });
    if (!CATALOG) return;
    const query = q.value.trim().toLowerCase().replace(/^(geosite|geoip|acl)[:-]/, '');
    let names;
    if (!query) {
      const pop = POPULAR.filter((n) => CATALOG.includes(n));
      names = [...selected, ...pop.filter((n) => !selected.has(n))];
      $('#pick-info').textContent = t('picker.popular');
    } else {
      const bare = (n) => n.replace(/^(geosite|geoip|acl)-/, '').toLowerCase();
      const hits = CATALOG.filter((n) => bare(n).includes(query));
      hits.sort((a, b) => (bare(a).startsWith(query) ? 0 : 1) - (bare(b).startsWith(query) ? 0 : 1) || a.length - b.length || a.localeCompare(b));
      names = hits.slice(0, 150);
      $('#pick-info').textContent = hits.length ? t('picker.found', { n: hits.length }) : '';
    }
    list.innerHTML = names.length
      ? names.map((n) => `<button class="pick-row ${selected.has(n) ? 'on' : ''}" data-n="${esc(n)}"><span>${esc(setLabel(n))}</span><span class="check">${selected.has(n) ? '✓' : ''}</span></button>`).join('')
      : `<div class="muted small" style="padding:14px">${esc(t('picker.none'))}</div>`;
  };

  const close = async (save) => {
    root.classList.add('hidden');
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
    if (save) {
      const sets = { proxy: [], direct: [], ...(S.routing.sets || {}) };
      sets[setKey] = [...selected];
      await call('setRouting', { sets });
    }
  };
  const onKey = (e) => { if (e.key === 'Escape') close(false); };
  document.addEventListener('keydown', onKey);
  q.addEventListener('input', draw);
  root.onclick = (e) => {
    if (e.target === root) return close(false);
    const row = e.target.closest('[data-n]');
    if (row) {
      const n = row.dataset.n;
      if (selected.has(n)) selected.delete(n); else selected.add(n);
      row.classList.toggle('on', selected.has(n));
      row.querySelector('.check').textContent = selected.has(n) ? '✓' : '';
      $('#pick-count').textContent = t('picker.count', { n: selected.size });
      return;
    }
    const a = e.target.closest('[data-a]');
    if (a) close(a.dataset.a === 'ok');
  };

  draw();
  if (!CATALOG) {
    const r = await call('ruleCatalog');
    if (!$('#pick-list')) return; // closed meanwhile
    if (r.ok) {
      CATALOG = r.names;
      if (r.stale) toast(t('picker.stale'));
      draw();
    } else {
      $('#pick-list').innerHTML = `<div class="banner err" style="margin:10px">${ICON.alert}<div class="grow">${esc(tm(r.error))}</div></div>`;
    }
  }
}

// ------------------------------------------------------------ pages
function statusTitle() {
  return t({ on: 'status.on', connecting: 'status.connecting', error: 'status.error' }[ST.phase] || 'status.off');
}

function presetHint() {
  const r = S.routing;
  if (r.preset === 'direct') return t('preset.directHint');
  return r.ruDirect ? t('preset.globalRuHint') : t('preset.globalHint');
}

function renderHome() {
  const info = selectedInfo();
  const banners = [];
  if (ST.phase === 'error' && ST.error) banners.push(`<div class="banner err">${ICON.alert}<div class="grow">${esc(tm(ST.error))}</div></div>`);
  for (const w of ST.warnings || []) banners.push(`<div class="banner warn">${ICON.alert}<div class="grow">${esc(tm(w))}</div></div>`);
  const mode = S.settings.mode;
  const preset = S.routing.preset;
  let sub = '';
  if (ST.phase === 'on') sub = fmtDur(Date.now() - ST.since);
  else if (info && ST.phase === 'off') sub = t('status.tapToConnect');
  return `
  ${banners.join('')}
  <div class="home">
    <section class="card hero">
      <button class="power ${ST.phase}" id="power" ${!info && ST.phase !== 'on' ? 'disabled' : ''}>${ICON.power}</button>
      <div class="state-title">${statusTitle()}</div>
      <div class="state-sub" id="state-sub">${esc(sub)}</div>
      ${info
    ? `<button class="server-pill" data-go="servers"><div style="min-width:0"><div class="name">${esc(info.name)}</div><div class="meta">${esc(info.meta)}</div></div><span class="chev">${ICON.chev}</span></button>`
    : `<div class="hint" style="margin-top:22px">${t('home.addFirst')}</div>
       <button class="btn primary" style="margin-top:12px" id="home-add">${ICON.plus}${t('home.addServer')}</button>`}
      ${renderActiveExit(info)}
    </section>
    <aside>
      <section class="card">
        <div class="side-block">
          <div class="lbl">${t('home.speed')}</div>
          <div class="stats">
            <div class="stat"><div class="k">${ICON.down}${t('home.download')}</div><div class="v" id="sp-down">${fmtSpeed(TR.down)}</div><div class="t" id="tt-down">${fmtBytes(TR.totalDown)}</div></div>
            <div class="stat"><div class="k">${ICON.up}${t('home.upload')}</div><div class="v" id="sp-up">${fmtSpeed(TR.up)}</div><div class="t" id="tt-up">${fmtBytes(TR.totalUp)}</div></div>
          </div>
        </div>
        <div class="side-block">
          <div class="lbl">${t('home.mode')}</div>
          <div class="seg"><button data-mode="proxy" class="${mode === 'proxy' ? 'on' : ''}">${t('mode.proxy')}</button><button data-mode="tun" class="${mode === 'tun' ? 'on' : ''}">${t('mode.tun')}</button></div>
          <div class="hint">${mode === 'proxy' ? t('mode.proxyHint') : `${t('mode.tunHint')}${S.isAdmin ? '' : ` ${t('mode.tunNeedsAdmin')}`}`}</div>
        </div>
        <div class="side-block">
          <div class="lbl">${t('home.routing')}</div>
          <div class="seg"><button data-preset="global" class="${preset !== 'direct' ? 'on' : ''}">${t('preset.global')}</button><button data-preset="direct" class="${preset === 'direct' ? 'on' : ''}">${t('preset.direct')}</button></div>
          <div class="hint">${presetHint()}</div>
        </div>
        ${ST.phase === 'on' ? `<div class="side-block measure-actions"><button class="btn" id="delay">${ICON.bolt}${t('home.realDelay')}</button>
          <button class="btn" id="measure-speed" title="${t('home.speedHint')}" ${measuringSpeed ? 'disabled' : ''}>${ICON.down}${t(measuringSpeed ? 'home.checking' : 'home.speed')}</button></div>` : ''}
      </section>
    </aside>
  </div>
  ${renderChecks()}`;
}

// ------------------------------------------------------------ site availability panel
function checkHost(url) {
  try { const u = new URL(url); return u.host + (u.pathname !== '/' ? u.pathname : ''); } catch { return url; }
}

function checkStatusHtml(r) {
  if (!r) return `<span class="chk-text muted">${t('check.never')}</span>`;
  if (r.state === 'checking') return `<span class="chk-text muted">${t('check.checking')}</span>`;
  const via = r.via === 'vpn' ? t('check.viaVpn') : t('check.viaDirect');
  if (r.state === 'fail') return `<span class="chk-text bad">${esc(t('check.fail'))}: ${esc(t(`check.err.${r.error}`) === `check.err.${r.error}` ? r.error : t(`check.err.${r.error}`))}</span><span class="chk-via">${via}</span>`;
  const cls = r.state === 'ok' ? 'good' : 'mid';
  return `<span class="chk-text ${cls}">${esc(t(r.state === 'ok' ? 'check.ok' : 'check.httpError'))} · ${r.code} · ${r.ms} ${t('ms')}</span><span class="chk-via">${via}</span>`;
}

function renderChecks() {
  const list = S.checks || [];
  const busy = list.some((c) => CHECKS[c.id] && CHECKS[c.id].state === 'checking');
  return `<section class="card checks">
    <div class="checks-head">
      <div><h2>${t('check.title')}</h2><div class="muted small">${ST.phase === 'on' ? t('check.subVpn') : t('check.subDirect')}</div></div>
      ${list.length ? `<button class="btn" id="chk-all" ${busy ? 'disabled' : ''}>${ICON.refresh}${t('check.runAll')}</button>` : ''}
    </div>
    <div class="chk-list">${list.map((c) => {
    const r = CHECKS[c.id];
    const dot = !r ? '' : r.state === 'checking' ? 'checking' : r.state === 'ok' ? 'good' : r.state === 'warn' ? 'mid' : 'bad';
    return `<div class="chk-row" data-chkrow="${c.id}">
        <span class="chk-dot ${dot}"></span>
        <span class="chk-host" title="${esc(c.url)}">${esc(checkHost(c.url))}</span>
        <span class="chk-status" data-chkstatus="${c.id}">${checkStatusHtml(r)}</span>
        <button class="icon-btn" data-chkrun="${c.id}" title="${esc(t('check.recheck'))}">${ICON.refresh}</button>
        <button class="icon-btn" data-chkdel="${c.id}" title="${esc(t('check.remove'))}">${ICON.x}</button>
      </div>`;
  }).join('') || `<div class="muted small" style="padding:10px 2px">${t('check.empty')}</div>`}</div>
    <form class="chk-add" id="chk-form">
      <input class="input" id="chk-input" placeholder="${esc(t('check.placeholder'))}" spellcheck="false" autocomplete="off">
      <button class="btn" type="submit">${ICON.plus}${t('check.add')}</button>
    </form>
  </section>`;
}

async function clearConfigurationsDialog() {
  if (clearingConfigurations) return;
  const confirmed = await modal({ title: t('clearConfigs.title'),
    text: t('clearConfigs.text', { servers: S.servers.length, subs: S.subscriptions.length }),
    ok: t('clearConfigs.confirm'), danger: true });
  if (!confirmed) return;
  clearingConfigurations = true;
  render();
  try {
    const result = await call('clearConfigurations');
    if (result.ok) {
      query = ''; countryFilter = 'all'; collapsedCountries.clear(); pinging.clear();
      toast(t('clearConfigs.done'), 'ok');
    } else toast(tm(result.error) || t('clearConfigs.failed'), 'err');
  } finally { clearingConfigurations = false; render(); }
}

function renderServers() {
  if (!S.servers.length && !S.subscriptions.length) {
    return `<h1>${t('servers.title')}</h1><p class="sub">${t('servers.emptySub')}</p>
    <div class="card empty">${ICON.servers}<h2>${t('servers.emptyTitle')}</h2>
      <div>${t('servers.emptyText')}</div>
      <div class="row">
        <button class="btn primary" data-act="clipboard">${ICON.clip}${t('servers.fromClipboardShort')}</button>
        <button class="btn" data-act="paste">${ICON.link}${t('servers.enterLinkShort')}</button>
        <button class="btn" data-act="file">${ICON.down}${t('add.file')}</button>
        <button class="btn" data-act="qr">${ICON.qr}${t('servers.qrShort')}</button>
        <button class="btn" data-act="sub">${ICON.rss}${t('servers.subShort')}</button>
      </div></div>`;
  }
  const q = query.trim().toLowerCase();
  const countryCounts = new Map();
  for (const server of S.servers) { const code = countryOf(server); countryCounts.set(code, (countryCounts.get(code) || 0) + 1); }
  if (countryFilter !== 'all' && !countryCounts.has(countryFilter)) countryFilter = 'all';
  const orderedCountries = [...countryCounts.keys()].sort((a, b) => {
    const rank = c => c === 'MULTI' ? 0 : c === 'ZZ' ? 2 : 1;
    return rank(a) - rank(b) || countryName(a).localeCompare(countryName(b), lang());
  });
  const groups = [{ id: 'manual' }, ...S.subscriptions.map((s) => ({ id: s.id, sub: s }))];
  const sel = S.selected || {};
  const locale = lang() === 'ru' ? 'ru-RU' : 'en-US';
  const html = groups.map(({ id, sub }) => {
    const list = S.servers.filter((x) => x.group === id && (countryFilter === 'all' || countryOf(x) === countryFilter) &&
      (!q || [x.name, x.host, countryOf(x), Countries.countryName(countryOf(x), 'ru'), Countries.countryName(countryOf(x), 'en')].some(v => String(v).toLowerCase().includes(q))));
    if (!sub && !list.length) return '';
    if ((q || countryFilter !== 'all') && !list.length) return '';
    const autoOn = sel.kind === 'auto' && sel.group === id;
    let info = '';
    if (sub) {
      if (sub.error) info = `<span class="info err" title="${esc(sub.error)}">${esc(t('sub.error', { e: tm(sub.error).slice(0, 60) }))}</span>`;
      else info = `<span class="info">${fmtAgo(sub.updatedAt)}</span>`;
      if (sub.usage && sub.usage.total) {
        const used = (sub.usage.upload || 0) + (sub.usage.download || 0);
        const pct = Math.min(100, (used / sub.usage.total) * 100);
        info += `<span class="info" title="${esc(t('sub.used', { used: fmtBytes(used), total: fmtBytes(sub.usage.total) }))}">· ${fmtBytes(used)} / ${fmtBytes(sub.usage.total)}</span><span class="usage"><i style="width:${pct}%"></i></span>`;
      }
      if (sub.usage && sub.usage.expire) info += `<span class="info">· ${t('sub.until', { date: new Date(sub.usage.expire * 1000).toLocaleDateString(locale) })}</span>`;
    }
    return `<section class="group">
      <div class="group-head">
        <h2>${esc(groupName(id))} <span class="count">${list.length}</span></h2>${info}
        <div class="actions">
          ${list.length > 1 ? `<button class="chip-btn ${autoOn ? 'on' : ''}" data-auto="${id}" title="${t('servers.autoTitle')}">${ICON.bolt}${t('servers.auto')}</button>` : ''}
          <button class="chip-btn" data-ping="${id}">${t('servers.ping')}</button>
          ${sub ? `<button class="icon-btn" data-subupd="${id}" title="${t('servers.update')}">${ICON.refresh}</button><button class="icon-btn" data-submenu="${id}">${ICON.dots}</button>` : ''}
        </div>
      </div>
      ${list.length ? orderedCountries.map(code => {
        const members = list.filter(s => countryOf(s) === code);
        if (!members.length) return '';
        const key = `${id}:${code}`;
        return `<details class="country-section" data-country-section="${esc(key)}" ${q || !collapsedCountries.has(key) ? 'open' : ''}>
          <summary>${countryBadge(code)}<span class="country-heading">${esc(countryName(code))}<small>${t('servers.countryCount', { n: members.length })}</small></span><span class="country-chevron">${ICON.chev}</span></summary>
          <div class="server-grid">${members.map((s) => `
        <div class="srv ${sel.kind === 'server' && sel.id === s.id ? 'sel' : ''} ${s.unsupported ? 'bad' : ''}" data-srv="${s.id}" title="${esc(unsupportedText(s.unsupported) || s.host)}">
          ${countryBadge(code)}<div class="main"><div class="name">${esc(serverLabel(s))}</div><div class="country-caption">${esc(countryName(code))}</div><div class="meta">${esc(s.unsupported ? unsupportedText(s.unsupported) : serverMeta(s))}</div>
            ${s.note ? `<div class="server-note" title="${esc(s.note)}">${esc(s.note)}</div>` : ''}</div>
          <span class="ping ${pingClass(s.ping)}" data-pingval="${s.id}">${pingText(s)}</span>
          <button class="icon-btn" data-srvmenu="${s.id}">${ICON.dots}</button>
        </div>`).join('')}</div></details>`;
      }).join('') : `<div class="muted small" style="padding:4px 2px">${t('servers.subEmpty')}</div>`}
    </section>`;
  }).join('');

  return `<div class="page-head"><div><h1>${t('servers.title')}</h1><p class="sub">${t('servers.sub')}</p></div><button class="btn danger" id="clear-configs" ${clearingConfigurations ? 'disabled' : ''}>${ICON.trash}${t(clearingConfigurations ? 'clearConfigs.clearing' : 'clearConfigs.button')}</button></div>
  <div class="toolbar">
    <div class="search">${ICON.search}<input class="input" id="search" placeholder="${t('servers.search')}" value="${esc(query)}"></div>
    <button class="btn" data-ping="all">${t('servers.pingAll')}</button>
    ${S.subscriptions.length ? `<button class="btn" id="upd-all">${ICON.refresh}${t('servers.updateSubs')}</button>` : ''}
    <button class="btn primary" id="add">${ICON.plus}${t('servers.add')}</button>
  </div>
  <div class="country-filters" aria-label="${t('servers.countries')}"><button class="chip-btn ${countryFilter === 'all' ? 'on' : ''}" data-country-filter="all">${t('servers.allCountries')} <span>${S.servers.length}</span></button>${orderedCountries.map(code => `<button class="chip-btn ${countryFilter === code ? 'on' : ''}" data-country-filter="${code}">${esc(countryName(code))} <span>${countryCounts.get(code)}</span></button>`).join('')}</div>
  ${html || `<div class="muted">${t('servers.nothingFound')}</div>`}`;
}

function renderRuleSources() {
  const labels = { geoip: 'GeoIP', geosite: 'GeoSite', acl: 'ACL4SSR' };
  const date = ts => ts ? new Date(ts).toLocaleString(lang(), { dateStyle: 'short', timeStyle: 'short' }) : t('sources.noDate');
  return `<section class="card rule-sources"><h2>${t('sources.title')}</h2>
    <p class="muted small">${t('sources.hint')}</p>
    ${(S.ruleSources || []).map(({ kind, directory, files }) => {
      const busy = refreshingSources.has(kind);
      const latest = files.reduce((max, f) => Math.max(max, f.updatedAt), 0);
      const caption = !files.length ? t('sources.empty') : t('sources.updatedAt', { date: date(latest) });
      return `<div class="source-row"><div class="row"><div class="grow">
        <b>${labels[kind]}</b><div class="muted small source-url">${esc(directory)}</div>
        <small>${esc(caption)}</small></div>
        <button class="btn" data-source="${kind}" ${busy || !files.length ? 'disabled' : ''}>${ICON.refresh}${t(busy ? 'sources.loading' : 'servers.update')}</button></div>
        ${files.length ? `<details><summary>${t('sources.files', { n: files.length })}</summary>${files.map(f =>
          `<div class="source-url">${esc(f.url)}<small> · ${esc(date(f.updatedAt))}</small></div>`).join('')}</details>` : ''}</div>`;
    }).join('')}</section>`;
}

function renderRouting() {
  const r = S.routing;
  const listOnly = r.preset === 'direct';
  const setKeyOf = { proxyDomains: 'proxy', directDomains: 'direct' };
  const list = (key, title, hint, ph) => {
    const setKey = setKeyOf[key];
    const picked = setKey ? ((r.sets || {})[setKey] || []) : [];
    return `<div class="card list-card">
      <div class="list-head"><b>${title}</b>${setKey ? `<button class="chip-btn" data-pick="${setKey}" title="${esc(t('picker.btnTitle'))}">${ICON.plus}${t('picker.btn')}</button>` : ''}</div>
      <small>${hint}</small>
      ${picked.length ? `<div class="set-chips">${picked.map((n) => `<span class="set-chip" title="${esc(n)}">${esc(setLabel(n))}<button data-unpick="${setKey}" data-name="${esc(n)}" title="${esc(t('picker.remove'))}">×</button></span>`).join('')}</div>` : ''}
      <textarea data-route="${key}" rows="6" placeholder="${esc(ph)}" spellcheck="false">${esc(r[key])}</textarea></div>`;
  };
  const toggleRow = (key, title, hint) => `<div class="setting">
    <div class="label"><b>${title}</b><small>${hint}</small></div>
    <div class="ctrl"><label class="switch"><input type="checkbox" data-routebool="${key}" ${r[key] ? 'checked' : ''}><span></span></label></div>
  </div>`;

  const lists = listOnly
    ? [
      list('proxyDomains', t('routing.vpnList'), t('routing.vpnListHint'), 'youtube.com\ninstagram.com\nchatgpt.com'),
      list('proxyProcesses', t('routing.proxyProc'), t('routing.proxyProcHint'), 'telegram.exe\ndiscord.exe'),
    ]
    : [
      list('directDomains', t('routing.directList'), t('routing.directListHint'), 'mybank.com\ngosuslugi.ru'),
      list('directProcesses', t('routing.directProc'), t('routing.directProcHint'), 'steam.exe\nqbittorrent.exe'),
    ];

  return `<h1>${t('routing.title')}</h1><p class="sub">${t('routing.sub')}</p>
  <div class="presets">
    <button class="preset ${!listOnly ? 'on' : ''}" data-preset="global"><span class="dot"></span><span><b>${t('routing.globalTitle')}</b><small>${t('routing.globalText')}</small></span></button>
    <button class="preset ${listOnly ? 'on' : ''}" data-preset="direct"><span class="dot"></span><span><b>${t('routing.directTitle')}</b><small>${t('routing.directText')}</small></span></button>
  </div>
  <div class="card" style="margin-bottom:14px">
    ${listOnly ? '' : toggleRow('ruDirect', t('routing.ruDirect'), t('routing.ruDirectHint'))}
    ${toggleRow('blockAds', t('routing.ads'), t('routing.adsHint'))}
    <div class="setting lan-note"><div class="label"><small>${t('routing.lanNote')}</small></div></div>
  </div>
  <div class="lists">${lists.join('')}</div>${renderRuleSources()}`;
}

function editDns(key) {
  const local = key === 'dnsLocal';
  const current = S.settings[key];
  const root = $('#modal');
  root.innerHTML = `<form class="modal" role="dialog" aria-labelledby="dns-title">
    <h2 id="dns-title">${t(key)}</h2><p>${t(key + '.hint')}</p>
    <div class="field"><label for="dns-type">${t('dns.type')}</label><select class="input" id="dns-type">
      ${local ? `<option value="system">${t('dns.system')}</option>` : ''}
      <option value="https">DoH (HTTPS)</option><option value="udp">DNS (UDP)</option>
    </select></div>
    <div class="field"><label for="dns-url">URL</label><input class="input" id="dns-url" type="url" placeholder="https://dns.google/dns-query"></div>
    <div class="field"><label for="dns-ip">IP</label><input class="input" id="dns-ip" placeholder="8.8.8.8"></div>
    <p role="alert" id="dns-error" hidden></p>
    <div class="buttons"><button type="button" class="btn ghost" id="dns-cancel">${t('dlg.cancel')}</button>
      <button class="btn primary" type="submit">${t('dlg.save')}</button></div></form>`;
  const form = root.querySelector('form');
  const type = $('#dns-type'), url = $('#dns-url'), ip = $('#dns-ip'), error = $('#dns-error');
  type.value = current.type;
  url.value = current.url || (current.type === 'system' ? 'https://dns.google/dns-query' : '');
  ip.value = current.ip || (local ? '8.8.8.8' : '1.1.1.1');
  function update() {
    url.disabled = url.parentElement.hidden = type.value !== 'https';
    ip.disabled = ip.parentElement.hidden = type.value === 'system';
    error.hidden = true;
  }
  function close() {
    root.classList.add('hidden'); root.replaceChildren(); root.onclick = null;
    document.removeEventListener('keydown', onKey);
  }
  const onKey = event => { if (event.key === 'Escape') close(); };
  type.onchange = update;
  $('#dns-cancel').onclick = close;
  root.onclick = event => { if (event.target === root) close(); };
  document.addEventListener('keydown', onKey);
  form.onsubmit = async event => {
    event.preventDefault();
    const save = form.querySelector('[type=submit]');
    if (save.disabled) return;
    save.disabled = true;
    const result = await call('setSettings', { [key]: { type: type.value, url: url.value, ip: ip.value } });
    if (!form.isConnected) return;
    if (result.ok) return close();
    save.disabled = false;
    error.textContent = tm(result.error) || t('dns.failed');
    error.hidden = false;
  };
  update();
  root.classList.remove('hidden');
  type.focus();
}

function renderSettings() {
  const s = S.settings;
  const toggleRow = (key, title, hint) => `<div class="setting"><div class="label"><b>${title}</b><small>${hint}</small></div>
    <div class="ctrl"><label class="switch"><input type="checkbox" data-set="${key}" ${s[key] ? 'checked' : ''}><span></span></label></div></div>`;
  const select = (key, title, hint, opts) => `<div class="setting"><div class="label"><b>${title}</b><small>${hint}</small></div>
    <div class="ctrl"><select class="input" data-set="${key}">${opts.map(([v, l]) => `<option value="${esc(v)}" ${String(s[key]) === String(v) ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></div></div>`;
  const versions = [
    t('settings.appVersion', { v: S.version }),
    S.coreVersion ? t('settings.core', { v: S.coreVersion }) : t('settings.coreMissing'),
    S.xrayVersion ? `Xray ${S.xrayVersion}` : t('settings.xrayMissing'),
  ];
  if (S.isAdmin) versions.push(t('settings.admin'));
  return `<h1>${t('settings.title')}</h1><p class="sub">${esc(versions.join(' · '))}</p>
  <section class="card">
    <h2 style="margin-bottom:8px">${t('settings.general')}</h2>
    ${select('language', t('settings.language'), t('settings.languageHint'), [['auto', t('lang.auto')], ['ru', 'Русский'], ['en', 'English']])}
    ${toggleRow('autoConnect', t('settings.autoConnect'), t('settings.autoConnectHint'))}
    ${toggleRow('launchAtLogin', t('settings.login'), t('settings.loginHint'))}
    ${toggleRow('closeToTray', t('settings.tray'), t('settings.trayHint'))}
    ${select('subUpdateHours', t('settings.subUpdate'), t('settings.subUpdateHint'), [0, 3, 12, 24].map((h) => [h, t(`subupd.${h}`)]))}
  </section>
  <section class="card">
    <h2 style="margin-bottom:8px">${t('settings.connection')}</h2>
    ${['dnsRemote', 'dnsLocal'].map(key => {
      const profile = s[key];
      const summary = profile.type === 'system' ? t('dns.system') : `${profile.type === 'udp' ? 'UDP' : 'DoH'} · ${profile.ip}`;
      return `<div class="setting"><div class="label"><b>${t(key)}</b><small>${esc(summary)}</small></div>
        <button class="btn" data-dns="${key}">${t('dns.edit')}</button></div>`;
    }).join('')}
    ${toggleRow('ipv6', 'IPv6', t('settings.ipv6Hint'))}
    <div class="setting"><div class="label"><b>${t('settings.port')}</b><small>${t('settings.portHint')}</small></div>
      <div class="ctrl"><input class="input" type="number" min="1024" max="65535" data-set="mixedPort" value="${esc(s.mixedPort)}" style="width:110px"></div></div>
    ${select('tunStack', t('settings.stack'), t('settings.stackHint'), ['mixed', 'system', 'gvisor'].map((v) => [v, t(`stack.${v}`)]))}
    ${select('logLevel', t('settings.log'), t('settings.logHint'), ['warn', 'info', 'debug'].map((v) => [v, t(`log.${v}`)]))}
  </section>
  <section class="card"><div class="row"><div class="grow"><b>${t('settings.data')}</b><div class="muted small">${t('settings.dataHint')}</div></div><button class="btn" id="open-data">${t('settings.open')}</button></div></section>`;
}

function renderLogs() {
  return `<div class="page-head"><div><h1>${t('logs.title')}</h1><p class="sub">${t('logs.sub')}</p></div>
    <div class="row"><button class="btn" id="copy-log">${ICON.copy}${t('logs.copy')}</button><button class="btn" id="clear-log">${ICON.trash}${t('logs.clear')}</button></div></div>
  <div class="log" id="log">${LOGS.map(logLine).join('') || `<span class="t">${t('logs.empty')}</span>`}</div>`;
}
function logLine(e) {
  const cls = /ERROR|FATAL/.test(e.line) ? 'e' : /WARN/.test(e.line) ? 'w' : '';
  const line = e.line.replace(/^[+-]\d{4}\s+\d{4}-\d\d-\d\d\s+/, '');
  return `<div class="${cls}">${esc(line)}</div>`;
}

// ------------------------------------------------------------ render & events
function renderStatic() {
  document.documentElement.lang = lang();
  document.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  document.querySelectorAll('[data-i18n-title]').forEach((el) => { el.title = t(el.dataset.i18nTitle); });
}

function renderSidebar() {
  const el = $('#sidebar-status');
  el.innerHTML = `<div style="color:var(--text);font-weight:600">${statusTitle()}</div>${ST.phase === 'on'
    ? `<div class="speed"><span>↓ ${fmtSpeed(TR.down)}</span><span>↑ ${fmtSpeed(TR.up)}</span></div>` : ''}`;
  document.body.classList.toggle('is-on', ST.phase === 'on');
}

function render() {
  if (!S) return;
  const el = $('#page');
  const scroll = el.scrollTop;
  const focused = document.activeElement && document.activeElement.id;
  const pages = { home: renderHome, servers: renderServers, routing: renderRouting, settings: renderSettings, logs: renderLogs };
  renderStatic();
  el.innerHTML = pages[page]();
  el.scrollTop = scroll;
  if (focused === 'search') { const s = $('#search'); s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
  const chk = $('#chk-input');
  if (chk) {
    chk.value = chkDraft;
    if (focused === 'chk-input') { chk.focus(); chk.setSelectionRange(chk.value.length, chk.value.length); }
  }
  if (page === 'logs') { const l = $('#log'); l.scrollTop = l.scrollHeight; }
  renderSidebar();
  document.querySelectorAll('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.page === page));
}

function go(p) { page = p; closeMenu(); $('#page').scrollTop = 0; render(); }

document.addEventListener('toggle', (e) => {
  const key = e.target.dataset?.countrySection;
  if (!key || query.trim()) return;
  if (e.target.open) collapsedCountries.delete(key); else collapsedCountries.add(key);
}, true);

document.addEventListener('click', async (e) => {
  const el = e.target.closest('button, [data-srv]');
  if (!el) return;
  const d = el.dataset;

  if (d.dns) return editDns(d.dns);
  if (d.source && !refreshingSources.has(d.source)) {
    refreshingSources.add(d.source); render();
    try {
      const result = await call('refreshRuleSource', d.source);
      if (result.ok) toast(t('sources.done', { n: result.updated }), 'ok');
      else if (result.failed?.length) toast(t('sources.failed', { names: result.failed.join(', ') }), 'err');
    } finally { refreshingSources.delete(d.source); render(); }
    return;
  }
  if (d.countryFilter) { countryFilter = d.countryFilter; render(); return; }

  if (d.win) return call(d.win);
  if (d.page) return go(d.page);
  if (d.go) return go(d.go);
  if (el.id === 'power') return toggle();
  if (el.id === 'home-add' || el.id === 'add') return addMenu(el);
  if (el.id === 'clear-configs') return clearConfigurationsDialog();
  if (d.act === 'clipboard') return reportImport(await call('importClipboard'));
  if (d.act === 'paste') return pasteLinkDialog();
  if (d.act === 'file') return reportImport(await call('importFile'));
  if (d.act === 'qr') return scanScreen();
  if (d.act === 'sub') return addSubscriptionDialog();
  if (d.mode) {
    const r = await call('setSettings', { mode: d.mode });
    if (r && r.needAdmin) needAdminFlow();
    return;
  }
  if (d.preset) return call('setRouting', { preset: d.preset });
  if (el.id === 'chk-all') { el.disabled = true; return call('runChecks'); }
  if (d.chkrun) return call('runChecks', [d.chkrun]);
  if (d.chkdel) { delete CHECKS[d.chkdel]; return call('removeCheck', d.chkdel); }
  if (d.pick) return openPicker(d.pick);
  if (d.unpick) {
    const sets = { proxy: [], direct: [], ...(S.routing.sets || {}) };
    sets[d.unpick] = (sets[d.unpick] || []).filter((n) => n !== d.name);
    return call('setRouting', { sets });
  }
  if (el.id === 'delay') {
    el.disabled = true; el.innerHTML = `${ICON.bolt}${t('home.checking')}`;
    const r = await call('realDelay');
    if (r.ok) toast(`${t('home.delayOk', { ms: r.delay })}${r.current ? ` (${r.current})` : ''}`, 'ok');
    else toast(r.error ? tm(r.error) : t('home.delayFail'), 'err');
    return render();
  }
  if (el.id === 'measure-speed' && !measuringSpeed) {
    measuringSpeed = true; render();
    try {
      const r = await call('measureSpeed');
      if (r.ok) toast(t('home.speedResult', { speed: r.mbps.toLocaleString(S.lang, { maximumFractionDigits: 2 }) }), 'ok');
      else if (!r.canceled) toast(tm(r.error), 'err');
    } finally { measuringSpeed = false; render(); }
    return;
  }
  if (d.srvmenu) { e.stopPropagation(); return serverMenu(el, S.servers.find((x) => x.id === d.srvmenu)); }
  if (d.srv) {
    const srv = S.servers.find((x) => x.id === d.srv);
    if (!srv || srv.unsupported) return;
    return call('select', { kind: 'server', id: srv.id });
  }
  if (d.auto) return call('select', { kind: 'auto', group: d.auto });
  if (d.ping) return pingGroup(d.ping);
  if (d.subupd) {
    el.disabled = true;
    const r = await call('updateSubscription', d.subupd);
    toast(r.ok ? t('sub.updated', { n: r.count }) : tm(r.error), r.ok ? 'ok' : 'err');
    return;
  }
  if (d.submenu) return groupMenu(el, d.submenu);
  if (el.id === 'upd-all') {
    el.disabled = true;
    const r = await call('updateAllSubscriptions');
    toast(r.ok ? t('sub.allUpdated') : t('sub.someFailed'), r.ok ? 'ok' : 'err');
    return;
  }
  if (el.id === 'open-data') return call('openDataDir');
  if (el.id === 'clear-log') { await call('clearLogs'); LOGS = []; return render(); }
  if (el.id === 'copy-log') { navigator.clipboard.writeText(LOGS.map((x) => x.line).join('\n')); toast(t('logs.copied'), 'ok'); }
});

document.addEventListener('input', (e) => {
  if (e.target.id === 'search') { query = e.target.value; render(); }
  if (e.target.id === 'chk-input') chkDraft = e.target.value;
});

document.addEventListener('submit', async (e) => {
  if (e.target.id !== 'chk-form') return;
  e.preventDefault();
  const value = chkDraft.trim();
  if (!value) return;
  const r = await call('addCheck', value);
  if (r.ok) {
    chkDraft = '';
    const input = $('#chk-input');
    if (input) input.value = '';
  } else {
    toast(tm(r.error), 'err');
  }
});

document.addEventListener('change', async (e) => {
  const el = e.target;
  if (el.dataset.set) {
    const key = el.dataset.set;
    let val = el.type === 'checkbox' ? el.checked : el.value;
    if (key === 'subUpdateHours') val = Number(val);
    if (key === 'mixedPort') {
      val = Number(val);
      if (!(val >= 1024 && val <= 65535)) { toast(t('settings.portBad'), 'err'); return render(); }
    }
    const r = await call('setSettings', { [key]: val });
    if (r && r.needAdmin) needAdminFlow();
    else if (r && r.error) toast(tm(r.error), 'err');
  }
  if (el.dataset.routebool) call('setRouting', { [el.dataset.routebool]: el.checked });
  if (el.dataset.route) {
    await call('setRouting', { [el.dataset.route]: el.value });
    toast(t('routing.saved'), 'ok');
  }
});

// Paste anywhere (outside inputs) imports links directly.
document.addEventListener('paste', (e) => {
  if (/INPUT|TEXTAREA/.test(document.activeElement.tagName)) return;
  const text = e.clipboardData.getData('text');
  if (text && (/(?:vpn|vless):\/\//i.test(text) || /^\[Interface\]/i.test(text.trim()) || /^https?:\/\/\S+$/i.test(text.trim()))) {
    vpn.importText(text).then(reportImport);
  }
});

// ------------------------------------------------------------ live updates
vpn.on('state', (s) => {
  S = s;
  // Do not wipe text the user is typing on the routing page.
  if (page === 'routing' && document.activeElement && document.activeElement.dataset.route !== undefined) return;
  render();
});
vpn.on('status', (st) => {
  const prev = ST.phase;
  ST = st;
  if (st.phase === 'error' && prev !== 'error' && page !== 'home') toast(tm(st.error), 'err');
  if (page === 'home') render(); else renderSidebar();
});
vpn.on('traffic', (tr) => {
  TR = tr;
  if (page === 'home') {
    const set = (id, v) => { const el = document.getElementById(id); if (el) el.textContent = v; };
    set('sp-down', fmtSpeed(tr.down)); set('sp-up', fmtSpeed(tr.up));
    set('tt-down', fmtBytes(tr.totalDown)); set('tt-up', fmtBytes(tr.totalUp));
  }
  renderSidebar();
});
vpn.on('log', (entry) => {
  LOGS.push(entry);
  if (LOGS.length > 1000) LOGS.splice(0, LOGS.length - 1000);
  if (page === 'logs') {
    const l = $('#log');
    if (!l) return;
    const atBottom = l.scrollHeight - l.scrollTop - l.clientHeight < 40;
    if (LOGS.length === 1) l.innerHTML = '';
    l.insertAdjacentHTML('beforeend', logLine(entry));
    if (atBottom) l.scrollTop = l.scrollHeight;
  }
});
vpn.on('check', ({ id, result }) => {
  CHECKS[id] = result;
  if (page !== 'home') return;
  const row = document.querySelector(`[data-chkrow="${id}"]`);
  if (!row) return;
  const dot = result.state === 'checking' ? 'checking' : result.state === 'ok' ? 'good' : result.state === 'warn' ? 'mid' : 'bad';
  row.querySelector('.chk-dot').className = `chk-dot ${dot}`;
  row.querySelector('.chk-status').innerHTML = checkStatusHtml(result);
  const all = $('#chk-all');
  if (all) all.disabled = (S.checks || []).some((c) => CHECKS[c.id] && CHECKS[c.id].state === 'checking');
});

vpn.on('ping', ({ id, ping, pingKind }) => {
  pinging.delete(id);
  const srv = S && S.servers.find((x) => x.id === id);
  if (srv) Object.assign(srv, { ping, pingKind });
  const el = document.querySelector(`[data-pingval="${id}"]`);
  if (el && srv) { el.textContent = pingText(srv); el.className = `ping ${pingClass(ping)}`; }
});

setInterval(() => {
  if (ST.phase === 'on' && page === 'home') {
    const el = $('#state-sub');
    if (el) el.textContent = fmtDur(Date.now() - ST.since);
  }
}, 1000);

vpn.getState().then((r) => {
  S = r.state; ST = r.status; TR = r.traffic; LOGS = r.logs; CHECKS = r.checks || {};
  render();
});
