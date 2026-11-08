'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { parseVless, extractLinks, decodeSubscription, toOutbound } = require('../src/main/vless');
const { buildConfig, parseList } = require('../src/main/config');

const REALITY = 'vless://11111111-2222-3333-4444-555555555555@example.com:443?encryption=none&flow=xtls-rprx-vision&security=reality&sni=www.microsoft.com&fp=chrome&pbk=PUBKEY&sid=6ba8&type=tcp#%F0%9F%87%B3%F0%9F%87%B1%20Amsterdam';
const WS = 'vless://11111111-2222-3333-4444-555555555555@1.2.3.4:8443?security=tls&sni=a.example.com&type=ws&path=%2Fws%3Fed%3D2048&host=a.example.com#WS';

test('parses a Reality link', () => {
  const { ok, server } = parseVless(REALITY);
  assert.ok(ok);
  assert.strictEqual(server.name, '🇳🇱 Amsterdam');
  assert.strictEqual(server.port, 443);
  const o = toOutbound(server, 'proxy');
  assert.strictEqual(o.flow, 'xtls-rprx-vision');
  assert.deepStrictEqual(o.tls.reality, { enabled: true, public_key: 'PUBKEY', short_id: '6ba8' });
  assert.strictEqual(o.tls.server_name, 'www.microsoft.com');
  assert.strictEqual(o.tls.utls.fingerprint, 'chrome');
});

test('ws early data is moved out of the path', () => {
  const o = toOutbound(parseVless(WS).server, 'p');
  assert.strictEqual(o.transport.path, '/ws');
  assert.strictEqual(o.transport.max_early_data, 2048);
  assert.strictEqual(o.transport.headers.Host, 'a.example.com');
});

test('IPv6 host and unsupported transport', () => {
  const r = parseVless('vless://u-u-u-u@[2001:db8::1]:443?type=xhttp&security=tls#x');
  assert.ok(r.ok);
  assert.strictEqual(r.server.host, '2001:db8::1');
  assert.match(r.server.unsupported, /xhttp/);
});

test('rejects garbage', () => {
  assert.strictEqual(parseVless('vmess://abc').ok, false);
  assert.strictEqual(parseVless('vless://nohost').ok, false);
});

test('base64 subscription decoding', () => {
  const body = Buffer.from(`${REALITY}\n${WS}\n`).toString('base64');
  assert.strictEqual(extractLinks(decodeSubscription(body)).length, 2);
  assert.strictEqual(extractLinks(`junk ${WS} more`).length, 1);
});

test('user lists split domains and CIDRs', () => {
  const r = parseList('*.Example.com\nhttps://foo.org/path\n10.0.0.0/8\n1.1.1.1\n# comment\nкто.рф');
  assert.deepStrictEqual(r.domains, ['example.com', 'foo.org', 'кто.рф']);
  assert.deepStrictEqual(r.cidrs, ['10.0.0.0/8', '1.1.1.1/32']);
});

test('auto mode builds urltest of usable servers only', () => {
  const servers = [REALITY, WS, 'vless://a-b-c-d@h.com:1?type=xhttp#bad'].map((l) => ({ ...parseVless(l).server, group: 'g' }));
  const cfg = buildConfig({
    servers,
    selected: { kind: 'auto', group: 'g' },
    settings: { mode: 'proxy', mixedPort: 2080 },
    routing: { preset: 'global' },
  }, { apiPort: 1, apiSecret: 's', ruleSetPaths: {} });
  const ut = cfg.outbounds.find((o) => o.tag === 'proxy');
  assert.strictEqual(ut.type, 'urltest');
  assert.strictEqual(ut.outbounds.length, 2);
  assert.ok(!cfg.inbounds.some((i) => i.type === 'tun'));
});

test('missing selection throws', () => {
  assert.throws(() => buildConfig({ servers: [], selected: null, settings: {}, routing: {} }, {}), /err.noServer/);
});

