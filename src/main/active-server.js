'use strict';
const { connectionKey } = require('./server-metadata');
const { detectCountry } = require('../countries');

function summary(server) {
  return { id: server.id, name: server.name, host: server.host, port: server.port,
    country: server.country || detectCountry(server.name) || 'ZZ', protocol: server.protocol };
}

/** Resolve the running configuration snapshot, not a reordered subscription. */
async function resolveActiveServers({ members, automatic, core, xrayCore, catalog }) {
  let server = members[0];
  if (automatic && members.length > 1) {
    const info = await core.proxyInfo('proxy');
    const index = /^srv-(\d+)$/.exec(info?.now || '');
    if (!index) return [];
    server = members[Number(index[1])];
  }
  if (!server) return [];
  if (server.protocol !== 'xray-group') return [summary(catalog.find(s => s.id === server.id) || server)];
  const outbounds = await xrayCore.selectedOutbounds(server.id);
  return outbounds.map(out => {
    const known = catalog.find(s => s.protocol !== 'xray-group' && s.xray?.outbounds.some(o => connectionKey(o) === connectionKey(out)));
    if (known) return { ...summary(known), lastConnection: true };
    const endpoint = out.protocol === 'vless' ? out.settings?.vnext?.[0] : out.settings;
    return { name: out.tag, host: endpoint?.address || '', port: endpoint?.port,
      country: server.country === 'MULTI' ? 'ZZ' : server.country || 'ZZ', protocol: out.protocol, lastConnection: true };
  });
}

module.exports = { resolveActiveServers };
