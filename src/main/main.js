'use strict';

const {
  app, BrowserWindow, Tray, Menu, ipcMain, clipboard, dialog, nativeImage,
  desktopCapturer, screen, net: electronNet, shell, session,
} = require('electron');
const path = require('path');
const net = require('net');
const fs = require('fs');
const jsQR = require('jsqr');

const { Store } = require('./store');
const { normalizeDns } = require('./dns-settings');
const { Core } = require('./core');
const { XrayCore } = require('./xray-core');
const { AwgCore } = require('./awg-core');
const { selectedServers } = require('./xray-config');
const { resolveActiveServers } = require('./active-server');
const { annotateCountries } = require('./server-metadata');
const { buildConfig, neededRuleSets } = require('./config');
const { parseSubscription } = require('./subscription');
const netUtils = require('./net-utils');
const { icmpPing, downloadSpeed } = require('./measurements');
const system = require('./system');
const lang = require('./lang');
const { t } = lang;

if (!app.requestSingleInstanceLock()) {
  app.quit();
  process.exit(0);
}

const ROOT = app.getAppPath();
const ASSETS = path.join(ROOT, 'assets');
const DATA = app.getPath('userData');
const RULE_DIR = path.join(DATA, 'rule-sets');
const CORE_BIN = app.isPackaged
  ? path.join(process.resourcesPath, 'core', 'sing-box.exe')
  : path.join(ROOT, 'core', 'sing-box.exe');
const XRAY_BIN = path.join(path.dirname(CORE_BIN), 'xray.exe');

const store = new Store(DATA);
const awgCore = new AwgCore(path.join(path.dirname(CORE_BIN), 'awg-wireproxy.exe'), path.join(DATA, 'core', 'awg'));
const core = new Core({ binary: CORE_BIN, workDir: path.join(DATA, 'core') });
const xrayCore = new XrayCore({ binary: XRAY_BIN, workDir: path.join(DATA, 'core', 'xray') });

let win = null;
let tray = null;
let quitting = false;
let admin = false;
let status = { phase: 'off', error: '', since: 0, mode: 'proxy', serverName: '', warnings: [] };
let traffic = { up: 0, down: 0, totalUp: 0, totalDown: 0 };
let connectionTask = null;
let clearingConfigurations = false;
let connectionGeneration = 0;
let activeMembers = [];
let speedPort = 0;
let speedTest = null;
let activeAutomatic = false;
let activeTimer = null;
let activePoll = false;

// ---------------------------------------------------------------- helpers

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function publicState() {
  const s = store.get();
  return {
    servers: s.servers.map(({ link, uuid, xray, ...rest }) => rest),
    subscriptions: s.subscriptions,
    selected: s.selected,
    settings: s.settings,
    routing: s.routing,
    ruleSources: netUtils.ruleSources(neededRuleSets(s.routing), RULE_DIR),
    checks: s.checks,
    isAdmin: admin,
    version: app.getVersion(),
    coreVersion,
    xrayVersion,
    lang: lang.lang,
  };
}

let coreVersion = '';
let xrayVersion = '';
function readCoreVersion(binary = CORE_BIN, pattern = /sing-box version (\S+)/) {
  return new Promise((resolve) => {
    require('child_process').execFile(binary, ['version'], { windowsHide: true, timeout: 5000 }, (err, stdout) => {
      const m = pattern.exec(stdout || '');
      resolve(err || !m ? '' : m[1]);
    });
  });
}

function pushState() { send('state', publicState()); }

function setStatus(patch) {
  if (patch.phase && patch.phase !== 'on') patch.activeServers = [];
  status = { ...status, ...patch };
  send('status', status);
  updateTray();
}

async function refreshActiveServer() {
  if (status.phase !== 'on' || activePoll) return;
  activePoll = true;
  const generation = connectionGeneration;
  try {
    const activeServers = await resolveActiveServers({ members: activeMembers, automatic: activeAutomatic,
      core, xrayCore, catalog: store.get().servers });
    if (status.phase === 'on' && generation === connectionGeneration && JSON.stringify(status.activeServers) !== JSON.stringify(activeServers)) setStatus({ activeServers });
  } catch {
    if (status.phase === 'on' && generation === connectionGeneration) setStatus({ activeServers: [] });
  } finally { activePoll = false; }
}

