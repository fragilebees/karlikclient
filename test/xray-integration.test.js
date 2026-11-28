'use strict';
// Real local cores, synthetic credentials, no external servers or system proxy.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const net = require('net');
const http = require('http');
const tls = require('tls');
const dgram = require('dgram');
const { spawn, spawnSync } = require('child_process');
const { once } = require('events');
const { profile, UUID } = require('./fixtures/xray');
const { parseSubscription } = require('../src/main/subscription');
const { XrayCore } = require('../src/main/xray-core');
const { Core } = require('../src/main/core');
const { buildConfig } = require('../src/main/config');

const xrayBinary = path.resolve('core/xray.exe');
const singBinary = path.resolve('core/sing-box.exe');
const available = process.platform === 'win32' && fs.existsSync(xrayBinary) && fs.existsSync(singBinary);

async function freePort() {
  const s = net.createServer(); s.listen(0, '127.0.0.1'); await once(s, 'listening');
  const port = s.address().port; await new Promise(resolve => s.close(resolve)); return port;
}
function read(socket, count) {
  return new Promise((resolve, reject) => {
    const cleanup = () => { socket.off('readable', ready); socket.off('error', fail); socket.off('close', closed); };
    const fail = e => { cleanup(); reject(e); };
    const closed = () => fail(new Error('SOCKS connection closed early'));
    const ready = () => { const data = socket.read(count); if (data) { cleanup(); resolve(data); } };
    socket.on('readable', ready); socket.once('error', fail); socket.once('close', closed); ready();
  });
}
async function socks(port, targetPort, command = 1) {
  const socket = net.connect(port, '127.0.0.1');
  socket.setTimeout(8000, () => socket.destroy(new Error('Local SOCKS timeout')));
  socket.on('error', () => {});
  await once(socket, 'connect');
  socket.write(Buffer.from([5, 1, 0])); assert.deepEqual(await read(socket, 2), Buffer.from([5, 0]));
  socket.write(Buffer.from([5, command, 0, 1, 127, 0, 0, 1, targetPort >> 8, targetPort & 255]));
  const response = await read(socket, 10);
  assert.equal(response[1], 0, 'SOCKS command succeeds');
  return { socket, response };
}
async function request(port, targetPort) {
  const { socket } = await socks(port, targetPort);
  try {
    const result = new Promise((resolve, reject) => {
      let body = ''; socket.on('data', d => { body += d; }); socket.on('end', () => resolve(body)); socket.once('error', reject);
    });
    socket.write('GET / HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n');
    socket.resume();
    return await result;
  } finally { socket.destroy(); }
}
async function udpRequest(port, targetPort) {
  const { socket, response } = await socks(port, 0, 3);
  const udp = dgram.createSocket('udp4');
  udp.bind(0, '127.0.0.1'); await once(udp, 'listening');
  let timer;
  try {
    const result = new Promise((resolve, reject) => {
      timer = setTimeout(() => reject(new Error('UDP bridge timed out')), 8000);
      udp.once('message', resolve); udp.once('error', reject);
    });
    const payload = Buffer.concat([Buffer.from([0, 0, 0, 1, 127, 0, 0, 1, targetPort >> 8, targetPort & 255]), Buffer.from('udp-echo')]);
    udp.send(payload, response.readUInt16BE(8), '127.0.0.1');
    assert.equal((await result).subarray(10).toString(), 'udp-echo');
  } finally { clearTimeout(timer); udp.close(); socket.destroy(); }
}

