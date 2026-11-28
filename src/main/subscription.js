'use strict';
const crypto = require('crypto');
const { parseAwg } = require('./awg');
const { decodeSubscription, extractLinks, parseVless } = require('./vless');
const { annotateCountries } = require('./server-metadata');

function stableJson(value) {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(k => `${JSON.stringify(k)}:${stableJson(value[k])}`).join(',')}}`;
  return JSON.stringify(value);
}

function endpoint(out) {
  const server = out.protocol === 'vless' ? out.settings?.vnext?.[0] : out.settings;
  if (!server || typeof server.address !== 'string' || !server.address.trim() ||
      !Number.isInteger(server.port) || server.port < 1 || server.port > 65535) return null;
  if (out.protocol === 'vless' && (!Array.isArray(server.users) || !server.users.length ||
      server.users.some(u => typeof u?.id !== 'string' || !u.id))) return null;
  if (out.protocol === 'hysteria' && (server.version !== 2 ||
      out.streamSettings?.hysteriaSettings?.version !== 2)) return null;
  return { host: server.address, port: server.port };
}

/** Import connection settings and balancers, never provider routes or listeners. */
function parseXray(configs) {
  const servers = [];
  const errors = [];
  const seen = new Map();
  function add(name, xray, first, memberCount = 1, sourceName = name) {
    const key = stableJson(xray);
    if (seen.has(key)) {
      const prev = seen.get(key);
      if (sourceName && !prev.sourceNames.includes(sourceName)) prev.sourceNames.push(sourceName);
      return;
    }
    const stream = first.streamSettings || {};
    const group = Boolean(xray.balancer);
    const copy = { remarks: name, outbounds: xray.outbounds };
    if (group) {
      copy.routing = { balancers: [xray.balancer] };
      if (xray.burstObservatory) copy.burstObservatory = xray.burstObservatory;
      if (xray.observatory) copy.observatory = xray.observatory;
    }
    servers.push({
      id: crypto.randomUUID(), name, sourceNames: sourceName ? [sourceName] : [], engine: 'xray', xray,
      identity: crypto.createHash('sha256').update(key).digest('hex'),
      protocol: group ? 'xray-group' : first.protocol === 'hysteria' ? 'hysteria2' : 'vless',
      ...endpoint(first), type: group ? 'group' : stream.network || 'tcp',
      security: group ? '' : stream.security || 'none',
      flow: group ? '' : first.settings?.vnext?.[0]?.users?.[0]?.flow || '',
      memberCount,
      // JSON copy/import retains XHTTP extra, Hysteria auth, FinalMask and mux.
      link: JSON.stringify(copy),
    });
    seen.set(key, servers.at(-1));
  }
  for (const config of configs) {
    if (!config || !Array.isArray(config.outbounds)) continue;
    const proxies = config.outbounds.filter(o => o && ['vless', 'hysteria'].includes(o.protocol));
    const valid = proxies.filter(o => {
      if (endpoint(o)) return true;
      errors.push('err.badLink');
      return false;
    });
    const name = typeof config.remarks === 'string' ? config.remarks.trim() : '';
    for (const out of valid) {
      const copy = structuredClone(out);
      // Tags are local routing labels, not part of a standalone connection.
      copy.tag = 'proxy';
      const ep = endpoint(out);
      const label = valid.length === 1 && name ? name : String(out.tag || `${ep.host}:${ep.port}`);
      add(label, { outbounds: [copy] }, out, 1, name);
    }
    for (const balancer of Array.isArray(config.routing?.balancers) ? config.routing.balancers : []) {
      if (!balancer || !Array.isArray(balancer.selector) || !balancer.selector.length) continue;
      const members = valid.filter(o => typeof o.tag === 'string' && balancer.selector.some(p => typeof p === 'string' && o.tag.startsWith(p)));
      const fallback = valid.find(o => o.tag === balancer.fallbackTag);
      if (!members.length) continue;
      const outbounds = [...new Set([...members, ...(fallback ? [fallback] : [])])];
      // Never silently turn an explicit direct fallback into a VPN connection.
      if (balancer.fallbackTag && !fallback) { errors.push('err.badLink'); continue; }
      const xray = { outbounds: structuredClone(outbounds), balancer: structuredClone(balancer) };
      if (config.burstObservatory) xray.burstObservatory = structuredClone(config.burstObservatory);
      if (config.observatory) xray.observatory = structuredClone(config.observatory);
      add(name || String(balancer.tag || 'Auto'), xray, members[0], members.length);
    }
  }
  return { servers: annotateCountries(servers), found: servers.length + errors.length, errors };
}

/** Plain/Base64 VLESS lists, or a single Xray JSON profile / array of profiles. */
function parseSubscription(body) {
  const text = decodeSubscription(String(body || '')).trim();
  const isConf = /^(?:\s*[#;][^\n]*\n)*\s*\[Interface\]/i.test(text);
  if (isConf || /^vpn:\/\//im.test(text)) {
    const entries = isConf ? [text] : text.split(/\s+/).filter(Boolean);
    const servers = [], errors = [];
    for (const entry of entries) {
      if (/^vless:\/\//i.test(entry)) {
        const result = parseVless(entry);
        if (result.ok) servers.push(result.server); else errors.push(result.error);
      } else {
        try { servers.push(parseAwg(entry)); } catch { errors.push('err.awgProfile'); }
      }
    }
    return { servers: annotateCountries(servers), found: entries.length, errors };
  }
  if (/^[\[{]/.test(text)) {
    try {
      const json = JSON.parse(text);
      return parseXray(Array.isArray(json) ? json : [json]);
    } catch { return { servers: [], found: 0, errors: ['err.subJson'] }; }
  }
  const links = extractLinks(text);
  const results = links.map(parseVless);
  return {
    servers: annotateCountries(results.filter(r => r.ok).map(r => r.server)),
    found: links.length,
    errors: results.filter(r => !r.ok).map(r => r.error),
  };
}

module.exports = { parseSubscription, stableJson };
