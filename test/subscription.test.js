'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { profile } = require('./fixtures/xray');
const { parseSubscription } = require('../src/main/subscription');
const { buildXrayConfigs, selectedServers } = require('../src/main/xray-config');
const { buildConfig } = require('../src/main/config');
const netUtils = require('../src/main/net-utils');

test('Xray JSON imports all protocols and balancers without importing provider routes', () => {
  const input = profile();
  const { servers, errors } = parseSubscription(JSON.stringify([input]));
  assert.deepEqual(errors, []);
  assert.equal(servers.length, 4);
  assert.deepEqual(servers.map(s => s.protocol), ['vless', 'vless', 'hysteria2', 'xray-group']);
  for (let i = 0; i < 3; i++) {
    assert.deepEqual(servers[i].xray.outbounds[0], { ...input.outbounds[i], tag: 'proxy' });
    assert.equal(servers[i].unsupported, undefined);
  }
  assert.equal(servers[3].memberCount, 3);
  assert.deepEqual(servers[3].xray.balancer, input.routing.balancers[0]);
  assert.deepEqual(servers[3].xray.burstObservatory, input.burstObservatory);
  for (const server of servers) {
    const copy = JSON.parse(server.link);
    assert.equal(copy.dns, undefined);
    assert.equal(copy.inbounds, undefined);
    assert.equal(copy.routing?.rules, undefined);
    assert(!copy.outbounds.some(o => ['freedom', 'blackhole'].includes(o.protocol)));
    assert(parseSubscription(server.link).servers.some(s => s.identity === server.identity));
  }
});

test('JSON, BOM and Base64 JSON are accepted; malformed JSON does not leak embedded links', () => {
  const json = JSON.stringify(profile());
  const expected = parseSubscription(json).servers.map(s => s.identity);
  for (const body of ['\uFEFF' + json, Buffer.from(json).toString('base64url')]) {
    assert.deepEqual(parseSubscription(body).servers.map(s => s.identity), expected);
  }
  const malformed = parseSubscription('{"broken":"vless://id@example.com:443"');
  assert.equal(malformed.servers.length, 0);
  assert.deepEqual(malformed.errors, ['err.subJson']);
});

test('duplicate profiles deduplicate connections, identities survive renamed remarks', () => {
  const first = profile();
  const renamed = { ...profile(), remarks: 'Renamed' };
  const parsed = parseSubscription(JSON.stringify([first, renamed]));
  assert.equal(parsed.servers.length, 4);
  assert.deepEqual(parsed.servers.map(s => s.identity), parseSubscription(JSON.stringify(renamed)).servers.map(s => s.identity));
  const changed = profile();
  changed.outbounds[2].streamSettings.hysteriaSettings.auth = 'changed-password';
  assert.notEqual(parsed.servers[2].identity, parseSubscription(JSON.stringify(changed)).servers[2].identity);
});

test('bad endpoints do not discard valid siblings; nonproxy JSON cannot create a server', () => {
  const input = profile();
  input.outbounds[0].settings.vnext[0].port = 70000;
  input.routing.balancers = [];
  const result = parseSubscription(JSON.stringify(input));
  assert.equal(result.servers.length, 2);
  assert.deepEqual(result.errors, ['err.badLink']);
  for (const body of ['null', '{}', '[]', '{"outbounds":[null,{"protocol":"freedom"}]}', '<html>login</html>']) {
    assert.equal(parseSubscription(body).servers.length, 0);
  }
});

test('plain and Base64 VLESS subscriptions remain compatible', () => {
  const text = 'vless://11111111-2222-3333-4444-555555555555@example.com:443?security=tls#One';
  for (const body of [text, Buffer.from(text).toString('base64')]) {
    const result = parseSubscription(body);
    assert.equal(result.servers.length, 1);
    assert.equal(result.servers[0].engine, undefined);
    assert.equal(result.servers[0].name, 'One');
  }
});