test('local Xray bridges carry TCP and UDP for VLESS, XHTTP, Hysteria2 and a balancer', { skip: !available, timeout: 60000 }, async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karlik-core-test-'));
  const files = [];
  const write = (name, data) => { const f = path.join(dir, name); files.push(f); fs.writeFileSync(f, JSON.stringify(data)); return f; };
  const echo = http.createServer((req, res) => { res.end('karlik-local-ok'); });
  const udp = dgram.createSocket('udp4');
  let realityTarget;
  const targetSockets = new Set();
  udp.on('message', (data, remote) => udp.send(data, remote.port, remote.address));
  let server;
  let serverExited;
  let serverLogs = '';
  const bridge = new XrayCore({ binary: xrayBinary, workDir: path.join(dir, 'bridge') });
  const core = new Core({ binary: singBinary, workDir: path.join(dir, 'sing') });
  const bridgeLogs = [];
  bridge.on('log', line => bridgeLogs.push(line));
  try {
    echo.listen(0, '127.0.0.1'); await once(echo, 'listening');
    udp.bind(0, '127.0.0.1'); await once(udp, 'listening');
    const certOutput = spawnSync(singBinary, ['generate', 'tls-keypair', 'localhost'], { encoding: 'utf8', windowsHide: true });
    assert.equal(certOutput.status, 0);
    const certificate = certOutput.stdout.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/)[0].split(/\r?\n/);
    const key = certOutput.stdout.match(/-----BEGIN (?:EC |RSA |)PRIVATE KEY-----[\s\S]*?-----END (?:EC |RSA |)PRIVATE KEY-----/)[0].split(/\r?\n/);
    realityTarget = tls.createServer({ cert: certificate.join('\n'), key: key.join('\n'), minVersion: 'TLSv1.3', ALPNProtocols: ['h2', 'http/1.1'] });
    realityTarget.on('connection', s => { targetSockets.add(s); s.on('close', () => targetSockets.delete(s)); });
    realityTarget.listen(0, '127.0.0.1'); await once(realityTarget, 'listening');
    const realityKeys = spawnSync(singBinary, ['generate', 'reality-keypair'], { encoding: 'utf8', windowsHide: true });
    assert.equal(realityKeys.status, 0);
    const privateKey = /PrivateKey:\s*(\S+)/.exec(realityKeys.stdout)[1];
    const publicKey = /PublicKey:\s*(\S+)/.exec(realityKeys.stdout)[1];
    const ports = [await freePort(), await freePort(), await freePort()];
    assert.equal(new Set(ports).size, 3);
    const fixture = profile();
    fixture.outbounds = fixture.outbounds.slice(0, 3);
    for (const [i, out] of fixture.outbounds.entries()) {
      const ep = out.protocol === 'vless' ? out.settings.vnext[0] : out.settings;
      ep.address = '127.0.0.1'; ep.port = ports[i];
      if (out.protocol === 'vless') ep.users[0].flow = '';
      out.streamSettings.security = 'tls';
      delete out.streamSettings.realitySettings;
      // Trust only this generated test certificate; do not disable verification.
      out.streamSettings.tlsSettings = { serverName: 'localhost', certificates: [{ usage: 'verify', certificate }] };
      out.mux.enabled = false;
      if (i === 1) out.streamSettings.xhttpSettings.host = 'localhost';
    }
    fixture.outbounds[0].streamSettings.security = 'reality';
    delete fixture.outbounds[0].streamSettings.tlsSettings;
    fixture.outbounds[0].streamSettings.realitySettings = { serverName: 'localhost', fingerprint: 'chrome', publicKey, shortId: 'abcd' };
    fixture.burstObservatory.pingConfig = { destination: `http://127.0.0.1:${echo.address().port}/`, connectivity: `http://127.0.0.1:${echo.address().port}/`, interval: '30s', sampling: 1, timeout: '2s' };
    const inbounds = fixture.outbounds.map((out, i) => ({
      tag: `in-${i}`, listen: '127.0.0.1', port: ports[i], protocol: out.protocol,
      settings: out.protocol === 'vless' ? { clients: [{ id: UUID }], decryption: 'none' } : { version: 2 },
      streamSettings: { ...structuredClone(out.streamSettings), tlsSettings: { certificates: [{ certificate, key }] } },
    }));
    delete inbounds[0].streamSettings.tlsSettings;
    inbounds[0].streamSettings.realitySettings = { target: `127.0.0.1:${realityTarget.address().port}`, serverNames: ['localhost'], privateKey, shortIds: ['abcd'] };
    const serverFile = write('server.json', { log: { loglevel: 'warning' }, inbounds, outbounds: [{ protocol: 'freedom', tag: 'direct',
      settings: { finalRules: [{ action: 'allow', ip: ['127.0.0.1'], port: `${echo.address().port},${udp.address().port}` }] } }] });
    const checked = spawnSync(xrayBinary, ['run', '-test', '-config', serverFile], { encoding: 'utf8', windowsHide: true });
    assert.equal(checked.status, 0, checked.stdout + checked.stderr);
    server = spawn(xrayBinary, ['run', '-config', serverFile], { windowsHide: true });
    serverExited = once(server, 'close');
    server.stdout.on('data', d => { serverLogs += d; }); server.stderr.on('data', d => { serverLogs += d; });
    for (let i = 0; i < 40; i++) {
      const ready = await new Promise(resolve => {
        const s = net.connect(ports[0], '127.0.0.1');
        s.on('connect', () => { s.destroy(); resolve(true); }); s.on('error', () => resolve(false));
      });
      if (ready) break;
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    const servers = parseSubscription(JSON.stringify(fixture)).servers;
    assert.equal(servers.length, 4);
    const endpoints = await bridge.start(servers);
    assert.equal(bridge.processes.length, 1);
    for (const member of servers) {
      await t.test(member.protocol + ':' + member.type, async () => {
        core.apiPort = await freePort();
        const mixedPort = await freePort();
        const config = buildConfig({ servers, selected: { kind: 'server', id: member.id }, settings: { mode: 'proxy', mixedPort }, routing: { preset: 'global' } },
          { apiPort: core.apiPort, apiSecret: core.apiSecret, xrayEndpoints: endpoints });
        // Route test destinations through the bridge, bypassing the normal LAN exception.
        config.route.rules = [{ inbound: ['mixed-in'], outbound: 'proxy' }];
        await core.start(config);
        try {
          assert.match(await request(mixedPort, echo.address().port), /karlik-local-ok/);
          await udpRequest(mixedPort, udp.address().port);
          if (member.protocol === 'xray-group') {
            const selected = await bridge.selectedOutbounds(member.id);
            assert.equal(selected.length, 1, 'Xray access events report the actual last outbound');
            assert(member.xray.outbounds.some(o => o.tag === selected[0].tag));
          }
        } catch (e) {
          e.message += '\n' + [...core.logs.map(l => l.line), ...bridgeLogs, serverLogs].slice(-20).join('\n');
          throw e;
        } finally { await core.stop(); }
      });
    }
    const crashed = once(bridge, 'crash');
    bridge.processes[0].proc.kill();
    await crashed;
    await bridge.stop();
    assert.equal(bridge.running, false);
    assert.deepEqual(fs.readdirSync(path.join(dir, 'bridge')), []);
  } finally {
    await core.stop(); await bridge.stop();
    if (server && server.exitCode === null && server.signalCode === null) { server.kill(); await serverExited; }
    echo.closeAllConnections(); await new Promise(resolve => echo.close(resolve)); udp.close();
    for (const socket of targetSockets) socket.destroy();
    if (realityTarget) await new Promise(resolve => realityTarget.close(resolve));
    for (const f of files) fs.unlinkSync(f);
    for (const subdir of ['sing', 'bridge']) {
      const target = path.join(dir, subdir);
      if (fs.existsSync(target)) {
        for (const name of fs.readdirSync(target)) fs.unlinkSync(path.join(target, name));
        fs.rmdirSync(target);
      }
    }
    fs.rmdirSync(dir);
  }
});

test('Xray startup failure leaves no processes or credential files', { skip: !available, timeout: 20000 }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karlik-failed-test-'));
  const bridge = new XrayCore({ binary: xrayBinary, workDir: dir });
  const server = parseSubscription(JSON.stringify(profile())).servers[1];
  server.xray.outbounds[0].streamSettings.network = 'invalid-test-transport';
  try {
    await assert.rejects(bridge.start([server]));
    assert.equal(bridge.running, false);
    assert.deepEqual(fs.readdirSync(dir), []);
  } finally { await bridge.stop(); fs.rmdirSync(dir); }
});
