// Fake `window.vpn` for previewing the UI in a normal browser (dev only).
(function () {
  const params = new URLSearchParams(location.search);
  const servers = [
    ['🇳🇱 Амстердам', 'nl1.example.net', 'reality', 'tcp', 'xtls-rprx-vision', 48, 'sub-1'],
    ['🇩🇪 Франкфурт', 'de1.example.net', 'reality', 'tcp', 'xtls-rprx-vision', 61, 'sub-1'],
    ['🇫🇮 Хельсинки', 'fi1.example.net', 'tls', 'ws', '', 212, 'sub-1'],
    ['🇺🇸 Нью-Йорк', 'us1.example.net', 'tls', 'grpc', '', 486, 'sub-1'],
    ['🇯🇵 Токио', 'jp1.example.net', 'tls', 'xhttp', '', undefined, 'sub-1'],
    ['Домашний сервер', '203.0.113.7', 'reality', 'tcp', 'xtls-rprx-vision', -1, 'manual'],
  ].map(([name, host, security, type, flow, ping, group], i) => ({
    id: 's' + i, name, host, port: 443, security, type, flow, ping, group,
    unsupported: type === 'xhttp' ? 'Транспорт «xhttp» не поддерживается ядром sing-box' : undefined,
  }));
  servers.forEach((server, i) => { server.country = ['NL', 'DE', 'FI', 'US', 'JP', 'ZZ'][i]; server.protocol = 'vless'; });
  servers.push({ ...servers[1], id: 's6', name: 'proxy-paid-2', host: 'de2.example.net', ping: 42 });
  const state = {
    ruleSources: ['geoip', 'geosite', 'acl'].map(kind => {
      const folder = kind === 'acl' ? 'ACL4SSR' : 'geo/' + kind;
      const directory = 'https://raw.githubusercontent.com/KaringX/karing-ruleset/sing/' + folder + '/';
      const names = kind === 'geoip' ? ['ru'] : kind === 'geosite' ? ['category-ru', 'yandex'] : [];
      return { kind, directory, files: names.map(n => ({ name: kind + '-' + n, url: directory + n + '.srs', updatedAt: Date.now() - 3600000 })) };
    }),
    servers,
    subscriptions: [{ id: 'sub-1', name: 'Мой провайдер', url: 'https://example.net/sub', updatedAt: Date.now() - 2 * 3600e3,
      usage: { upload: 3e9, download: 41e9, total: 100e9, expire: Date.now() / 1000 + 20 * 86400 } }],
    selected: params.has('auto') ? { kind: 'auto', group: 'sub-1' } : { kind: 'server', id: 's0' },
    settings: { mode: 'proxy', mixedPort: 2080, dnsRemote: { type: 'https', url: 'https://cloudflare-dns.com/dns-query', ip: '1.1.1.1' },
      dnsLocal: { type: 'system' }, ipv6: false, tunStack: 'mixed', logLevel: 'warn', autoConnect: true, launchAtLogin: false, closeToTray: true, subUpdateHours: 12 },
    routing: { preset: params.get('preset') || 'global', ruDirect: true, proxyProcesses: 'telegram.exe', sets: { proxy: ['geosite-youtube', 'geosite-openai'], direct: ['geosite-yandex'] }, blockAds: true, directDomains: 'sberbank.ru\n192.168.0.0/16', proxyDomains: 'youtube.com', directProcesses: 'steam.exe' },
    isAdmin: false, version: '0.1.0', coreVersion: '1.14.4', xrayVersion: '26.11.9', lang: params.get('lang') || 'ru',
    checks: [
      { id: 'c1', url: 'https://www.youtube.com/' }, { id: 'c2', url: 'https://telegram.org/' },
      { id: 'c3', url: 'https://chatgpt.com/' }, { id: 'c4', url: 'https://www.instagram.com/' },
    ],
  };
  const checkResults = {
    c1: { state: 'ok', code: 200, ms: 182, via: 'vpn' }, c2: { state: 'ok', code: 301, ms: 240, via: 'vpn' },
    c3: { state: 'warn', code: 403, ms: 391, via: 'vpn' }, c4: { state: 'fail', error: 'reset', via: 'vpn' },
  };
  let status = { phase: params.get('phase') || 'on', since: Date.now() - 754e3, error: 'Ядро остановилось: connection refused', warnings: [] };
  status.activeServers = [servers[0]];
  const listeners = {};
  const emit = (c, d) => (listeners[c] || []).forEach((f) => f(d));
  const ok = () => Promise.resolve({ ok: true });
  window.vpn = new Proxy({
    on: (c, f) => (listeners[c] = listeners[c] || []).push(f),
    getState: () => Promise.resolve({ state, status, traffic: { up: 48200, down: 2310000, totalUp: 31e6, totalDown: 812e6 },
      logs: [{ line: '+0300 2026-11-08 12:00:01 INFO sing-box started (0.31s)' }, { line: '+0300 2026-11-08 12:00:09 WARN dns: exchange failed' }], checks: checkResults }),
    addCheck: (url) => { const id = 'c' + Date.now(); state.checks.push({ id, url: url.includes('://') ? url : `https://${url}/` }); emit('state', state); emit('check', { id, result: { state: 'ok', code: 200, ms: 120, via: 'vpn' } }); return ok(); },
    measureSpeed: async () => ({ ok: true, mbps: 42.8 }),
    refreshRuleSource: async kind => {
      const source = state.ruleSources.find(s => s.kind === kind);
      source.files.forEach(f => { f.updatedAt = Date.now(); });
      emit('state', state);
      return { ok: true, updated: source.files.length };
    },
    setServerNote: (id, text) => { const srv = state.servers.find(s => s.id === id); if (srv) srv.note = text.trim(); emit('state', state); return ok(); },
    removeCheck: (id) => { state.checks = state.checks.filter((c) => c.id !== id); emit('state', state); return ok(); },
    runChecks: (ids) => {
      const list = state.checks.filter((c) => !ids || ids.includes(c.id));
      list.forEach((c) => emit('check', { id: c.id, result: { state: 'checking' } }));
      setTimeout(() => list.forEach((c) => emit('check', { id: c.id, result: checkResults[c.id] || { state: 'ok', code: 200, ms: 150, via: 'vpn' } })), 800);
      return ok();
    },
    ruleCatalog: () => Promise.resolve({ ok: true, names: ['geosite-youtube', 'geosite-youtube@ads', 'geosite-telegram', 'geoip-telegram', 'acl-Telegram', 'geosite-discord', 'acl-Discord', 'geosite-openai', 'geoip-openai', 'geosite-google', 'geoip-google', 'geosite-blocked@ru', 'geoip-blocked@ru', 'geosite-category-ru', 'geoip-ru', 'geosite-yandex'] }),
    toggle: () => { status = { ...status, phase: status.phase === 'on' ? 'off' : 'on', since: Date.now() }; emit('status', status); return ok(); },
    select: (sel) => { state.selected = sel; emit('state', state); return ok(); },
    clearConfigurations: () => { state.servers = []; state.subscriptions = []; state.selected = null; status = { ...status, phase: 'off', activeServers: [] }; emit('state', state); emit('status', status); return ok(); },
    setSettings: (p) => { Object.assign(state.settings, p); if (p.language) state.lang = p.language === 'auto' ? 'ru' : p.language; emit('state', state); return ok(); },
    setRouting: (p) => { Object.assign(state.routing, p); emit('state', state); return ok(); },
  }, { get: (t, k) => t[k] || ok });
})();
