'use strict';
const { t } = require('./lang');
// Runs the sing-box process and talks to its Clash API (traffic, delay tests).

const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');

class Core extends EventEmitter {
  constructor({ binary, workDir }) {
    super();
    this.binary = binary;
    this.workDir = workDir;
    this.proc = null;
    this.apiPort = 0;
    this.apiSecret = crypto.randomBytes(16).toString('hex');
    this.logs = [];
    this._trafficReq = null;
    this._stopping = false;
  }

  get running() { return Boolean(this.proc); }

  log(line) {
    const entry = { t: Date.now(), line };
    this.logs.push(entry);
    if (this.logs.length > 1000) this.logs.splice(0, this.logs.length - 1000);
    this.emit('log', entry);
  }

  async check(configPath) {
    return new Promise((resolve) => {
      const p = spawn(this.binary, ['check', '-c', configPath], { windowsHide: true });
      let err = '';
      p.stderr.on('data', (d) => { err += d; });
      p.stdout.on('data', (d) => { err += d; });
      p.on('close', (code) => resolve(code === 0 ? null : cleanError(err)));
      p.on('error', (e) => resolve(e.message));
    });
  }

  /** Write config, start sing-box and wait until its API answers. */
  async start(config) {
    if (this.proc) await this.stop();
    fs.mkdirSync(this.workDir, { recursive: true });
    const configPath = path.join(this.workDir, 'config.json');
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2));

    const checkErr = await this.check(configPath);
    if (checkErr) throw new Error(t('err.config', { e: checkErr }));

    this._stopping = false;
    const proc = spawn(this.binary, ['run', '-c', configPath, '-D', this.workDir, '--disable-color'], {
      windowsHide: true,
      cwd: this.workDir,
    });
    this.proc = proc;
    let tail = '';
    const onData = (d) => {
      const s = d.toString();
      tail = (tail + s).slice(-4000);
      for (const line of s.split(/\r?\n/)) if (line.trim()) this.log(line);
    };
    proc.stdout.on('data', onData);
    proc.stderr.on('data', onData);

    const exited = new Promise((resolve) => {
      proc.on('close', (code) => {
        if (this.proc === proc) this.proc = null;
        this._stopTraffic();
        this.log(`[sing-box exit ${code}]`);
        if (!this._stopping) this.emit('crash', cleanError(tail) || `exit ${code}`);
        resolve(code);
      });
      proc.on('error', (e) => { this.log(e.message); resolve(-1); });
    });

    // Wait for the API or an early exit.
    const deadline = Date.now() + 15000;
    while (Date.now() < deadline) {
      const ok = await this.api('GET', '/version').then(() => true, () => false);
      if (ok) {
        this._startTraffic();
        return;
      }
      const raced = await Promise.race([exited.then(() => 'exit'), sleep(250).then(() => 'wait')]);
      if (raced === 'exit') throw new Error(cleanError(tail) || t('err.coreExit'));
    }
    await this.stop();
    throw new Error(t('err.coreTimeout'));
  }

  async stop() {
    const proc = this.proc;
    if (!proc) return;
    this._stopping = true;
    this._stopTraffic();
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        // Force-kill the whole tree if it does not exit on its own.
        spawn('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true });
        resolve();
      }, 3000);
      proc.once('close', () => { clearTimeout(timer); resolve(); });
      proc.kill();
    });
    this.proc = null;
  }

  api(method, urlPath, body) {
    return new Promise((resolve, reject) => {
      const req = http.request({
        host: '127.0.0.1', port: this.apiPort, method, path: urlPath, timeout: 12000,
        headers: { Authorization: `Bearer ${this.apiSecret}`, 'Content-Type': 'application/json' },
      }, (res) => {
        let data = '';
        res.on('data', (d) => { data += d; });
        res.on('end', () => {
          if (res.statusCode >= 400) return reject(new Error(data || `HTTP ${res.statusCode}`));
          try { resolve(data ? JSON.parse(data) : {}); } catch { resolve(data); }
        });
      });
      req.on('timeout', () => req.destroy(new Error('timeout')));
      req.on('error', reject);
      if (body) req.write(JSON.stringify(body));
      req.end();
    });
  }

  /** Real delay through the given outbound, in ms (-1 on failure). */
  async delay(tag) {
    try {
      const r = await this.api('GET', `/proxies/${encodeURIComponent(tag)}/delay?timeout=6000&url=${encodeURIComponent('https://www.gstatic.com/generate_204')}`);
      return r.delay || -1;
    } catch { return -1; }
  }

  async proxyInfo(tag) {
    try { return await this.api('GET', `/proxies/${encodeURIComponent(tag)}`); } catch { return null; }
  }

  _startTraffic() {
    this._stopTraffic();
    const req = http.get({
      host: '127.0.0.1', port: this.apiPort, path: '/traffic',
      headers: { Authorization: `Bearer ${this.apiSecret}` },
    }, (res) => {
      let buf = '';
      res.on('data', (d) => {
        buf += d;
        let i;
        while ((i = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, i);
          buf = buf.slice(i + 1);
          try { this.emit('traffic', JSON.parse(line)); } catch { /* partial */ }
        }
      });
    });
    req.on('error', () => {});
    this._trafficReq = req;
  }

  _stopTraffic() {
    if (this._trafficReq) { this._trafficReq.destroy(); this._trafficReq = null; }
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

function cleanError(text) {
  const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const fatal = lines.filter((l) => /FATAL|ERROR|error/i.test(l));
  const pick = (fatal.length ? fatal : lines).slice(-2).join(' ');
  return pick.replace(/^[+-]\d{4}\s+\S+\s+\S+\s+/, '').replace(/\x1b\[[0-9;]*m/g, '').slice(0, 500);
}

module.exports = { Core };
