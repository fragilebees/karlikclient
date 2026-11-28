'use strict';
const crypto = require('node:crypto');
const net = require('node:net');
const { inflateSync } = require('node:zlib');
const MAX = 1024 * 1024;
const interfaceKeys = 'Address DNS MTU PrivateKey Jc Jmin Jmax S1 S2 S3 S4 H1 H2 H3 H4 I1 I2 I3 I4 I5 HeaderProtectionKey ContentPaddingAddition RekeyAfterTime RekeyTimeout RejectAfterTime KeepaliveTimeout MaxHandshakeAttempts RandomTrailers DisableCookies'.split(' ');
const peerKeys = ['PublicKey', 'PresharedKey', 'AllowedIPs', 'Endpoint', 'PersistentKeepalive'];
function invalid() { throw new Error('err.awgProfile'); }

// Emit only WireGuard fields. Never forward extra listeners, includes or shell hooks.
function normalize(config, container = {}) {
  if (typeof config !== 'string' || config.length > MAX) invalid();
  const sections = new Map();
  let section;
  for (const raw of config.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#') || line.startsWith(';')) continue;
    if (line.startsWith('[')) {
      section = line === '[Interface]' ? 'Interface' : line === '[Peer]' ? 'Peer' : invalid();
      if (sections.has(section)) invalid();
      sections.set(section, new Map());
      continue;
    }
    const m = /^(\w+)\s*=\s*(.*?)\s*$/.exec(line);
    if (!section || !m) invalid();
    const [key, value] = m.slice(1);
    if (!(section === 'Interface' ? interfaceKeys : peerKeys).includes(key) || sections.get(section).has(key)) invalid();
    if (!value) continue;
    if (/[\x00-\x1f"'\x60\\;#]/.test(value)) invalid();
    if (key === 'RandomTrailers' || key === 'DisableCookies') {
      if (!/^(on|off|true|false|0|1)$/i.test(value)) invalid();
      sections.get(section).set(key, String(/^(on|true|1)$/i.test(value)));
    } else if (key === 'DNS' && value.includes('$')) {
      const dns = value.split(',').map(s => s.trim()).map(s =>
        s === '$PRIMARY_DNS' ? container.dns1 : s === '$SECONDARY_DNS' ? container.dns2 : s).filter(Boolean);
      if (dns.some(v => typeof v !== 'string' || !net.isIP(v))) invalid();
      if (dns.length) sections.get(section).set(key, dns.join(', '));
    } else sections.get(section).set(key, value);
  }
  const iface = sections.get('Interface'), peer = sections.get('Peer');
  const endpoint = /^(\[[a-f\d:]+\]|[\w.-]+):(\d+)$/i.exec(peer?.get('Endpoint') || '');
  if (!iface?.get('PrivateKey') || !iface.get('Address') || !peer?.get('PublicKey') ||
      !peer.get('AllowedIPs') || !endpoint || +endpoint[2] < 1 || +endpoint[2] > 65535) invalid();
  if (!iface.has('MTU') && container.mtu) {
    if (!/^\d{1,5}$/.test(String(container.mtu))) invalid();
    iface.set('MTU', String(container.mtu));
  }
  const lines = [];
  for (const [sectionName, keys] of [['Interface', interfaceKeys], ['Peer', peerKeys]]) {
    lines.push('[' + sectionName + ']');
    for (const key of keys) if (sections.get(sectionName).has(key)) lines.push(key + ' = ' + sections.get(sectionName).get(key));
  }
  return { config: lines.join('\n') + '\n', host: endpoint[1].replace(/^\[|\]$/g, ''), port: +endpoint[2] };
}
function parseAwg(input) {
  let data, name;
  if (/^vpn:\/\//i.test(input)) {
    const encoded = input.slice(6);
    if (encoded.length > MAX * 2 || !/^[A-Za-z0-9_+=/-]+$/.test(encoded)) invalid();
    const bytes = Buffer.from(encoded, 'base64url');
    if (bytes.length < 6 || bytes.readUInt32BE(0) > MAX) invalid();
    const raw = inflateSync(bytes.subarray(4), { maxOutputLength: MAX });
    if (raw.length !== bytes.readUInt32BE(0)) invalid();
    const doc = JSON.parse(raw);
    const container = doc.containers?.find(c => c.container === doc.defaultContainer && c.awg) || doc.containers?.find(c => c.awg);
    if (!container) invalid();
    const profile = JSON.parse(container.awg.last_config);
    data = normalize(profile.config, { dns1: doc.dns1, dns2: doc.dns2, mtu: profile.mtu });
    if (typeof doc.description === 'string') name = doc.description.trim();
  } else data = normalize(input);
  return { id: crypto.randomUUID(), name: name || data.host, host: data.host, port: data.port,
    engine: 'awg', protocol: 'amneziawg', type: 'udp', link: data.config,
    identity: crypto.createHash('sha256').update(data.config).digest('hex') };
}
module.exports = { parseAwg };
