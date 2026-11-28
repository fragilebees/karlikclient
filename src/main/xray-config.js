'use strict';
const { stableJson } = require('./subscription');

/** Only servers used by the current selection need a local Xray listener. */
function selectedServers(state) {
  const sel = state.selected || {};
  return state.servers.filter(s => !s.unsupported && (sel.kind === 'auto'
    ? sel.group === 'all' || s.group === sel.group
    : sel.kind === 'server' && s.id === sel.id));
}

/** Build isolated local SOCKS bridges. Different probe settings use separate
 * Xray processes so no balancer's observatory configuration is overwritten. */
function buildXrayConfigs(servers, endpoints, logLevel = 'warn') {
  const groups = new Map();
  const native = servers.filter(s => s.engine === 'xray');
  // Put ordinary nodes in the first observatory process, when there is one.
  const firstProbe = native.find(s => s.xray.burstObservatory || s.xray.observatory)?.xray;
  for (const [index, server] of native.entries()) {
    const xray = server.xray;
    const source = xray.burstObservatory || xray.observatory ? xray : firstProbe || {};
    const probes = {};
    for (const key of ['burstObservatory', 'observatory']) {
      if (source[key]) { probes[key] = structuredClone(source[key]); delete probes[key].subjectSelector; }
    }
    const groupKey = stableJson(probes);
    if (!groups.has(groupKey)) {
      const cfg = {
        log: { loglevel: logLevel === 'warn' ? 'warning' : logLevel },
        inbounds: [], outbounds: [{ tag: 'blocked', protocol: 'blackhole' }],
        routing: { domainStrategy: 'AsIs', rules: [], balancers: [] },
      };
      for (const [key, value] of Object.entries(probes)) cfg[key] = { ...value, subjectSelector: [] };
      groups.set(groupKey, cfg);
    }
    const config = groups.get(groupKey);
    const prefix = `karlik-${index}-`;
    const endpoint = endpoints[server.id];
    if (!endpoint) throw new Error('err.xrayBridge');
    const inbound = `${prefix}in`;
    config.inbounds.push({
      tag: inbound, listen: '127.0.0.1', port: endpoint.port, protocol: 'socks',
      settings: { auth: 'password', accounts: [{ user: endpoint.username, pass: endpoint.password }], udp: true, ip: '127.0.0.1' },
    });
    for (const outbound of xray.outbounds) {
      const out = structuredClone(outbound);
      out.tag = prefix + out.tag;
      // Preserve internal references without allowing cross-profile collisions.
      if (out.proxySettings?.tag) out.proxySettings.tag = prefix + out.proxySettings.tag;
      if (out.streamSettings?.sockopt?.dialerProxy) out.streamSettings.sockopt.dialerProxy = prefix + out.streamSettings.sockopt.dialerProxy;
      config.outbounds.push(out);
    }
    const route = { type: 'field', inboundTag: [inbound], network: 'tcp,udp' };
    if (xray.balancer) {
      const balancer = structuredClone(xray.balancer);
      balancer.tag = prefix + balancer.tag;
      balancer.selector = balancer.selector.map(s => prefix + s);
      if (balancer.fallbackTag) balancer.fallbackTag = prefix + balancer.fallbackTag;
      for (const cost of balancer.strategy?.settings?.costs || []) {
        if (!cost.regexp) cost.match = prefix + cost.match;
        else if (cost.match.startsWith('^')) cost.match = '^' + prefix + cost.match.slice(1);
      }
      config.routing.balancers.push(balancer);
      route.balancerTag = balancer.tag;
      for (const key of ['burstObservatory', 'observatory']) {
        if (xray[key]) config[key].subjectSelector.push(...xray[key].subjectSelector.map(s => prefix + s));
      }
    } else {
      route.outboundTag = prefix + xray.outbounds[0].tag;
    }
    config.routing.rules.push(route);
  }
  return [...groups.values()];
}

module.exports = { selectedServers, buildXrayConfigs };
