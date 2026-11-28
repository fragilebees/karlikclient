'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { Store } = require('../src/main/store');
const { buildConfig } = require('../src/main/config');
const { normalizeDns } = require('../src/main/dns-settings');

test('old DNS choice survives a load and save', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karlik-dns-'));
  const file = path.join(dir, 'state.json');
  try {
    fs.writeFileSync(file, JSON.stringify({ settings: { dnsServer: '9.9.9.9' } }));
    const store = new Store(dir);
    store.flush();
    const settings = new Store(dir).get().settings;
    assert.deepEqual(settings.dnsRemote, { type: 'https', ip: '9.9.9.9', url: 'https://9.9.9.9/dns-query' });
    assert.deepEqual(settings.dnsLocal, { type: 'system' });
    assert.equal(settings.dnsServer, undefined);
  } finally { fs.unlinkSync(file); fs.rmdirSync(dir); }
});

test('DoH dials the bootstrap IP with the URL host, port and path; UDP only uses its IP', () => {
  const https = { type: 'https', url: 'https://resolver.example:8443/custom/dns-query', ip: '2001:db8::2' };
  const udp = { type: 'udp', ip: '192.0.2.3' };
  for (const localHttps of [false, true]) {
    const settings = { dnsRemote: localHttps ? udp : https, dnsLocal: localHttps ? https : udp };
    const preset = localHttps ? 'global' : 'direct';
    const { dns, route } = buildConfig({ settings, routing: { preset },
      servers: [{ id: 'awg', engine: 'awg' }], selected: { kind: 'server', id: 'awg' } },
    { apiPort: 3042, awgEndpoints: { awg: { port: 3050 } } });
    const [remote, local] = dns.servers;
    const doh = localHttps ? local : remote;
    assert.equal(doh.server, https.ip);
    assert.equal(doh.server_port, 8443);
    assert.equal(doh.tls.server_name, 'resolver.example');
    assert.equal(doh.path, '/custom/dns-query');
    assert.equal((localHttps ? remote : local).server, udp.ip);
    assert.equal(remote.detour, 'proxy');
    assert.equal(local.detour, undefined);
    assert.equal(dns.final, localHttps ? remote.tag : local.tag);
    assert.equal(route.default_domain_resolver.server, local.tag);
  }
});

test('reject invalid endpoints before saving; system resolver is local only', () => {
  assert.throws(() => normalizeDns({ type: 'system' }, false), /badType/);
  assert.throws(() => normalizeDns({ type: 'udp', ip: 'example.com' }, true), /badIp/);
  for (const url of ['http://dns.example/', 'https://user:secret@dns.example/', '::::']) {
    assert.throws(() => normalizeDns({ type: 'https', ip: '1.1.1.1', url }, false), /badUrl/);
  }
});
