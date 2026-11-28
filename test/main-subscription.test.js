'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { createRequire } = require('module');
const { EventEmitter } = require('events');
const { profile } = require('./fixtures/xray');
const { DEFAULT_STATE } = require('../src/main/store');
const { parseSubscription } = require('../src/main/subscription');

function harness() {
  const filename = path.resolve('src/main/main.js');
  const realRequire = createRequire(filename);
  const state = structuredClone(DEFAULT_STATE);
  const calls = [];
  const overrides = {};
  let nextPort = 29999;
  class FakeCore extends EventEmitter {
    constructor() { super(); this.running = false; this.logs = []; this.apiSecret = 'test'; }
    async start() { calls.push('sing:start'); this.running = true; }
    async stop() { calls.push('sing:stop'); this.running = false; }
    log() {}
  }
  class FakeXray extends FakeCore {
    async start(servers) {
      calls.push('xray:start');
      if (overrides.xrayStart) await overrides.xrayStart();
      this.running = true;
      return Object.fromEntries(servers.map((s, i) => [s.id, { port: 30000 + i, username: 'test', password: 'test' }]));
    }
    async stop() { calls.push('xray:stop'); this.running = false; }
  }
  const stubs = {
    electron: {
      app: { requestSingleInstanceLock: () => true, getAppPath: () => path.resolve('.'), getPath: () => path.resolve('core'),
        getVersion: () => 'test', on() {}, whenReady: () => new Promise(() => {}) },
      ipcMain: { handle() {} }, clipboard: { writeText() {} },
    },
    fs: { ...fs, existsSync: () => true },
    net: { createServer: () => ({ listen(port, host, cb) { cb(); }, address: () => ({ port: nextPort++ }), close(cb) { cb(); }, on() {} }) },
    './store': { Store: class { get() { return state; } save() {} flush() { calls.push('store:flush'); } update(fn) { fn(state); } } },
    './core': { Core: FakeCore }, './xray-core': { XrayCore: FakeXray },
    './awg-core': { AwgCore: FakeXray },
    './measurements': { icmpPing: async host => { calls.push('icmp:' + host); return 0; } },
    './net-utils': { ...realRequire('./net-utils'),
      ensureRuleSets: async () => ({ paths: {}, missing: [] }),
      fetchSubscription: async () => overrides.fetchSubscription ? overrides.fetchSubscription()
        : ({ ...parseSubscription(JSON.stringify(profile())), title: 'Example', usage: null }),
    },
    './system': { setSystemProxy: async enabled => calls.push('proxy:' + enabled) },
  };
  const context = vm.createContext({ require: name => stubs[name] || realRequire(name), process,
    setTimeout, clearTimeout, setInterval, clearInterval, Buffer, console, URL, structuredClone });
  vm.runInContext(fs.readFileSync(filename, 'utf8') + '\nthis.api = { handlers, publicState, core, xrayCore };', context, { filename });
  return { ...context.api, state, calls, overrides };
}

test('AWG ping checks a disconnected host and uses the specific running outbound in auto mode', async () => {
  const app = harness();
  app.state.servers = ['one', 'two'].map(id => ({
    id, identity: id, group: 'manual', name: id, host: 'example.test', engine: 'awg', protocol: 'amneziawg'
  }));
  app.state.selected = { kind: 'auto', group: 'all' };
  await app.handlers.ping('all');
  assert.deepEqual(app.calls.filter(c => c.startsWith('icmp:')), ['icmp:example.test']);
  assert.equal(app.state.servers[0].ping, 0);
  assert.equal(app.state.servers[0].pingKind, 'icmp');
  assert((await app.handlers.connect()).ok);
  app.core.delay = async tag => { assert.equal(tag, 'srv-1'); return 43; };
  await app.handlers.ping(null, 'two');
  assert.equal(app.state.servers[1].pingKind, 'tunnel');
  assert.equal(app.state.servers[1].ping, 43);
  await app.handlers.disconnect();
});

test('subscription refresh preserves selected IDs and hides all raw credentials from renderer', async () => {
  const app = harness();
  const added = await app.handlers.addSubscription('https://example.com/sub', 'Test');
  assert.equal(added.ok, true);
  assert.equal(app.state.servers.length, 4);
  const ids = app.state.servers.map(s => s.id);
  const selected = app.state.selected.id;
  const link = app.state.servers[0].link;
  assert.equal(app.handlers.setServerNote(ids[0], '  Германия  ').ok, true);
  assert.equal((await app.handlers.updateSubscription(added.id)).ok, true);
  assert.equal(app.publicState().servers[0].note, 'Германия');
  assert.equal(app.state.servers[0].link, link);
  app.handlers.setServerNote(ids[0], '');
  assert.equal(app.publicState().servers[0].note, undefined);
  assert.deepEqual(app.state.servers.map(s => s.id), ids);
  assert.equal(app.state.selected.id, selected);
  const publicServers = JSON.stringify(app.publicState().servers);
  for (const secret of ['test-password', '11111111-2222-3333-4444-555555555555', 'hysteriaSettings', 'realitySettings']) assert(!publicServers.includes(secret));
});

