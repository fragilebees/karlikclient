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

test('"everything via VPN" uses only the exceptions; bad names are ignored', () => {
  const { neededRuleSets, ruleSetUrl } = require('../src/main/config');
  const servers = [{ ...parseVless(REALITY).server, group: 'g' }];
  const routing = {
    preset: 'global', ruDirect: true, blockAds: true, proxyDomains: 'youtube.com', directDomains: 'mybank.com',
    sets: { proxy: ['geosite-youtube'], direct: ['geosite-yandex', '../evil', 'geoip-kz'] },
  };
  assert.deepStrictEqual(neededRuleSets(routing),
    ['geoip-ru', 'geosite-category-ru', 'geosite-category-ads-all', 'geosite-yandex', 'geoip-kz']);
  const paths = Object.fromEntries(neededRuleSets(routing).map((n) => [n, `C:/x/${n}.srs`]));
  const cfg = buildConfig({ servers, selected: { kind: 'server', id: servers[0].id }, settings: { mode: 'proxy' }, routing },
    { apiPort: 1, apiSecret: 's', ruleSetPaths: paths });
  const json = JSON.stringify(cfg.route.rules);
  assert.ok(!json.includes('youtube'), 'the VPN list is not used in this mode');
  assert.strictEqual(cfg.route.final, 'proxy');
  const find = (pred) => cfg.route.rules.findIndex(pred);
  const ads = find((r) => r.action === 'reject' && r.rule_set && r.rule_set.includes('geosite-category-ads-all'));
  const direct = find((r) => r.outbound === 'direct' && r.rule_set && r.rule_set.includes('geosite-yandex'));
  assert.ok(ads >= 0 && direct > ads, 'ads are blocked before exceptions');
  assert.ok(cfg.route.rules.some((r) => r.outbound === 'direct' && r.domain_suffix && r.domain_suffix.includes('mybank.com')));
  // only geosite sets go to DNS rules
  assert.ok(cfg.dns.rules.some((r) => r.server === 'dns-local' && r.rule_set && r.rule_set.includes('geosite-yandex') && !r.rule_set.includes('geoip-kz')));
  assert.match(ruleSetUrl('geoip-us'), /sing-geoip\/rule-set\/geoip-us\.srs$/);
  assert.match(ruleSetUrl('geosite-youtube@ads'), /sing-geosite\/rule-set\/geosite-youtube%40ads\.srs$/);
  assert.throws(() => ruleSetUrl('geosite-../x'));
});

test('"only list" mode ignores the exceptions', () => {
  const servers = [{ ...parseVless(REALITY).server, group: 'g' }];
  const routing = { preset: 'direct', ruDirect: true, directDomains: 'mybank.com', directProcesses: 'steam',
    sets: { proxy: ['geosite-telegram'], direct: ['geosite-yandex'] } };
  const cfg = buildConfig({ servers, selected: { kind: 'server', id: servers[0].id }, settings: { mode: 'proxy' }, routing },
    { apiPort: 1, apiSecret: 's', ruleSetPaths: { 'geosite-telegram': 'a', 'geosite-yandex': 'b' } });
  const json = JSON.stringify(cfg);
  for (const s of ['geosite-yandex', 'mybank.com', 'steam.exe', 'geoip-ru']) assert.ok(!json.includes(s), s);
  assert.ok(cfg.route.rules.some((r) => r.outbound === 'proxy' && r.rule_set && r.rule_set.includes('geosite-telegram')));
});

test('local networks always go direct', () => {
  const servers = [{ ...parseVless(REALITY).server, group: 'g' }];
  for (const preset of ['global', 'direct']) {
    const cfg = buildConfig({ servers, selected: { kind: 'server', id: servers[0].id }, settings: { mode: 'tun' }, routing: { preset } },
      { apiPort: 1, apiSecret: 's', ruleSetPaths: {} });
    const lan = cfg.route.rules.findIndex((r) => r.outbound === 'direct' && r.ip_cidr && r.ip_cidr.includes('192.168.0.0/16'));
    const firstOther = cfg.route.rules.findIndex((r) => r.outbound === 'proxy' || r.action === 'reject');
    assert.ok(lan >= 0 && (firstOther < 0 || lan < firstOther), preset);
    assert.ok(cfg.route.rules.some((r) => r.ip_is_private === true && r.outbound === 'direct'));
  }
});
