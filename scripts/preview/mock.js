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
  const state = {
    servers,
    subscriptions: [{ id: 'sub-1', name: 'Мой провайдер', url: 'https://example.net/sub', updatedAt: Date.now() - 2 * 3600e3,
      usage: { upload: 3e9, download: 41e9, total: 100e9, expire: Date.now() / 1000 + 20 * 86400 } }],
    selected: { kind: 'server', id: 's0' },
    settings: { mode: 'proxy', mixedPort: 2080, dnsServer: '1.1.1.1', ipv6: false, tunStack: 'mixed', logLevel: 'warn', autoConnect: true, launchAtLogin: false, closeToTray: true, subUpdateHours: 12 },
    routing: { preset: params.get('preset') || 'global', ruDirect: true, proxyProcesses: 'telegram.exe', sets: { proxy: ['geosite-youtube', 'geosite-openai'], direct: [], block: ['geosite-youtube@ads'] }, blockAds: true, directDomains: 'sberbank.ru\n192.168.0.0/16', proxyDomains: 'youtube.com', blockDomains: '', directProcesses: 'steam.exe' },
    isAdmin: false, version: '0.1.0', coreVersion: '1.14.4', lang: params.get('lang') || 'ru',
  };
  let status = { phase: params.get('phase') || 'on', since: Date.now() - 754e3, error: 'Ядро остановилось: connection refused', warnings: [] };
  const listeners = {};
  const emit = (c, d) => (listeners[c] || []).forEach((f) => f(d));
  const ok = () => Promise.resolve({ ok: true });
  window.vpn = new Proxy({
    on: (c, f) => (listeners[c] = listeners[c] || []).push(f),
    getState: () => Promise.resolve({ state, status, traffic: { up: 48200, down: 2310000, totalUp: 31e6, totalDown: 812e6 },
      logs: [{ line: '+0300 2026-11-08 12:00:01 INFO sing-box started (0.31s)' }, { line: '+0300 2026-11-08 12:00:09 WARN dns: exchange failed' }] }),
    ruleCatalog: () => Promise.resolve({ ok: true, names: ['geosite-youtube', 'geosite-youtube@ads', 'geosite-youtube@cn', 'geosite-youtubemusic', 'geosite-telegram', 'geosite-openai', 'geosite-google', 'geosite-instagram', 'geosite-discord', 'geosite-netflix', 'geosite-category-ads-all', 'geosite-category-ru', 'geoip-ru', 'geoip-us', 'geoip-nl', 'geoip-de'] }),
    toggle: () => { status = { ...status, phase: status.phase === 'on' ? 'off' : 'on', since: Date.now() }; emit('status', status); return ok(); },
    select: (sel) => { state.selected = sel; emit('state', state); return ok(); },
    setSettings: (p) => { Object.assign(state.settings, p); if (p.language) state.lang = p.language === 'auto' ? 'ru' : p.language; emit('state', state); return ok(); },
    setRouting: (p) => { Object.assign(state.routing, p); emit('state', state); return ok(); },
  }, { get: (t, k) => t[k] || ok });
})();