test('manual JSON import deduplicates by connection settings, including renamed profiles', () => {
  const app = harness();
  assert.equal(app.handlers.importText(JSON.stringify(profile())).added, 4);
  const renamed = profile(); renamed.remarks = 'Different name';
  assert.equal(app.handlers.importText(JSON.stringify(renamed)).added, 0);
});

test('disconnect during Xray startup prevents sing-box and system proxy from starting', async () => {
  const app = harness();
  app.handlers.importText(JSON.stringify(profile()));
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  app.overrides.xrayStart = () => new Promise(resolve => { release = resolve; entered(); });
  const connecting = app.handlers.connect();
  await started;
  const disconnecting = app.handlers.disconnect();
  release();
  const result = await connecting;
  await disconnecting;
  assert.equal(result.canceled, true);
  assert(!app.calls.includes('sing:start'));
  assert(!app.calls.includes('proxy:true'));
  assert.equal(app.core.running, false);
  assert.equal(app.xrayCore.running, false);
});

test('Xray starts before sing-box; normal disconnect stops both cores', async () => {
  const app = harness();
  app.handlers.importText(JSON.stringify(profile()));
  assert.equal((await app.handlers.connect()).ok, true);
  assert(app.calls.indexOf('xray:start') < app.calls.indexOf('sing:start'));
  assert(app.calls.indexOf('sing:start') < app.calls.indexOf('proxy:true'));
  await app.handlers.disconnect();
  assert.equal(app.state.proxyOwned, false);
  assert.equal(app.core.running, false);
  assert.equal(app.xrayCore.running, false);
});

test('clear all disconnects and persists an empty server list while preserving app and routing settings', async () => {
  const app = harness();
  await app.handlers.addSubscription('https://example.com/sub', 'Test');
  app.state.settings.language = 'en';
  app.state.routing.directDomains = 'example.org';
  const keep = structuredClone({ settings: app.state.settings, routing: app.state.routing, checks: app.state.checks });
  await app.handlers.connect();
  assert.equal((await app.handlers.clearConfigurations()).ok, true);
  assert.equal(app.state.servers.length, 0);
  assert.equal(app.state.subscriptions.length, 0);
  assert.equal(app.state.selected, null);
  assert.equal(app.state.proxyOwned, false);
  assert.equal(app.core.running, false);
  assert.equal(app.xrayCore.running, false);
  assert(app.calls.includes('store:flush'));
  assert.deepEqual({ settings: app.state.settings, routing: app.state.routing, checks: app.state.checks }, keep);
});

test('an in-flight subscription refresh cannot restore servers after clearing', async () => {
  const app = harness();
  const added = await app.handlers.addSubscription('https://example.com/sub', 'Test');
  let complete;
  app.overrides.fetchSubscription = () => new Promise(resolve => { complete = resolve; });
  const refreshing = app.handlers.updateSubscription(added.id);
  await app.handlers.clearConfigurations();
  complete({ ...parseSubscription(JSON.stringify(profile())), title: 'Example' });
  assert.equal((await refreshing).canceled, true);
  assert.equal(app.state.servers.length, 0);
  assert.equal(app.state.subscriptions.length, 0);
  assert.equal(app.state.selected, null);
});

test('clear all cancels a pending connection and prevents another start during cleanup', async () => {
  const app = harness();
  app.handlers.importText(JSON.stringify(profile()));
  let release;
  let entered;
  const started = new Promise(resolve => { entered = resolve; });
  app.overrides.xrayStart = () => new Promise(resolve => { release = resolve; entered(); });
  const connecting = app.handlers.connect();
  await started;
  const clearing = app.handlers.clearConfigurations();
  assert.equal((await app.handlers.connect()).ok, false);
  release();
  assert.equal((await connecting).canceled, true);
  assert.equal((await clearing).ok, true);
  assert.equal(app.state.servers.length, 0);
  assert(!app.calls.includes('proxy:true'));
  assert.equal(app.xrayCore.running, false);
});
