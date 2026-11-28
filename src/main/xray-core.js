'use strict';
const { EventEmitter } = require('events');
const { spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const net = require('net');
const { t } = require('./lang');
const { buildXrayConfigs } = require('./xray-config');

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function checkConfig(binary, file) {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, ['run', '-test', '-config', file], { windowsHide: true });
    let output = '';
    const timer = setTimeout(() => { child.kill(); reject(new Error(t('err.timeout'))); }, 15000);
    const collect = data => { output = (output + data).slice(-4000); };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.once('error', e => { clearTimeout(timer); reject(e); });
    child.once('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(t('err.config', { e: output.trim().slice(-1000) })));
    });
  });
}

function socksReady(port) {
  return new Promise(resolve => {
    const socket = net.connect({ host: '127.0.0.1', port });
    let done = false;
    let data = Buffer.alloc(0);
    const finish = ok => { if (done) return; done = true; socket.destroy(); resolve(ok); };
    socket.setTimeout(500);
    socket.on('connect', () => socket.write(Buffer.from([5, 1, 2])));
    socket.on('data', chunk => { data = Buffer.concat([data, chunk]); if (data.length >= 2) finish(data[0] === 5 && data[1] === 2); });
    socket.on('error', () => finish(false));
    socket.on('timeout', () => finish(false));
    socket.on('close', () => finish(false));
  });
}

class XrayCore extends EventEmitter {
  constructor({ binary, workDir }) {
    super();
    this.binary = binary;
    this.workDir = workDir;
    this.processes = [];
    this.files = [];
    this.ready = false;
    this.stopping = null;
    this.balancerTargets = new Map();
  }

  get running() { return this.processes.some(p => !p.closed); }

  async start(servers, { logLevel = 'warn', excludedPorts = [] } = {}) {
    await this.stop();
    const members = servers.filter(s => s.engine === 'xray');
    if (!members.length) return {};
    if (!fs.existsSync(this.binary)) throw new Error(t('err.noXray'));
    fs.mkdirSync(this.workDir, { recursive: true });
    const reservations = [];
    const endpoints = {};
    const release = () => Promise.all(reservations.splice(0).map(s => new Promise(resolve => s.close(resolve))));
    const reserve = async () => {
        let listener;
        do {
          listener = net.createServer();
          await new Promise((resolve, reject) => {
            listener.once('error', reject);
            listener.listen(0, '127.0.0.1', resolve);
          });
          if (!excludedPorts.includes(listener.address().port)) break;
          await new Promise(resolve => listener.close(resolve));
        } while (true);
        reservations.push(listener);
        return listener.address().port;
    };
    try {
      for (const member of members) {
        endpoints[member.id] = { port: await reserve(), username: 'karlik', password: crypto.randomBytes(24).toString('hex') };
      }
      const configs = buildXrayConfigs(members, endpoints, logLevel);
      for (const [index, member] of members.entries()) {
        if (!member.xray.balancer) continue;
        const prefix = `karlik-${index}-`;
        this.balancerTargets.set(member.id, { inbound: prefix + 'in', selected: null,
          outbounds: new Map(member.xray.outbounds.map(o => [prefix + o.tag, o])) });
      }
      for (const [i, config] of configs.entries()) {
        const file = path.join(this.workDir, `xray-${i}.json`);
        this.files.push(file);
        fs.writeFileSync(file, JSON.stringify(config));
        await checkConfig(this.binary, file);
      }
      await release();
      for (const file of this.files) {
        const proc = spawn(this.binary, ['run', '-config', file], { windowsHide: true, cwd: this.workDir });
        const record = { proc, closed: false, error: '', tail: '', stdout: '', stderr: '' };
        this.processes.push(record);
        const log = (data, stream) => {
          record.tail = (record.tail + data).slice(-2000);
          const lines = (record[stream] + data).split(/\r?\n/);
          record[stream] = lines.pop().slice(-16000);
          for (const line of lines) if (line.trim()) {
            this.observeSelection(line);
            this.emit('log', `[Xray] ${line}`);
          }
        };
        proc.stdout.on('data', data => log(data, 'stdout'));
        proc.stderr.on('data', data => log(data, 'stderr'));
        proc.on('error', e => { record.error = e.message; });
        proc.on('close', code => {
          record.closed = true;
          record.error ||= record.tail.trim().slice(-700) || `Xray exit ${code}`;
          if (this.ready && !this.stopping) { this.ready = false; this.emit('crash', record.error); }
        });
      }
      const pending = new Set(Object.values(endpoints).map(e => e.port));
      const deadline = Date.now() + 15000;
      while (pending.size && Date.now() < deadline) {
        const failed = this.processes.find(p => p.closed || p.error);
        if (failed) throw new Error(failed.error || t('err.coreExit'));
        await Promise.all([...pending].map(async port => { if (await socksReady(port)) pending.delete(port); }));
        if (pending.size) await sleep(100);
      }
      if (pending.size) throw new Error(t('err.coreTimeout'));
      const failed = this.processes.find(p => p.closed || p.error);
      if (failed) throw new Error(failed.error || t('err.coreExit'));
      this.ready = true;
      return endpoints;
    } catch (e) {
      await release();
      await this.stop();
      throw e;
    }
  }

  /** Access events identify the actual outbound of a connection. The balancer
   * info API only reports candidates and must not be presented as live usage. */
  observeSelection(line) {
    const match = /\baccepted\b.*\[(karlik-\d+-in) -> (karlik-\d+-[^\]]+)\]/.exec(line);
    if (!match) return;
    for (const [id, target] of this.balancerTargets) {
      if (target.inbound === match[1] && target.outbounds.has(match[2]) && target.selected !== match[2]) {
        target.selected = match[2];
        this.emit('selection', id);
      }
    }
  }

  async selectedOutbounds(serverId) {
    const target = this.balancerTargets.get(serverId);
    if (!this.ready || !target) return [];
    const selected = target.outbounds.get(target.selected);
    return selected ? [selected] : [];
  }

  async stop() {
    if (this.stopping) return this.stopping;
    this.ready = false;
    this.balancerTargets.clear();
    this.stopping = (async () => {
      await Promise.all(this.processes.splice(0).map(record => new Promise(resolve => {
        const proc = record.proc;
        if (record.closed || !proc.pid) return resolve();
        const timer = setTimeout(() => {
          const killer = spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true });
          killer.on('error', resolve);
          killer.on('close', resolve);
        }, 3000);
        proc.once('close', () => { clearTimeout(timer); resolve(); });
        proc.kill();
      })));
      for (const file of this.files.splice(0)) {
        try { fs.unlinkSync(file); } catch (e) { if (e.code !== 'ENOENT') this.emit('log', `[Xray] ${e.message}`); }
      }
    })();
    try { await this.stopping; } finally { this.stopping = null; }
  }
}

module.exports = { XrayCore, checkConfig, socksReady };
