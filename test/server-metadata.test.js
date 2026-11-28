'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { profile } = require('./fixtures/xray');
const { detectCountry, countryName } = require('../src/countries');
const { annotateCountries } = require('../src/main/server-metadata');
const { parseSubscription } = require('../src/main/subscription');
const { resolveActiveServers } = require('../src/main/active-server');
const { XrayCore } = require('../src/main/xray-core');

test('country labels accept flags, ISO prefixes and localized names without guessing generic tags', () => {
  for (const [name, expected] of [['🇩🇪 Germany', 'DE'], ['[NL] Amsterdam', 'NL'], ['US New York', 'US'], ['Германия', 'DE'], ['United Kingdom', 'GB'], ['🇪🇺 АВТОВЫБОР', 'MULTI'], ['proxy-paid-1', '']]) assert.equal(detectCountry(name), expected);
  assert.equal(countryName('DE', 'ru'), 'Германия');
  assert.equal(countryName('DE', 'en'), 'Germany');
});

test('new JSON imports retain country context for generic outbound names and duplicate profiles', () => {
  const global = profile(); global.remarks = '🇪🇺 АВТОВЫБОР';
  const german = profile(); german.remarks = '🇩🇪 Germany';
  const result = parseSubscription(JSON.stringify([global, german]));
  assert(result.servers.filter(s => s.protocol !== 'xray-group').every(s => s.country === 'DE'));
  assert(result.servers[0].sourceNames.includes(german.remarks));
});

test('old imported nodes recover country from provider groups including changed transport settings', () => {
  const servers = parseSubscription(JSON.stringify(profile())).servers;
  for (const server of servers) { delete server.country; delete server.sourceNames; }
  const group = servers.find(s => s.protocol === 'xray-group'); group.name = '🇩🇪 Germany';
  servers[0].xray.outbounds[0].streamSettings.realitySettings.serverName = 'alternate.example';
  annotateCountries(servers);
  assert(servers.every(s => s.country === 'DE'));
  const conflict = structuredClone(group); conflict.name = '🇫🇷 France';
  annotateCountries([...servers, conflict]);
  assert.equal(servers[0].country, 'MULTI', 'conflicting endpoint evidence must not invent one country');
});

test('urltest selection uses the running list even after the subscription is reordered', async () => {
  const members = [{ id: 'a', name: 'First', host: 'a.example', country: 'DE' }, { id: 'b', name: 'Second', host: 'b.example', country: 'FI' }];
  const result = await resolveActiveServers({ members, automatic: true, catalog: [...members].reverse(), core: { proxyInfo: async () => ({ now: 'srv-1' }) } });
  assert.equal(result[0].id, 'b');
  for (const now of ['proxy', 'srv-99', null]) assert.deepEqual(await resolveActiveServers({ members, automatic: true, catalog: members, core: { proxyInfo: async () => ({ now }) } }), []);
});

test('nested Xray selection reports a real member and excludes credentials', async () => {
  const servers = parseSubscription(JSON.stringify(profile())).servers;
  const group = servers.at(-1);
  const result = await resolveActiveServers({ members: [group], automatic: false, catalog: servers,
    xrayCore: { selectedOutbounds: async () => [group.xray.outbounds[2]] } });
  assert.equal(result[0].id, servers[2].id);
  assert.equal(result[0].lastConnection, true);
  assert(!JSON.stringify(result).includes('test-password'));
  assert.deepEqual(await resolveActiveServers({ members: [group], automatic: false, catalog: servers, xrayCore: { selectedOutbounds: async () => [] } }), []);
});

test('Xray tracks actual accepted connections; probe logs and rejected connections cannot select a server', async () => {
  const core = new XrayCore({ binary: 'unused', workDir: 'unused' });
  const out = profile().outbounds[0];
  core.ready = true;
  core.balancerTargets.set('g', { inbound: 'karlik-3-in', selected: null, outbounds: new Map([['karlik-3-proxy-paid-tcp', out]]) });
  core.observeSelection('probe via karlik-3-proxy-paid-tcp');
  core.observeSelection('from tcp:127.0.0.1 rejected [karlik-3-in -> karlik-3-proxy-paid-tcp]');
  assert.deepEqual(await core.selectedOutbounds('g'), []);
  core.observeSelection('from tcp:127.0.0.1 accepted tcp:example.com:443 [karlik-3-in -> karlik-3-proxy-paid-tcp]');
  assert.deepEqual(await core.selectedOutbounds('g'), [out]);
  await core.stop();
  assert.deepEqual(await core.selectedOutbounds('g'), []);
});
