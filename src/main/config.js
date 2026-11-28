'use strict';
// Builds a sing-box (1.12+) configuration from the app state.

const net = require('net');
const { toOutbound } = require('./vless');
const { selectedServers } = require('./xray-config');
const { SPEED_HOST } = require('./measurements');
const { dnsTransport, legacyRemote, DEFAULT_LOCAL } = require('./dns-settings');

// Rule sets come from KaringX/karing-ruleset (the lists Karing uses), branch
// `sing`: geosite-<x> (domains of a service), geoip-<x> (IP ranges of a
// country or a service, e.g. telegram), acl-<X> (ACL4SSR service lists).
// Files are downloaded by net-utils.ensureRuleSets.
const RULE_SET_NAME = /^(geosite|geoip|acl)-[a-z0-9@!._-]+$/i;
const RULE_SET_BASE = 'https://raw.githubusercontent.com/KaringX/karing-ruleset/sing/';
const RULE_SET_DIRS = { geosite: 'geo/geosite/', geoip: 'geo/geoip/', acl: 'ACL4SSR/' };

function isRuleSetName(name) {
  return typeof name === 'string' && RULE_SET_NAME.test(name) && !name.includes('..');
}

function ruleSetUrl(name) {
  if (!isRuleSetName(name)) throw new Error(`Bad rule-set name: ${name}`);
  const i = name.indexOf('-');
  const kind = name.slice(0, i).toLowerCase();
  return `${RULE_SET_BASE}${RULE_SET_DIRS[kind]}${encodeURIComponent(name.slice(i + 1))}.srs`;
}

function ruleSetDirectory(kind) {
  return RULE_SET_BASE + RULE_SET_DIRS[kind];
}

/**
 * The user's picked rule sets that apply in the current preset:
 * "everything via VPN" uses only the direct (exceptions) list,
 * "only list via VPN" uses only the proxy list.
 */
function activeSets(routing) {
  const sets = routing.sets || {};
  const pick = (k) => (Array.isArray(sets[k]) ? sets[k].filter(isRuleSetName) : []);
  const listOnly = routing.preset === 'direct';
  return { proxy: listOnly ? pick('proxy') : [], direct: listOnly ? [] : pick('direct') };
}

function neededRuleSets(routing) {
  const list = [];
  if (routing.preset !== 'direct' && routing.ruDirect) list.push('geoip-ru', 'geosite-category-ru');
  if (routing.blockAds) list.push('geosite-category-ads-all');
  const a = activeSets(routing);
  list.push(...a.proxy, ...a.direct);
  return [...new Set(list)];
}

// Local networks never go through the VPN.
const PRIVATE_V4 = ['10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16', '169.254.0.0/16', '100.64.0.0/10'];
const PRIVATE_V6 = ['fc00::/7', 'fe80::/10'];

