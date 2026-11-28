'use strict';
// Tiny JSON-file store for the whole app state.

const fs = require('fs');
const path = require('path');
const { annotateCountries } = require('./server-metadata');
const { DEFAULT_REMOTE, DEFAULT_LOCAL, legacyRemote } = require('./dns-settings');

const DEFAULT_STATE = {
  servers: [],
  subscriptions: [],
  selected: null,
  settings: {
    language: 'auto', // 'auto' | 'ru' | 'en'
    mode: 'proxy', // 'proxy' (system proxy) | 'tun' (all traffic)
    mixedPort: 2080,
    dnsRemote: DEFAULT_REMOTE,
    dnsLocal: DEFAULT_LOCAL,
    ipv6: false,
    tunStack: 'mixed',
    logLevel: 'warn',
    autoConnect: false,
    launchAtLogin: false,
    closeToTray: true,
    subUpdateHours: 12,
  },
  routing: {
    preset: 'global', // 'global' (all via VPN) | 'direct' (only listed via VPN)
    ruDirect: false, // in 'global': Russian sites bypass the VPN
    blockAds: false,
    directDomains: '',
    proxyDomains: '',
    directProcesses: '',
    proxyProcesses: '',
    // Picked rule sets (geosite-*/geoip-*) per list.
    sets: { proxy: [], direct: [] },
  },
  // Sites for the availability panel on the home screen.
  checks: [
    { id: 'chk-youtube', url: 'https://www.youtube.com/' },
    { id: 'chk-telegram', url: 'https://telegram.org/' },
    { id: 'chk-chatgpt', url: 'https://chatgpt.com/' },
  ],
  // Set while we own the Windows proxy setting, so a crash can be cleaned up.
  proxyOwned: false,
};

class Store {
  constructor(dir) {
    this.file = path.join(dir, 'state.json');
    this.state = structuredClone(DEFAULT_STATE);
    try {
      const raw = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      this.state = {
        ...this.state,
        ...raw,
        settings: { ...DEFAULT_STATE.settings, ...(raw.settings || {}) },
        routing: { ...structuredClone(DEFAULT_STATE.routing), ...(raw.routing || {}) },
      };
      if (!raw.settings?.dnsRemote && raw.settings?.dnsServer) {
        this.state.settings.dnsRemote = legacyRemote(raw.settings.dnsServer);
      }
      delete this.state.settings.dnsServer;
      // v0.1 had a separate "ru-direct" preset; it is now a switch inside "global".
      if (this.state.routing.preset === 'ru-direct') {
        this.state.routing.preset = 'global';
        this.state.routing.ruDirect = true;
      }
      // v0.2 had a "block" list; it was removed (ad blocking stays a switch).
      delete this.state.routing.blockDomains;
      if (this.state.routing.sets) delete this.state.routing.sets.block;
    } catch { /* first run or broken file */ }
    annotateCountries(this.state.servers);
    this._timer = null;
  }

  get() { return this.state; }

  update(fn) {
    fn(this.state);
    this.save();
    return this.state;
  }

  save() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.flush(), 200);
  }

  flush() {
    clearTimeout(this._timer);
    const tmp = `${this.file}.tmp`;
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

module.exports = { Store, DEFAULT_STATE };
