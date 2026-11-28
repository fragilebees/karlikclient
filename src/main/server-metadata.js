'use strict';
const { detectCountry } = require('../countries');

function ordered(value) {
  if (Array.isArray(value)) return value.map(ordered);
  if (value && typeof value === 'object') return Object.fromEntries(Object.keys(value).sort().map(k => [k, ordered(value[k])]));
  return value;
}
function connectionKey(outbound) {
  // Mux changes how connections are carried, not their exit location.
  const { tag, mux, ...connection } = outbound;
  return JSON.stringify(ordered(connection));
}
function endpointKey(outbound) {
  const endpoint = outbound.protocol === 'vless' ? outbound.settings?.vnext?.[0] : outbound.settings;
  return endpoint?.address && endpoint?.port ? JSON.stringify([endpoint.address.toLowerCase(), endpoint.port]) : null;
}

/** Country labels are provider metadata, never a claim of measured IP location.
 * Reconstruct old imports through their balancer members without any network. */
function annotateCountries(servers) {
  const byConnection = new Map();
  const byEndpoint = new Map();
  const evidence = server => [server.name, ...(server.sourceNames || [])].map(detectCountry).filter(c => c && c !== 'MULTI');
  for (const server of servers) {
    const countries = evidence(server);
    if (!countries.length) continue;
    for (const out of server.xray?.outbounds || []) {
      const key = connectionKey(out);
      if (!byConnection.has(key)) byConnection.set(key, new Set());
      for (const country of countries) byConnection.get(key).add(country);
      const address = endpointKey(out);
      if (address) {
        if (!byEndpoint.has(address)) byEndpoint.set(address, new Set());
        for (const country of countries) byEndpoint.get(address).add(country);
      }
    }
  }
  for (const server of servers) {
    const explicit = detectCountry(server.name);
    const countries = new Set(evidence(server));
    if (server.protocol !== 'xray-group') {
      for (const out of server.xray?.outbounds || []) for (const code of byConnection.get(connectionKey(out)) || []) countries.add(code);
      // Old imports may use different TLS/mux settings for the same endpoint.
      // Only use provider-labelled endpoints; conflicting labels stay MULTI.
      if (!countries.size) for (const out of server.xray?.outbounds || []) for (const code of byEndpoint.get(endpointKey(out)) || []) countries.add(code);
    }
    server.country = explicit === 'MULTI' && server.protocol === 'xray-group' ? 'MULTI'
      : countries.size === 1 ? [...countries][0] : countries.size > 1 ? 'MULTI' : explicit || 'ZZ';
  }
  return servers;
}

module.exports = { annotateCountries, connectionKey };