function selectionName() {
  const s = store.get();
  const sel = s.selected;
  if (!sel) return '';
  if (sel.kind === 'auto') {
    if (sel.group === 'all') return t('home.autoAll');
    const sub = s.subscriptions.find((x) => x.id === sel.group);
    return t('home.autoGroup', { name: sub ? sub.name : t('servers.manual') });
  }
  const srv = s.servers.find((x) => x.id === sel.id);
  return srv ? srv.name : '';
}

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

function addServers(list, group) {
  const s = store.get();
  const existing = new Set(s.servers.map((x) => x.identity || x.link));
  let added = 0;
  for (const srv of list) {
    const key = srv.identity || srv.link;
    if (existing.has(key)) continue;
    s.servers.push({ ...srv, group });
    existing.add(key);
    added++;
  }
  if (!s.selected && s.servers.some((x) => !x.unsupported)) {
    s.selected = { kind: 'server', id: s.servers.find((x) => !x.unsupported).id };
  }
  store.save();
  annotateCountries(s.servers);
  pushState();
  return added;
}

function importText(text) {
  const { servers, found, errors } = parseSubscription(text);
  // A single http(s) URL is most likely a subscription.
  const trimmed = String(text || '').trim();
  if (!found && /^https?:\/\/\S+$/i.test(trimmed)) {
    return { subscriptionUrl: trimmed };
  }
  const added = addServers(servers, 'manual');
  return { added, found, errors };
}

function decodeQr(image) {
  const { width, height } = image.getSize();
  if (!width || !height) return null;
  const bgra = image.toBitmap();
  const rgba = new Uint8ClampedArray(bgra.length);
  for (let i = 0; i < bgra.length; i += 4) {
    rgba[i] = bgra[i + 2]; rgba[i + 1] = bgra[i + 1]; rgba[i + 2] = bgra[i]; rgba[i + 3] = 255;
  }
  const res = jsQR(rgba, width, height, { inversionAttempts: 'attemptBoth' });
  return res ? res.data : null;
}

// ---------------------------------------------------------------- connect

function connect() {
  if (connectionTask || clearingConfigurations) return Promise.resolve({ ok: false });
  const generation = ++connectionGeneration;
  connectionTask = startConnection(generation).finally(() => { connectionTask = null; });
  return connectionTask;
}

async function startConnection(generation) {
  const checkCanceled = () => { if (generation !== connectionGeneration) throw new Error('connectionCanceled'); };
  const s = store.get();
  if (s.settings.mode === 'tun' && !admin) return { ok: false, needAdmin: true };
  if (!fs.existsSync(CORE_BIN)) {
    setStatus({ phase: 'error', error: t('err.noCore', { path: CORE_BIN }) });
    return { ok: false };
  }
  setStatus({ phase: 'connecting', error: '', warnings: [], mode: s.settings.mode, serverName: selectionName() });
  try {
    await stopCore();
    checkCanceled();
    const warnings = [];
    const wanted = neededRuleSets(s.routing);
    const { paths, missing } = await netUtils.ensureRuleSets(wanted, RULE_DIR);
    if (wanted.length) pushState();
    checkCanceled();
    if (missing.length) warnings.push(t('err.rulesets', { names: missing.join(', ') }));

    core.apiPort = await freePort();
    const reserved = [core.apiPort, Number(s.settings.mixedPort) || 2080];
    do { speedPort = await freePort(); } while (reserved.includes(speedPort));
    reserved.push(speedPort);
    checkCanceled();
    activeMembers = structuredClone(selectedServers(s));
    activeAutomatic = s.selected?.kind === 'auto';
    const runtimeState = { ...s, servers: activeMembers, selected: structuredClone(s.selected) };
    const xrayEndpoints = await xrayCore.start(activeMembers, {
      logLevel: s.settings.logLevel,
      excludedPorts: reserved,
    });
    checkCanceled();
    const awgEndpoints = await awgCore.start(activeMembers, freePort, reserved);
    checkCanceled();
    const config = buildConfig(runtimeState, {
      speedPort,
      awgEndpoints,
      xrayEndpoints,
      ruleSetPaths: paths,
      apiPort: core.apiPort,
      apiSecret: core.apiSecret,
      cachePath: path.join(DATA, 'core', 'cache.db'),
    });
    await core.start(config);
    checkCanceled();

    if (s.settings.mode === 'proxy') {
      await system.setSystemProxy(true, s.settings.mixedPort);
      store.update((st) => { st.proxyOwned = true; });
      checkCanceled();
    }
    traffic = { up: 0, down: 0, totalUp: 0, totalDown: 0 };
    setStatus({ phase: 'on', since: Date.now(), warnings });
    void refreshActiveServer();
    activeTimer = setInterval(refreshActiveServer, 3000);
    activeTimer.unref?.();
    return { ok: true };
  } catch (e) {
    await stopCore();
    if (generation !== connectionGeneration) return { ok: false, canceled: true };
    const msg = t(e.message); // keys like 'err.noServer' are translated, plain text passes through
    setStatus({ phase: 'error', error: msg });
    return { ok: false, error: msg };
  }
}

