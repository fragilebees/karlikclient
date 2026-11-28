'use strict';
const { execFile } = require('node:child_process');
const https = require('node:https');
const { performance } = require('node:perf_hooks');

const SPEED_HOST = 'speed.cloudflare.com';
const SAMPLE_BYTES = 8 * 1024 * 1024;

function icmpPing(host) {
  // Pass the hostname as data. Numeric .NET results are independent of the OS language.
  const script = "$p = New-Object Net.NetworkInformation.Ping; try { $r = $p.Send($env:KARLIK_PING_HOST, 2500); if ($r.Status -eq 'Success') { $r.RoundtripTime } } finally { $p.Dispose() }";
  return new Promise(resolve => {
    execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true, timeout: 5000, env: { ...process.env, KARLIK_PING_HOST: host }
    }, (error, stdout) => {
      const value = stdout.trim();
      resolve(!error && /^\d+$/.test(value) ? Number(value) : -1);
    });
  });
}

function downloadSpeed(port, signal) {
  return new Promise((resolve, reject) => {
    let bytes = 0, started, sampleTimer;
    const req = https.get({
      hostname: '127.0.0.1', port, servername: SPEED_HOST, agent: false, signal,
      headers: { Host: SPEED_HOST, 'Accept-Encoding': 'identity' },
      path: '/__down?bytes=' + SAMPLE_BYTES
    }, res => {
      if (res.statusCode !== 200 || Number(res.headers['content-length']) > SAMPLE_BYTES) {
        return req.destroy(new Error('err.speedFailed'));
      }
      started = performance.now();
      sampleTimer = setTimeout(finish, 5000);
      res.on('data', chunk => {
        bytes += chunk.length;
        if (bytes >= SAMPLE_BYTES) finish();
      });
      res.once('end', finish);
      res.once('error', reject);
    });
    function finish() {
      const elapsed = performance.now() - started;
      if (bytes > 0 && elapsed > 0) resolve(Math.min(bytes, SAMPLE_BYTES) * 8 / (elapsed * 1000));
      else reject(new Error('err.speedFailed'));
      req.destroy();
    }
    const timeout = setTimeout(() => req.destroy(new Error('err.speedFailed')), 12000);
    req.once('error', reject);
    req.once('close', () => { clearTimeout(timeout); clearTimeout(sampleTimer); });
  });
}
module.exports = { icmpPing, downloadSpeed, SPEED_HOST };
