'use strict';
const { t } = require('./lang');
// Rule-set downloads, subscription fetching and TCP latency checks.

const fs = require('fs');
const path = require('path');
const net = require('net');
const { ruleSetUrl, isRuleSetName } = require('./config');
const { extractLinks, decodeSubscription, parseVless } = require('./vless');

const RULESET_MAX_AGE = 7 * 24 * 3600 * 1000;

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
async function ensureRuleSets(names, dir) {
  fs.mkdirSync(dir, { recursive: true });
  const paths = {};
  const missing = [];
  names = names.filter(isRuleSetName);
  await Promise.all(names.map(async (name) => {
    const file = path.join(dir, `${name}.srs`);
    let fresh = false;
    try { fresh = Date.now() - fs.statSync(file).mtimeMs < RULESET_MAX_AGE; } catch { /* none */ }
    if (!fresh) {
      try {
        const res = await fetchWithTimeout(ruleSetUrl(name), {}, 30000);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const buf = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(`${file}.tmp`, buf);
        fs.renameSync(`${file}.tmp`, file);
      } catch { /* fall back to cache */ }
    }
    if (fs.existsSync(file)) paths[name] = file; else missing.push(name);
  }));
  return { paths, missing };
}

const CATALOG_MAX_AGE = 24 * 3600 * 1000;

/**
 * List of every available rule set (geosite-* and geoip-*), cached for a day.
 * Returns { names, updatedAt, stale } — stale when the refresh failed and the cache is used.
 */
async function fetchRuleCatalog(dir) {
  const file = path.join(dir, 'catalog.json');
  let cached = null;
  try { cached = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { /* none */ }
  if (cached && Date.now() - cached.updatedAt < CATALOG_MAX_AGE) return { ...cached, stale: false };
  try {
    const names = [];
    for (const repo of ['SagerNet/sing-geosite', 'SagerNet/sing-geoip']) {
      const res = await fetchWithTimeout(`https://api.github.com/repos/${repo}/git/trees/rule-set`,
        { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'LumenVPN' } }, 30000);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      for (const item of data.tree || []) {
        const name = String(item.path || '').replace(/.srs$/, '');
        if (item.path.endsWith('.srs') && isRuleSetName(name)) names.push(name);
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

/** Download a subscription and return { servers, title }. */
async function fetchSubscription(url) {
  const res = await fetchWithTimeout(url, { headers: { 'User-Agent': 'v2rayN/7.0 LumenVPN' } });
  if (!res.ok) throw new Error(t('err.subHttp', { code: res.status }));
  const body = await res.text();
  const text = decodeSubscription(body);
  const servers = [];
  for (const link of extractLinks(text)) {
    const r = parseVless(link);
    if (r.ok) servers.push(r.server);
  }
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

module.exports = { fetchRuleCatalog, ensureRuleSets, fetchSubscription, tcpPing, pool, fetchWithTimeout, setFetch };