test('fetchSubscription parses JSON and retains title and usage headers', async () => {
  netUtils.setFetch(async () => new Response(JSON.stringify([profile()]), { headers: {
    'profile-title': 'base64:' + Buffer.from('Подписка').toString('base64'),
    'subscription-userinfo': 'upload=12; download=34; total=100; expire=2000000000',
  } }));
  try {
    const result = await netUtils.fetchSubscription('https://example.com/sub');
    assert.equal(result.servers.length, 4);
    assert.equal(result.title, 'Подписка');
    assert.deepEqual(result.usage, { upload: 12, download: 34, total: 100, expire: 2000000000 });
  } finally { netUtils.setFetch((...args) => fetch(...args)); }
});

test('Xray namespaces groups and preserves balancer weights, fallback and probes', () => {
  const a = parseSubscription(JSON.stringify(profile())).servers;
  const b = profile(); b.outbounds[0].settings.vnext[0].address = 'another.example';
  const servers = [...a, ...parseSubscription(JSON.stringify(b)).servers];
  const endpoints = Object.fromEntries(servers.map((s, i) => [s.id, { port: 30000 + i, username: 'test', password: 'test' }]));
  const [config] = buildXrayConfigs(servers, endpoints);
  assert.equal(config.inbounds.length, 8);
  assert.equal(new Set(config.outbounds.map(o => o.tag)).size, config.outbounds.length);
  assert.equal(config.routing.balancers.length, 2);
  assert.equal(config.dns, undefined);
  assert.equal(config.outbounds[0].protocol, 'blackhole', 'unmatched traffic must fail closed');
  assert(!JSON.stringify(config).includes('geosite:'));
  for (const balancer of config.routing.balancers) {
    const members = config.outbounds.filter(o => balancer.selector.some(p => o.tag.startsWith(p)));
    assert.equal(members.length, 3);
    assert(members.some(o => o.tag === balancer.fallbackTag));
    const cost = balancer.strategy.settings.costs[0];
    assert.equal(members.filter(o => new RegExp(cost.match).test(o.tag)).length, 1);
    assert(members.every(o => config.burstObservatory.subjectSelector.some(p => o.tag.startsWith(p))));
  }
  assert(config.inbounds.every(i => i.listen === '127.0.0.1' && i.settings.auth === 'password' && i.settings.udp));
});

test('different observatory settings remain separate', () => {
  const a = parseSubscription(JSON.stringify(profile())).servers.at(-1);
  const input = profile(); input.burstObservatory.pingConfig.interval = '1m';
  const b = parseSubscription(JSON.stringify(input)).servers.at(-1);
  const endpoints = { [a.id]: { port: 30001 }, [b.id]: { port: 30002 } };
  const configs = buildXrayConfigs([a, b], endpoints);
  assert.equal(configs.length, 2);
  assert.deepEqual(configs.map(c => c.burstObservatory.pingConfig.interval), ['30s', '1m']);
});

test('sing-box requires a ready Xray bridge, preserves karlik client routes and prevents TUN loops', () => {
  const servers = parseSubscription(JSON.stringify(profile())).servers.map(s => ({ ...s, group: 'g' }));
  const state = { servers, selected: { kind: 'auto', group: 'g' }, settings: { mode: 'tun' }, routing: { preset: 'direct', proxyDomains: 'example.com' } };
  assert.equal(selectedServers(state).length, 4);
  assert.throws(() => buildConfig(state, {}), /err.xrayBridge/);
  const endpoints = Object.fromEntries(servers.map((s, i) => [s.id, { port: 30000 + i, username: 'test', password: 'test' }]));
  const config = buildConfig(state, { apiPort: 29999, apiSecret: 'test', xrayEndpoints: endpoints });
  assert.equal(config.route.final, 'direct');
  assert(config.route.rules.some(r => r.process_name?.includes('xray.exe') && r.outbound === 'direct'));
  assert.equal(config.outbounds.filter(o => o.type === 'socks').length, 4);
  assert.equal(config.outbounds[0].outbounds.length, 4);
  assert(config.route.rules.some(r => r.domain_suffix?.includes('example.com') && r.outbound === 'proxy'));
  state.selected = { kind: 'server', id: servers[2].id };
  assert.deepEqual(selectedServers(state), [servers[2]]);
});
