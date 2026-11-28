'use strict';
const { t } = require('./lang');
// Rule-set downloads, subscription fetching and TCP latency checks.

const fs = require('fs');
const path = require('path');
const net = require('net');
const { ruleSetUrl, ruleSetDirectory, isRuleSetName } = require('./config');
const { parseSubscription } = require('./subscription');

const RULESET_MAX_AGE = 7 * 24 * 3600 * 1000;
const ruleDownloads = new Map();

function ruleSources(names, dir) {
  return ['geoip', 'geosite', 'acl'].map(kind => {
    const files = names.filter(n => isRuleSetName(n) && n.startsWith(kind + '-')).map(name => {
      let updatedAt = 0;
      try { updatedAt = fs.statSync(path.join(dir, name + '.srs')).mtimeMs; } catch { /* not available locally */ }
      return { name, url: ruleSetUrl(name), updatedAt };
    });
    return { kind, directory: ruleSetDirectory(kind), files };
  });
}

function downloadRule(name, file) {
  if (ruleDownloads.has(file)) return ruleDownloads.get(file);
  const task = (async () => {
    const res = await fetchImpl(ruleSetUrl(name), { signal: AbortSignal.timeout(30000), cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length <= 4 || buf.toString('ascii', 0, 3) !== 'SRS') throw new Error('Invalid SRS file');
    const temp = file + '.tmp';
    try {
      fs.writeFileSync(temp, buf);
      fs.renameSync(temp, file);
    } finally { fs.rmSync(temp, { force: true }); }
  })().finally(() => ruleDownloads.delete(file));
  ruleDownloads.set(file, task);
  return task;
}

// In the app this is Electron's net.fetch, which follows the system proxy, so
// downloads go through the VPN once it is connected.
let fetchImpl = (...a) => fetch(...a);
function setFetch(fn) { fetchImpl = fn; }

async function fetchWithTimeout(url, opts = {}, ms = 20000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    return await fetchImpl(url, { ...opts, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Make sure the given rule-set files exist locally. Uses a cached copy when the
 * download fails. Returns { paths: {name: file}, missing: [name] }.
 */
async function ensureRuleSets(names, dir, force = false) {
  fs.mkdirSync(dir, { recursive: true });
  const paths = {};
  const missing = [];
  const failed = [];
  await pool([...new Set(names.filter(isRuleSetName))], 6, async (name) => {
    const file = path.join(dir, `${name}.srs`);
    let fresh = false;
    try { fresh = Date.now() - fs.statSync(file).mtimeMs < RULESET_MAX_AGE; } catch { /* none */ }
    if (force || !fresh) {
      try { await downloadRule(name, file); }
      catch { failed.push(name); }
    }
    if (fs.existsSync(file)) paths[name] = file; else missing.push(name);
  });
  return { paths, missing, failed };
}

const CATALOG_MAX_AGE = 24 * 3600 * 1000;

// Folders of KaringX/karing-ruleset (branch `sing`) → name prefix.
const CATALOG_DIRS = [['geo/geosite/', 'geosite'], ['geo/geoip/', 'geoip'], ['ACL4SSR/', 'acl']];

/**
 * List of every available rule set (geosite-*, geoip-*, acl-*), cached for a day.
 * Returns { names, updatedAt, stale } — stale when the refresh failed and the cache is used.
 */
async function fetchRuleCatalog(dir) {
  const file = path.join(dir, 'catalog.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ }
  if (cached && Date.now() - cached.updatedAt < CATALOG_MAX_AGE) return { ...cached, stale: false };
  try {
    const res = await fetchWithTimeout('https://api.github.com/repos/KaringX/karing-ruleset/git/trees/sing?recursive=1',
      { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'KarlikClient' } }, 30000);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const names = [];
    for (const item of data.tree || []) {
      const p = String(item.path || '');
      if (item.type !== 'blob' || !p.endsWith('.srs')) continue;
      for (const [folder, prefix] of CATALOG_DIRS) {
        const rest = p.slice(folder.length, -4);
        if (p.startsWith(folder) && !rest.includes('/')) {
          const name = `${prefix}-${rest}`;
          if (isRuleSetName(name)) names.push(name);
        }
      }
    }
    if (!names.length) throw new Error('empty catalog');
    const out = { names: names.sort(), updatedAt: Date.now() };
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, JSON.stringify(out));
    return { ...out, stale: false };
  } catch (e) {
    if (cached) return { ...cached, stale: true };
    throw e;
  }
}

/** Turn user input like "example.com" into a full URL, or null if it is not a site address. */
function normalizeCheckUrl(raw) {
  let u = String(raw || '').trim();
  if (!u) return null;
  if (!/^https?:\/\//i.test(u)) u = `https://${u}`;
  try {
    const url = new URL(u);
    if (!url.hostname.includes('.') && url.hostname !== 'localhost') return null;
    return url.toString();
  } catch { return null; }
}

/** Map a Chromium network error (net.fetch) to a short reason code for the UI. */
function checkErrorCode(e) {
  const m = /net::(ERR_[A-Z_]+)/.exec(String(e && e.message));
  const code = m ? m[1] : (e && e.name === 'AbortError' ? 'TIMEOUT' : '');
  if (['TIMEOUT', 'ERR_TIMED_OUT', 'ERR_CONNECTION_TIMED_OUT'].includes(code)) return 'timeout';
  if (['ERR_NAME_NOT_RESOLVED', 'ERR_NAME_RESOLUTION_FAILED'].includes(code)) return 'dns';
  if (['ERR_CONNECTION_RESET', 'ERR_CONNECTION_CLOSED', 'ERR_EMPTY_RESPONSE', 'ERR_CONNECTION_ABORTED'].includes(code)) return 'reset';
  if (code === 'ERR_CONNECTION_REFUSED') return 'refused';
  if (/CERT|SSL/.test(code)) return 'tls';
  if (/PROXY|TUNNEL/.test(code)) return 'proxy';
  if (['ERR_INTERNET_DISCONNECTED', 'ERR_ADDRESS_UNREACHABLE', 'ERR_NETWORK_CHANGED'].includes(code)) return 'offline';
  return code || 'other';
}

/** Download a subscription and return { servers, title }. */
async function fetchSubscription(url) {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'v2rayN/7.0 KarlikClient' } });
  if (!res.ok) throw new Error(t('err.subHttp', { code: res.status }));
  const body = await res.text();
  const { servers, errors } = parseSubscription(body);
  if (!servers.length && errors.includes('err.subJson')) throw new Error(t('err.subJson'));
  let title = '';
  const h = res.headers.get('profile-title');
  if (h) {
    title = h.startsWith('base64:') ? Buffer.from(h.slice(7), 'base64').toString('utf8') : h;
  }
  let usage = null;
  const ui = res.headers.get('subscription-userinfo');
  if (ui) {
    usage = {};
    for (const part of ui.split(';')) {
      const [k, v] = part.split('=').map((x) => x && x.trim());
      if (k && v) usage[k] = Number(v);
    }
  }
  return { servers, title, usage };
}

/** TCP connect time in ms, or -1 on failure. */
function tcpPing(host, port, timeout = 3000) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const sock = net.connect({ host, port, timeout });
    const done = (v) => { sock.destroy(); resolve(v); };
    sock.once('connect', () => done(Number((process.hrtime.bigint() - start) / 1000000n)));
    sock.once('timeout', () => done(-1));
    sock.once('error', () => done(-1));
  });
}

/** Run fn over items with a concurrency limit. */
async function pool(items, limit, fn) {
  let i = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (i < items.length) {
      const idx = i++;
      await fn(items[idx], idx);
    }
  });
  await Promise.all(workers);
}

module.exports = { normalizeCheckUrl, checkErrorCode, fetchRuleCatalog, ruleSources, ensureRuleSets, fetchSubscription, tcpPing, pool, fetchWithTimeout, setFetch };