async function stopCore() {
  speedTest?.abort();
  speedPort = 0;
  clearInterval(activeTimer);
  activeTimer = null;
  activeMembers = [];
  if (store.get().proxyOwned) {
    try { await system.setSystemProxy(false); } catch (e) { core.log(e.message); }
    store.update((st) => { st.proxyOwned = false; });
  }
  await core.stop();
  await xrayCore.stop();
  await awgCore.stop();
}

async function disconnect() {
  connectionGeneration++;
  if (connectionTask) await connectionTask;
  await stopCore();
  setStatus({ phase: 'off', error: '', since: 0 });
  return { ok: true };
}

async function reconnectIfOn() {
  if (status.phase === 'on' || status.phase === 'error') return connect();
  return { ok: true };
}

core.on('crash', async (msg) => {
  await disconnect();
  setStatus({ phase: 'error', error: t('err.coreCrash', { e: msg }) });
});
core.on('log', (entry) => send('log', entry));
awgCore.on('crash', async () => {
  await disconnect();
  setStatus({ phase: 'error', error: t('err.awgStart') });
});
xrayCore.on('log', line => core.log(line));
xrayCore.on('selection', () => { void refreshActiveServer(); });
xrayCore.on('crash', async (msg) => {
  await disconnect();
  setStatus({ phase: 'error', error: t('err.coreCrash', { e: msg }) });
});
core.on('traffic', (t) => {
  traffic.up = t.up; traffic.down = t.down;
  traffic.totalUp += t.up; traffic.totalDown += t.down;
  send('traffic', traffic);
});

// ---------------------------------------------------------------- subscriptions

async function updateSubscription(id) {
  const s = store.get();
  const sub = s.subscriptions.find((x) => x.id === id);
  if (!sub) return { ok: false, error: t('err.subNotFound') };
  try {
    const { servers, title, usage } = await netUtils.fetchSubscription(sub.url);
    // A finished download must not resurrect a subscription removed meanwhile.
    if (!s.subscriptions.includes(sub)) return { ok: false, canceled: true };
    if (!servers.length) throw new Error(t('err.subEmpty'));
    const old = s.servers.filter((x) => x.group === id);
    const byLink = new Map(old.map((x) => [x.identity || x.link, x]));
    const fresh = servers.map((srv) => {
      const prev = byLink.get(srv.identity || srv.link);
      return { ...srv, id: prev ? prev.id : srv.id, note: prev?.note, ping: prev?.ping, pingKind: prev?.pingKind, group: id };
    });
    s.servers = s.servers.filter((x) => x.group !== id).concat(fresh);
    if (title && (!sub.name || sub.autoName)) { sub.name = title; sub.autoName = true; }
    sub.usage = usage;
    sub.updatedAt = Date.now();
    sub.error = '';
    // Keep the selection valid.
    const firstUsable = fresh.find(x => !x.unsupported);
    if (s.selected && s.selected.kind === 'server' && !s.servers.some((x) => x.id === s.selected.id)) {
      s.selected = firstUsable ? { kind: 'server', id: firstUsable.id } : null;
    }
    if (!s.selected && firstUsable) s.selected = { kind: 'server', id: firstUsable.id };
    store.save();
    pushState();
    return { ok: true, count: fresh.length };
  } catch (e) {
    if (!s.subscriptions.includes(sub)) return { ok: false, canceled: true };
    sub.error = e.name === 'AbortError' ? t('err.timeout') : e.message;
    store.save();
    pushState();
    return { ok: false, error: sub.error };
  }
}