test('"only list" mode sends just listed sites and apps through the VPN', () => {
  const servers = [{ ...parseVless(REALITY).server, group: 'g' }];
  const cfg = buildConfig({
    servers,
    selected: { kind: 'server', id: servers[0].id },
    settings: { mode: 'tun', mixedPort: 2080 },
    routing: { preset: 'direct', ruDirect: true, proxyDomains: 'youtube.com', directDomains: 'ignored.com', proxyProcesses: 'telegram' },
  }, { apiPort: 1, apiSecret: 's', ruleSetPaths: {} });
  assert.strictEqual(cfg.route.final, 'direct');
  assert.strictEqual(cfg.dns.final, 'dns-local');
  assert.ok(cfg.route.rules.some((r) => r.outbound === 'proxy' && r.domain_suffix && r.domain_suffix.includes('youtube.com')));
  assert.ok(cfg.route.rules.some((r) => r.outbound === 'proxy' && r.process_name && r.process_name.includes('telegram.exe')));
  assert.ok(!JSON.stringify(cfg.route.rules).includes('ignored.com'));
  assert.ok(cfg.dns.rules.some((r) => r.server === 'dns-remote' && r.domain_suffix.includes('youtube.com')));
});

test('translations cover the same keys in both languages', () => {
  const { dicts } = require('../src/i18n');
  const ru = Object.keys(dicts.ru).sort();
  const en = Object.keys(dicts.en).sort();
  assert.deepStrictEqual(ru.filter((k) => !en.includes(k)), []);
  assert.deepStrictEqual(en.filter((k) => !ru.includes(k)), []);
});

test('picked rule sets become rules; bad names are ignored', () => {
  const { neededRuleSets, ruleSetUrl } = require('../src/main/config');
  const servers = [{ ...parseVless(REALITY).server, group: 'g' }];
  const routing = {
    preset: 'global', proxyDomains: '', directDomains: '',
    sets: { proxy: ['geosite-youtube', '../evil', 'geoip-us'], direct: ['geosite-yandex'], block: ['geosite-youtube@ads'] },
  };
  assert.deepStrictEqual(neededRuleSets(routing), ['geosite-youtube', 'geoip-us', 'geosite-yandex', 'geosite-youtube@ads']);
  const paths = Object.fromEntries(neededRuleSets(routing).map((n) => [n, `C:/x/${n}.srs`]));
  const cfg = buildConfig({ servers, selected: { kind: 'server', id: servers[0].id }, settings: { mode: 'proxy' }, routing },
    { apiPort: 1, apiSecret: 's', ruleSetPaths: paths });
  const find = (pred) => cfg.route.rules.findIndex(pred);
  const block = find((r) => r.action === 'reject' && r.rule_set && r.rule_set.includes('geosite-youtube@ads'));
  const proxy = find((r) => r.outbound === 'proxy' && r.rule_set && r.rule_set.includes('geosite-youtube'));
  const direct = find((r) => r.outbound === 'direct' && r.rule_set && r.rule_set.includes('geosite-yandex'));
  assert.ok(block >= 0 && proxy > block && direct > proxy, 'block, then proxy, then direct');
  // geoip sets are not used for DNS rules
  assert.ok(cfg.dns.rules.some((r) => r.server === 'dns-remote' && r.rule_set.join() === 'geosite-youtube'));
  assert.strictEqual(cfg.route.rule_set.length, 4);
  assert.match(ruleSetUrl('geoip-us'), /sing-geoip\/rule-set\/geoip-us\.srs$/);
  assert.match(ruleSetUrl('geosite-youtube@ads'), /sing-geosite\/rule-set\/geosite-youtube%40ads\.srs$/);
  assert.throws(() => ruleSetUrl('geosite-../x'));
});

test('"only list" mode ignores the direct list sets', () => {
  const servers = [{ ...parseVless(REALITY).server, group: 'g' }];
  const routing = { preset: 'direct', sets: { proxy: ['geosite-telegram'], direct: ['geosite-yandex'], block: [] } };
  const cfg = buildConfig({ servers, selected: { kind: 'server', id: servers[0].id }, settings: { mode: 'proxy' }, routing },
    { apiPort: 1, apiSecret: 's', ruleSetPaths: { 'geosite-telegram': 'a', 'geosite-yandex': 'b' } });
  assert.ok(!JSON.stringify(cfg).includes('geosite-yandex'));
  assert.ok(cfg.route.rules.some((r) => r.outbound === 'proxy' && r.rule_set && r.rule_set.includes('geosite-telegram')));
});
