'use strict';
// Builds a sing-box (1.12+) configuration from the app state.

const net = require('net');
const { toOutbound } = require('./vless');

// Rule-set files the routing presets use. Downloaded by rulesets.js.
const RULE_SETS = {
  'geoip-ru': 'https://raw.githubusercontent.com/SagerNet/sing-geoip/rule-set/geoip-ru.srs',
  'geosite-category-ru': 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-category-ru.srs',
  'geosite-category-ads-all': 'https://raw.githubusercontent.com/SagerNet/sing-geosite/rule-set/geosite-category-ads-all.srs',
};

function neededRuleSets(routing) {
  const list = [];
  if (routing.preset !== 'direct' && routing.ruDirect) list.push('geoip-ru', 'geosite-category-ru');
  if (routing.blockAds) list.push('geosite-category-ads-all');
  return list;
}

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
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => (/\.exe$/i.test(s) ? s : `${s}.exe`));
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
  const usable = state.servers.filter((s) => !s.unsupported);
  const sel = state.selected || {};

  // ----- outbounds -----
  const outbounds = [];
  let proxyMembers = [];
  if (sel.kind === 'auto') {
    proxyMembers = usable.filter((s) => sel.group === 'all' || s.group === sel.group);
  } else {
    const one = usable.find((s) => s.id === sel.id);
    if (one) proxyMembers = [one];
  }
  if (!proxyMembers.length) throw new Error('err.noServer');

  if (sel.kind === 'auto' && proxyMembers.length > 1) {
    proxyMembers.forEach((s, i) => outbounds.push(toOutbound(s, `srv-${i}`)));
    outbounds.unshift({
      type: 'urltest',
      tag: 'proxy',
      outbounds: proxyMembers.map((_, i) => `srv-${i}`),
      url: 'https://www.gstatic.com/generate_204',
      interval: '5m',
      tolerance: 80,
    });
  } else {
    outbounds.push(toOutbound(proxyMembers[0], 'proxy'));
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
  ];
  // Never loop the core's own traffic back into the tunnel.
  if (settings.mode === 'tun') rules.push({ process_name: ['sing-box.exe'], outbound: 'direct' });

  rules.push(...listRule(routing.blockDomains, { action: 'reject' }));
  if (routing.blockAds && have('geosite-category-ads-all')) {
    rules.push({ rule_set: ['geosite-category-ads-all'], action: 'reject' });
  }
  rules.push(...listRule(routing.proxyDomains, { outbound: 'proxy' }));

  const listOnly = routing.preset === 'direct';
  const strategy = settings.ipv6 ? 'prefer_ipv4' : 'ipv4_only';
  const dnsRules = [];
  let procs = [];
  let dnsFinal = 'dns-remote';

  if (listOnly) {
    // Only the listed sites and programs use the VPN; everything else is direct.
    procs = parseProcesses(routing.proxyProcesses);
    if (procs.length) rules.push({ process_name: procs, outbound: 'proxy' });
    const proxyDomainList = parseList(routing.proxyDomains).domains;
    if (proxyDomainList.length) dnsRules.push({ domain_suffix: proxyDomainList, server: 'dns-remote' });
    dnsFinal = 'dns-local';
  } else {
    procs = parseProcesses(routing.directProcesses);
    if (procs.length) rules.push({ process_name: procs, outbound: 'direct' });
    rules.push(...listRule(routing.directDomains, { outbound: 'direct' }));

    const directSets = [];
    if (routing.ruDirect) {
      rules.push({ domain_suffix: ['ru', 'su', 'xn--p1ai', 'xn--d1acj3b'], outbound: 'direct' });
      for (const n of ['geosite-category-ru', 'geoip-ru']) if (have(n)) directSets.push(n);
      if (directSets.length) rules.push({ rule_set: directSets, outbound: 'direct' });
    }

    const directDomainList = parseList(routing.directDomains).domains;
    if (routing.ruDirect) directDomainList.push('ru', 'su', 'xn--p1ai');
    if (directDomainList.length) dnsRules.push({ domain_suffix: directDomainList, server: 'dns-local' });
    const dnsSiteSets = directSets.filter((n) => n.startsWith('geosite'));
    if (dnsSiteSets.length) dnsRules.push({ rule_set: dnsSiteSets, server: 'dns-local' });
  }

  const dns = {
    servers: [
      { type: 'https', tag: 'dns-remote', server: settings.dnsServer || '1.1.1.1', detour: 'proxy' },
      { type: 'local', tag: 'dns-local' },
    ],
    rules: dnsRules,
    final: dnsFinal,
    strategy,
  };

  // ----- inbounds -----
  const inbounds = [];
  if (settings.mode === 'tun') {
    const address = ['172.19.0.1/30'];
    if (settings.ipv6) address.push('fdfe:dcba:9876::1/126');
    inbounds.push({
      type: 'tun',
      tag: 'tun-in',
      interface_name: 'LumenVPN',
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
  if (settings.mode === 'tun' || procs.length) config.route.find_process = true;
  if (opts.cachePath) config.experimental.cache_file = { enabled: true, path: opts.cachePath };
  return config;
}

module.exports = { buildConfig, neededRuleSets, RULE_SETS, parseList };
