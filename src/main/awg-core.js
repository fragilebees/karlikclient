'use strict';
const { EventEmitter } = require('node:events');
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { socksReady } = require('./xray-core');

class AwgCore extends EventEmitter {
  constructor(binary, dir) {
    super();
    this.binary = binary;
    this.dir = dir;
    this.children = new Set();
  }

  async start(servers, freePort, excluded) {
    const endpoints = {};
    try {
      for (const server of servers.filter(s => s.engine === 'awg')) {
        if (!fs.existsSync(this.binary)) throw new Error('err.noAwg');
        let port;
        do { port = await freePort(); } while (excluded.includes(port));
        const password = crypto.randomBytes(24).toString('hex');
        fs.mkdirSync(this.dir, { recursive: true });
        const file = path.join(this.dir, crypto.randomUUID() + '.conf');
        const socks = '[Socks5]\nBindAddress = 127.0.0.1:' + port +
          '\nUsername = karlik\nPassword = ' + password + '\n';
        try {
          fs.writeFileSync(file, server.link + '\n' + socks, { flag: 'wx', mode: 0o600 });
          const child = spawn(this.binary, ['-s', '-c', file], { stdio: 'ignore', windowsHide: true });
          const record = { child, ready: false };
          this.children.add(record);
          child.once('error', () => {});
          record.exit = new Promise(resolve => child.once('close', () => {
            this.children.delete(record);
            resolve();
            if (record.ready) this.emit('crash');
          }));
          const deadline = Date.now() + 10000;
          while (true) {
            if (!this.children.has(record) || Date.now() >= deadline) throw new Error('err.awgStart');
            if (await socksReady(port) && this.children.has(record)) break;
            await Promise.race([record.exit, new Promise(r => setTimeout(r, 80))]);
          }
          record.ready = true;
          endpoints[server.id] = { port, username: 'karlik', password };
        } finally { fs.rmSync(file, { force: true }); }
      }
      return endpoints;
    } catch (e) { await this.stop(); throw e; }
  }

  async stop() {
    const records = [...this.children];
    for (const record of records) {
      record.ready = false;
      record.child.kill();
    }
    await Promise.all(records.map(r => r.exit));
  }
}
module.exports = { AwgCore };