async function autoUpdateSubs() {
  const s = store.get();
  const hours = Number(s.settings.subUpdateHours) || 0;
  if (!hours) return;
  for (const sub of s.subscriptions) {
    if (Date.now() - (sub.updatedAt || 0) > hours * 3600 * 1000) await updateSubscription(sub.id);
  }
}

// ---------------------------------------------------------------- site checks

// Results live in memory only: { [id]: { state, code, ms, error, via, at } }.
const checkResults = {};

const { normalizeCheckUrl, checkErrorCode } = netUtils;

/**
 * Checks go the same way the user's traffic does: through the local proxy when
 * connected in system-proxy mode, otherwise direct (in TUN mode "direct" is
 * captured by the tunnel and routed by the rules).
 */
async function checkerSession() {
  const ses = session.fromPartition('site-check');
  const { mode, mixedPort } = store.get().settings;
  const proxied = status.phase === 'on' && mode === 'proxy';
  await ses.setProxy(proxied ? { proxyRules: `127.0.0.1:${mixedPort}` } : { mode: 'direct' });
  await ses.closeAllConnections();
  return ses;
}

async function checkOne(item, ses) {
  const via = status.phase === 'on' ? 'vpn' : 'direct';
  checkResults[item.id] = { ...(checkResults[item.id] || {}), state: 'checking' };
  send('check', { id: item.id, result: checkResults[item.id] });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  const start = Date.now();
  let result;
  try {
    const res = await ses.fetch(item.url, { method: 'GET', redirect: 'manual', cache: 'no-store', signal: ctrl.signal });
    const ms = Date.now() - start;
    try { if (res.body) await res.body.cancel(); } catch { /* ignore */ }
    // Any HTTP answer means the site is reachable; 4xx/5xx are shown as a warning.
    result = { state: res.status >= 400 ? 'warn' : 'ok', code: res.status, ms, via };
  } catch (e) {
    result = { state: 'fail', error: checkErrorCode(e), via };
  } finally {
    clearTimeout(timer);
  }
  result.at = Date.now();
  checkResults[item.id] = result;
  send('check', { id: item.id, result });
  return result;
}

async function runChecks(ids) {
  const list = store.get().checks.filter((c) => !ids || ids.includes(c.id));
  if (!list.length) return { ok: true };
  const ses = await checkerSession();
  await netUtils.pool(list, 6, (item) => checkOne(item, ses));
  return { ok: true };
}

// ---------------------------------------------------------------- IPC

