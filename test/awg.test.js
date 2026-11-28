'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { deflateSync } = require('node:zlib');
const { parseSubscription } = require('../src/main/subscription');
const { DEFAULT_STATE } = require('../src/main/store');
const { buildConfig } = require('../src/main/config');

const conf = [
  '[Interface]', 'Address = 10.0.0.2/32', 'DNS = $PRIMARY_DNS, $SECONDARY_DNS',
  'PrivateKey = ' + Buffer.alloc(32, 1).toString('base64'), 'RandomTrailers = on',
  'DisableCookies = off', 'RejectAfterTime = 150-180', '[Peer]',
  'PublicKey = ' + Buffer.alloc(32, 2).toString('base64'), 'AllowedIPs = 0.0.0.0/0',
  'Endpoint = test.example:51820',
].join('\n');
function key(config) {
  const last_config = JSON.stringify({ config, mtu: '1376' });
  const raw = Buffer.from(JSON.stringify({ description: 'Test', dns1: '1.1.1.1', dns2: '8.8.8.8',
    containers: [{ awg: { last_config } }] }));
  const length = Buffer.alloc(4);
  length.writeUInt32BE(raw.length);
  return 'vpn://' + Buffer.concat([length, deflateSync(raw)]).toString('base64url');
}
test('AWG key, export and TUN routes preserve one peer and bridge credentials', () => {
  const [server] = parseSubscription(key(conf)).servers;
  assert.equal(server.name, 'Test');
  assert.match(server.link, /DNS = 1.1.1.1, 8.8.8.8/);
  assert.match(server.link, /MTU = 1376/);
  assert.match(server.link, /RandomTrailers = true/);
  assert.match(server.link, /RejectAfterTime = 150-180/);
  assert.equal(parseSubscription(server.link).servers[0].identity, server.identity);
  const state = structuredClone(DEFAULT_STATE);
  state.servers = [server];
  state.selected = { kind: 'server', id: server.id };
  state.settings.mode = 'tun';
  state.routing.preset = 'direct';
  const cfg = buildConfig(state, { apiPort: 12345, speedPort: 23456, awgEndpoints: {
    [server.id]: { port: 22222, username: 'tester', password: 'testpass' },
  } });
  assert.equal(cfg.outbounds[0].server_port, 22222);
  assert.equal(cfg.outbounds[0].password, 'testpass');
  assert.equal(cfg.route.final, 'direct');
  assert.equal(cfg.inbounds.find(i => i.tag === 'speed-in').listen, '127.0.0.1');
  assert.deepEqual(cfg.route.rules[0], { inbound: 'speed-in', action: 'route', outbound: 'proxy',
    override_address: 'speed.cloudflare.com', override_port: 443 });
  assert(cfg.route.rules.some(r => r.process_name?.includes('awg-wireproxy.exe') && r.outbound === 'direct'));
  assert(!JSON.stringify(cfg).includes('PrivateKey'));
});
test('AWG import rejects malformed envelopes and provider-defined local services or hooks', () => {
  for (const input of ['vpn://AAAA', key(conf + '\n[Socks5]\nBindAddress = 0.0.0.0:9999'),
    key(conf.replace('[Peer]', 'PostUp = anything\n[Peer]'))]) {
    const result = parseSubscription(input);
    assert.equal(result.servers.length, 0);
    assert.deepEqual(result.errors, ['err.awgProfile']);
  }
});