/** Split a user list (one per line / comma) into domain and IP/CIDR entries. */
function parseList(text) {
  const domains = [];
  const cidrs = [];
  for (let raw of String(text || '').split(/[\n,;]+/)) {
    raw = raw.trim().replace(/^\*\./, '').replace(/^https?:\/\//, '').replace(/\/.*$/, (m) => (/^\/\d{1,3}$/.test(m) ? m : ''));
    if (!raw || raw.startsWith('#')) continue;
    const [ip, mask] = raw.split('/');
    if (net.isIP(ip)) {
      cidrs.push(mask ? `${ip}/${mask}` : `${ip}/${net.isIPv6(ip) ? 128 : 32}`);
    } else if (/^[\p{L}\p{N}.-]+$/u.test(raw)) {
      domains.push(raw.toLowerCase());
    }
  }
  return { domains, cidrs };
}

function parseProcesses(text) {
  return String(text || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim().replace(/^.*[\\/]/, ''))
    .filter(Boolean)
    .map((s) => (/\.exe$/i.test(s) ? s : `${s}.exe`));
}

/**
 * Rule matching programs by file name, ignoring case ("telegram.exe" must
 * match "Telegram.exe"; sing-box's process_name is case-sensitive).
 */
function processRule(names, extra) {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const unique = [...new Map(names.map((n) => [n.toLowerCase(), n])).values()];
  return { process_path_regex: unique.map((n) => `(?i)(^|[\\\\/])${esc(n)}$`), ...extra };
}

function listRule(text, extra) {
  const { domains, cidrs } = parseList(text);
  const rules = [];
  if (domains.length) rules.push({ domain_suffix: domains, ...extra });
  if (cidrs.length) rules.push({ ip_cidr: cidrs, ...extra });
  return rules;
}

/**
 * @param {object} state      app state (servers, selected, settings, routing)
 * @param {object} opts       { ruleSetPaths: {name: path}, apiPort, apiSecret, cachePath }
 */
function buildConfig(state, opts) {
  const { settings, routing } = state;
  const sel = state.selected || {};

  // ----- outbounds -----
  const outbounds = [];
  const proxyMembers = selectedServers(state);
  if (!proxyMembers.length) throw new Error('err.noServer');
  const outbound = (s, tag) => {
    if (s.engine !== 'xray' && s.engine !== 'awg') return toOutbound(s, tag);
    const endpoint = (s.engine === 'awg' ? opts.awgEndpoints : opts.xrayEndpoints)?.[s.id];
    if (!endpoint && s.engine === 'awg') throw new Error('err.awgStart');
    if (!endpoint) throw new Error('err.xrayBridge');
    return { type: 'socks', tag, server: '127.0.0.1', server_port: endpoint.port,
      version: '5', username: endpoint.username, password: endpoint.password };
  };

  if (sel.kind === 'auto' && proxyMembers.length > 1) {
    proxyMembers.forEach((s, i) => outbounds.push(outbound(s, `srv-${i}`)));
    outbounds.unshift({
      type: 'urltest',
      tag: 'proxy',
      outbounds: proxyMembers.map((_, i) => `srv-${i}`),
      url: 'https://www.gstatic.com/generate_204',
      interval: '5m',
      tolerance: 80,
    });
  } else {
    outbounds.push(outbound(proxyMembers[0], 'proxy'));
  }
  outbounds.push({ type: 'direct', tag: 'direct' });

  // ----- rule sets -----
  const ruleSetDefs = [];
  const have = (name) => Boolean(opts.ruleSetPaths && opts.ruleSetPaths[name]);
  for (const name of neededRuleSets(routing)) {
    if (have(name)) ruleSetDefs.push({ type: 'local', tag: name, format: 'binary', path: opts.ruleSetPaths[name] });
  }

  // ----- route rules (order matters: first match wins) -----
  const rules = [
    { action: 'sniff' },
    { protocol: 'dns', action: 'hijack-dns' },
    { ip_is_private: true, outbound: 'direct' },
    { ip_cidr: PRIVATE_V4.concat(PRIVATE_V6), outbound: 'direct' },
  ];
  // Never loop the core's own traffic back into the tunnel.
  if (settings.mode === 'tun') rules.push({ process_name: ['sing-box.exe', 'xray.exe'], outbound: 'direct' });
  if (settings.mode === 'tun' && proxyMembers.some(s => s.engine === 'awg')) {
    rules.push({ process_name: ['awg-wireproxy.exe'], outbound: 'direct' });
  }

  const picked = activeSets(routing);
  const pickedHave = (k) => picked[k].filter(have);
  const sitesOnly = (list) => list.filter((n) => !n.startsWith('geoip-'));

  if (routing.blockAds && have('geosite-category-ads-all')) {
    rules.push({ rule_set: ['geosite-category-ads-all'], action: 'reject' });
  }

  const listOnly = routing.preset === 'direct';
  const strategy = settings.ipv6 ? 'prefer_ipv4' : 'ipv4_only';
  const dnsRules = [];
  let procs;
  let dnsFinal;

  if (listOnly) {
    // Only the listed sites and programs use the VPN; everything else is direct.
    rules.push(...listRule(routing.proxyDomains, { outbound: 'proxy' }));
    const proxySets = pickedHave('proxy');
    if (proxySets.length) rules.push({ rule_set: proxySets, outbound: 'proxy' });
    const apps = parseProcesses(routing.proxyProcesses);
    if (apps.length) rules.push(processRule(apps, { outbound: 'proxy' }));
    procs = apps.length > 0;

    // Names of sites that go through the VPN are resolved by the remote DNS,
    // so the ISP can neither see nor spoof them.
    const proxyDomainList = parseList(routing.proxyDomains).domains;
    if (proxyDomainList.length) dnsRules.push({ domain_suffix: proxyDomainList, server: 'dns-remote' });
    if (sitesOnly(proxySets).length) dnsRules.push({ rule_set: sitesOnly(proxySets), server: 'dns-remote' });
    dnsFinal = 'dns-local';
  } else {
    // Everything via VPN except the exceptions below.
    rules.push(...listRule(routing.directDomains, { outbound: 'direct' }));
    const directPicked = pickedHave('direct');
    if (directPicked.length) rules.push({ rule_set: directPicked, outbound: 'direct' });
    const apps = parseProcesses(routing.directProcesses);
    if (apps.length) rules.push(processRule(apps, { outbound: 'direct' }));
    procs = apps.length > 0;

    const ruSets = [];
    if (routing.ruDirect) {
      rules.push({ domain_suffix: ['ru', 'su', 'xn--p1ai', 'xn--d1acj3b'], outbound: 'direct' });
      for (const n of ['geosite-category-ru', 'geoip-ru']) if (have(n)) ruSets.push(n);
      if (ruSets.length) rules.push({ rule_set: ruSets, outbound: 'direct' });
    }

    // Direct sites are resolved by the local DNS (faster, region-correct answers).
    const directDomainList = parseList(routing.directDomains).domains;
    if (routing.ruDirect) directDomainList.push('ru', 'su', 'xn--p1ai');
    if (directDomainList.length) dnsRules.push({ domain_suffix: directDomainList, server: 'dns-local' });
    const dnsSiteSets = sitesOnly([...directPicked, ...ruSets]);
    if (dnsSiteSets.length) dnsRules.push({ rule_set: dnsSiteSets, server: 'dns-local' });
    dnsFinal = 'dns-remote';
  }

  const dns = {
    servers: [
      dnsTransport(settings.dnsRemote || legacyRemote(settings.dnsServer), false),
      dnsTransport(settings.dnsLocal || DEFAULT_LOCAL, true),
    ],
    rules: dnsRules,
    final: dnsFinal,
    strategy,
  };

  // ----- inbounds -----
  const inbounds = [];
  if (opts.speedPort) {
    inbounds.push({ type: 'direct', tag: 'speed-in', network: 'tcp', listen: '127.0.0.1', listen_port: opts.speedPort });
    rules.unshift({ inbound: 'speed-in', action: 'route', outbound: 'proxy',
      override_address: SPEED_HOST, override_port: 443 });
  }
  if (settings.mode === 'tun') {
    const address = ['172.19.0.1/30'];
    if (settings.ipv6) address.push('fdfe:dcba:9876::1/126');
    inbounds.push({
      type: 'tun',
      tag: 'tun-in',
      interface_name: 'KarlikClient',
      address,
      mtu: 9000,
      auto_route: true,
      strict_route: true,
      stack: settings.tunStack || 'mixed',
    });
  }
  inbounds.push({ type: 'mixed', tag: 'mixed-in', listen: '127.0.0.1', listen_port: Number(settings.mixedPort) || 2080 });

  const config = {
    log: { level: settings.logLevel || 'warn', timestamp: true },
    dns,
    inbounds,
    outbounds,
    route: {
      rules,
      rule_set: ruleSetDefs,
      final: listOnly ? 'direct' : 'proxy',
      auto_detect_interface: true,
      default_domain_resolver: { server: 'dns-local', strategy },
    },
    experimental: {
      clash_api: { external_controller: `127.0.0.1:${opts.apiPort}`, secret: opts.apiSecret },
    },
  };
  if (settings.mode === 'tun' || procs) config.route.find_process = true;
  if (opts.cachePath) config.experimental.cache_file = { enabled: true, path: opts.cachePath };
  return config;
}

module.exports = { buildConfig, neededRuleSets, ruleSetUrl, ruleSetDirectory, isRuleSetName, activeSets, parseList };