const handlers = {
  getState: () => ({ state: publicState(), status, traffic, logs: core.logs.slice(-300), checks: checkResults }),

  addCheck(raw) {
    const url = normalizeCheckUrl(raw);
    if (!url) return { ok: false, error: 'err.checkUrl' };
    const s = store.get();
    if (s.checks.some((c) => c.url === url)) return { ok: false, error: 'err.checkDup' };
    const item = { id: `chk-${Date.now().toString(36)}`, url };
    s.checks.push(item);
    store.save();
    pushState();
    runChecks([item.id]);
    return { ok: true, id: item.id };
  },

  removeCheck(id) {
    store.update((s) => { s.checks = s.checks.filter((c) => c.id !== id); });
    delete checkResults[id];
    pushState();
    return { ok: true };
  },

  runChecks: (ids) => runChecks(ids),

  connect: () => connect(),
  disconnect: () => disconnect(),
  toggle: () => (status.phase === 'on' || status.phase === 'connecting' ? disconnect() : connect()),

  importText: (text) => importText(text),
  importClipboard: () => importText(clipboard.readText()),

  async importFile() {
    const result = await dialog.showOpenDialog(win, {
      title: t('add.file'),
      filters: [{ name: t('add.fileTypes'), extensions: ['json', 'txt', 'conf'] }],
      properties: ['openFile'],
    });
    if (result.canceled || !result.filePaths[0]) return { canceled: true };
    return importText(await fs.promises.readFile(result.filePaths[0], 'utf8'));
  },

  async scanScreen() {
    const displays = screen.getAllDisplays();
    const maxW = Math.max(...displays.map((d) => d.size.width * d.scaleFactor));
    const maxH = Math.max(...displays.map((d) => d.size.height * d.scaleFactor));
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: maxW, height: maxH } });
    for (const src of sources) {
      const data = decodeQr(src.thumbnail);
      if (data) return { ok: true, ...importText(data) };
    }
    return { ok: false, error: t('err.qrScreen') };
  },

  async scanFile() {
    const r = await dialog.showOpenDialog(win, {
      title: t('qr.title'),
      filters: [{ name: t('qr.images'), extensions: ['png', 'jpg', 'jpeg', 'bmp', 'gif', 'webp'] }],
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const data = decodeQr(nativeImage.createFromPath(r.filePaths[0]));
    if (!data) return { ok: false, error: t('err.qrFile') };
    return { ok: true, ...importText(data) };
  },

  select(sel) {
    store.update((s) => { s.selected = sel; });
    pushState();
    if (status.phase === 'on' || status.phase === 'error') return connect();
    return { ok: true };
  },

  async clearConfigurations() {
    if (clearingConfigurations) return { ok: false };
    clearingConfigurations = true;
    try {
      await disconnect();
      store.update(s => {
        s.servers = [];
        s.subscriptions = [];
        s.selected = null;
      });
      store.flush();
      setStatus({ serverName: '', activeServers: [] });
      pushState();
      return { ok: true };
    } finally { clearingConfigurations = false; }
  },

  removeServer(id) {
    store.update((s) => {
      s.servers = s.servers.filter((x) => x.id !== id);
      if (s.selected && s.selected.kind === 'server' && s.selected.id === id) s.selected = null;
    });
    pushState();
    return { ok: true };
  },

  renameServer(id, name) {
    store.update((s) => { const x = s.servers.find((v) => v.id === id); if (x && name.trim()) x.name = name.trim(); });
    pushState();
    return { ok: true };
  },

  setServerNote(id, text) {
    const server = store.get().servers.find(s => s.id === id);
    if (!server || typeof text !== 'string') return { ok: false, error: 'note.saveFailed' };
    const note = text.trim();
    if (note) server.note = note;
    else delete server.note;
    store.save();
    pushState();
    return { ok: true };
  },

  copyLink(id) {
    const x = store.get().servers.find((v) => v.id === id);
    if (x) clipboard.writeText(x.link);
    return { ok: Boolean(x) };
  },

  async addSubscription(url, name) {
    url = String(url || '').trim();
    if (!/^https?:\/\//i.test(url)) return { ok: false, error: t('err.subUrl') };
    const s = store.get();
    if (s.subscriptions.some((x) => x.url === url)) return { ok: false, error: t('err.subDup') };
    const id = `sub-${Date.now().toString(36)}`;
    s.subscriptions.push({ id, url, name: (name || '').trim() || t('servers.subscription'), autoName: !(name || '').trim(), updatedAt: 0 });
    store.save();
    const r = await updateSubscription(id);
    return { ...r, id };
  },

  updateSubscription: (id) => updateSubscription(id),

  async updateAllSubscriptions() {
    const results = [];
    for (const sub of store.get().subscriptions) results.push(await updateSubscription(sub.id));
    return { ok: results.every((r) => r.ok) };
  },

  editSubscription(id, patch) {
    store.update((s) => {
      const sub = s.subscriptions.find((x) => x.id === id);
      if (!sub) return;
      if (patch.name !== undefined && patch.name.trim()) { sub.name = patch.name.trim(); sub.autoName = false; }
      if (patch.url !== undefined && /^https?:\/\//i.test(patch.url.trim())) sub.url = patch.url.trim();
    });
    pushState();
    return { ok: true };
  },

  removeSubscription(id) {
    store.update((s) => {
      s.subscriptions = s.subscriptions.filter((x) => x.id !== id);
      s.servers = s.servers.filter((x) => x.group !== id);
      const sel = s.selected;
      if (sel && ((sel.kind === 'auto' && sel.group === id) || (sel.kind === 'server' && !s.servers.some((x) => x.id === sel.id)))) {
        s.selected = null;
      }
    });
    pushState();
    return { ok: true };
  },

  async ping(group, id) {
    const list = store.get().servers.filter((x) => id ? x.id === id : group === 'all' || x.group === group);
    const hosts = new Map();
    await netUtils.pool(list, list.some(s => s.engine === 'awg') ? 4 : 16, async (srv) => {
      // QUIC-only Hysteria and balancers have no meaningful single TCP ping.
      if (srv.engine === 'awg') {
        const index = activeMembers.findIndex(s => s.id === srv.id && s.identity === srv.identity);
        if (status.phase === 'on' && index >= 0) {
          const generation = connectionGeneration;
          const ms = await core.delay(activeMembers.length > 1 ? 'srv-' + index : 'proxy');
          if (generation !== connectionGeneration) return;
          srv.ping = ms;
          srv.pingKind = 'tunnel';
        } else {
          if (!hosts.has(srv.host)) hosts.set(srv.host, icmpPing(srv.host));
          srv.ping = await hosts.get(srv.host);
          srv.pingKind = 'icmp';
        }
      } else {
        srv.ping = ['hysteria2', 'xray-group'].includes(srv.protocol) ? null
          : srv.unsupported ? -1 : await netUtils.tcpPing(srv.host, srv.port);
      }
      send('ping', { id: srv.id, ping: srv.ping, pingKind: srv.pingKind });
    });
    store.save();
    pushState();
    return { ok: true };
  },

  async measureSpeed() {
    if (status.phase !== 'on' || !speedPort) return { ok: false, error: 'err.connectFirst' };
    if (speedTest) return { ok: false, error: 'home.checking' };
    const controller = new AbortController();
    speedTest = controller;
    try {
      const mbps = await downloadSpeed(speedPort, controller.signal);
      return controller.signal.aborted ? { ok: false, canceled: true } : { ok: true, mbps };
    } catch {
      return controller.signal.aborted ? { ok: false, canceled: true } : { ok: false, error: 'err.speedFailed' };
    } finally { speedTest = null; }
  },

  async realDelay() {
    if (status.phase !== 'on') return { ok: false, error: t('err.connectFirst') };
    const ms = await core.delay('proxy');
    await refreshActiveServer();
    const current = (status.activeServers || []).map(s => s.name).join(', ');
    return { ok: ms > 0, delay: ms, current };
  },

  async setSettings(patch) {
    const before = store.get().settings;
    for (const key of ['dnsRemote', 'dnsLocal']) {
      if (!(key in patch)) continue;
      try { patch[key] = normalizeDns(patch[key], key === 'dnsLocal'); }
      catch (e) { return { ok: false, error: e.message }; }
    }
    const modeChanged = patch.mode !== undefined && patch.mode !== before.mode;
    store.update((s) => { s.settings = { ...s.settings, ...patch }; });
    if (patch.launchAtLogin !== undefined) applyLoginItem();
    if (patch.language !== undefined) {
      lang.setLang(patch.language, app.getLocale());
      setStatus({ serverName: selectionName() });
    }
    pushState();
    const coreKeys = ['mode', 'mixedPort', 'dnsRemote', 'dnsLocal', 'ipv6', 'tunStack', 'logLevel'];
    if (Object.keys(patch).some((k) => coreKeys.includes(k))) {
      if (modeChanged && patch.mode === 'tun' && !admin) {
        if (status.phase === 'on') await disconnect();
        return { ok: true, needAdmin: true };
      }
      return reconnectIfOn();
    }
    return { ok: true };
  },

  async setRouting(patch) {
    store.update((s) => { s.routing = { ...s.routing, ...patch }; });
    pushState();
    return reconnectIfOn();
  },

  async restartAsAdmin() {
    const exe = process.execPath;
    const args = app.isPackaged ? ['--connect'] : [ROOT, '--connect'];
    await stopCore();
    store.flush();
    app.releaseSingleInstanceLock();
    const ok = await system.relaunchAsAdmin(exe, args);
    if (!ok) {
      app.requestSingleInstanceLock();
      return { ok: false, error: t('err.adminCanceled') };
    }
    quitting = true;
    app.quit();
    return { ok: true };
  },

  async refreshRuleSource(kind) {
    if (!['geoip', 'geosite', 'acl'].includes(kind)) return { ok: false };
    const names = neededRuleSets(store.get().routing).filter(n => n.startsWith(kind + '-'));
    const { failed } = await netUtils.ensureRuleSets(names, RULE_DIR, true);
    pushState();
    return { ok: !failed.length, failed, updated: names.length - failed.length };
  },

  async ruleCatalog() {
    try {
      const r = await netUtils.fetchRuleCatalog(path.join(DATA, 'rule-sets'));
      return { ok: true, names: r.names, stale: r.stale };
    } catch (e) {
      return { ok: false, error: t('err.catalog', { e: e.name === 'AbortError' ? t('err.timeout') : e.message }) };
    }
  },

  clearLogs() { core.logs.length = 0; return { ok: true }; },
  openDataDir() { shell.openPath(DATA); return { ok: true }; },
  minimize() { win && win.minimize(); },
  close() { win && win.close(); },
};

for (const [name, fn] of Object.entries(handlers)) {
  ipcMain.handle(name, (_e, ...args) => fn(...args));
}

// ---------------------------------------------------------------- window & tray

function icon(name) { return nativeImage.createFromPath(path.join(ASSETS, name)); }

function createWindow(show = true) {
  win = new BrowserWindow({
    width: 1040,
    height: 700,
    minWidth: 820,
    minHeight: 560,
    show: false,
    frame: false,
    backgroundColor: '#0f1115',
    icon: icon('icon.png'),
    title: 'karlik client',
    webPreferences: {
      preload: path.join(__dirname, '..', 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (show) win.show(); });
  win.on('close', (e) => {
    if (!quitting && store.get().settings.closeToTray) {
      e.preventDefault();
      win.hide();
    }
  });
  win.on('closed', () => { win = null; });
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function showWindow() {
  if (!win) createWindow(true);
  else { if (win.isMinimized()) win.restore(); win.show(); win.focus(); }
}

function updateTray() {
  if (!tray) return;
  const on = status.phase === 'on';
  tray.setImage(icon(on ? 'tray-on.png' : 'tray-off.png'));
  tray.setToolTip(on ? `${t('tray.tipOn')}\n${status.serverName}` : t('tray.tipOff'));
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: on ? t('tray.on', { name: status.serverName }).slice(0, 60) : t('tray.off'), enabled: false },
    { type: 'separator' },
    { label: on ? t('tray.disconnect') : t('tray.connect'), click: () => (on ? disconnect() : connect().then((r) => { if (r.needAdmin) showWindow(); })) },
    { label: t('tray.open'), click: showWindow },
    { type: 'separator' },
    { label: t('tray.quit'), click: () => { quitting = true; app.quit(); } },
  ]));
}

function applyLoginItem() {
  if (!app.isPackaged) return;
  app.setLoginItemSettings({ openAtLogin: Boolean(store.get().settings.launchAtLogin), args: ['--hidden'] });
}

app.on('second-instance', showWindow);

app.on('before-quit', (e) => {
  quitting = true;
  if (connectionTask || core.running || xrayCore.running || store.get().proxyOwned) {
    e.preventDefault();
    disconnect().finally(() => { store.flush(); app.exit(0); });
  } else {
    store.flush();
  }
});

app.whenReady().then(async () => {
  app.setAppUserModelId('local.karlikclient');
  netUtils.setFetch((url, opts) => electronNet.fetch(url, opts));
  lang.setLang(store.get().settings.language, app.getLocale());
  [admin, coreVersion, xrayVersion] = await Promise.all([system.isAdmin(), readCoreVersion(), readCoreVersion(XRAY_BIN, /Xray (\S+)/)]);

  // Clean up after a crash that left the system proxy pointing at us.
  if (store.get().proxyOwned) {
    try { await system.setSystemProxy(false); } catch { /* ignore */ }
    store.update((s) => { s.proxyOwned = false; });
  }

  const hidden = process.argv.includes('--hidden');
  createWindow(!hidden);
  tray = new Tray(icon('tray-off.png'));
  tray.on('click', showWindow);
  updateTray();
  applyLoginItem();

  const s = store.get();
  if (process.argv.includes('--connect') || (s.settings.autoConnect && s.selected)) connect();

  setTimeout(autoUpdateSubs, 10000);
  setInterval(autoUpdateSubs, 30 * 60 * 1000);
});

app.on('window-all-closed', () => { /* keep running in the tray */ });
