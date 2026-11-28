'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');

// bropines/awg-wireproxy v2.1.0, Windows AMD64 release.
async function main() {
  const url = 'https://api.github.com/repos/bropines/awg-wireproxy/releases/assets/625326157';
  const response = await fetch(url + '?t=' + Date.now(), { headers: { Accept: 'application/octet-stream' } });
  if (!response.ok) throw new Error('GitHub HTTP ' + response.status);
  const bytes = Buffer.from(await response.arrayBuffer());
  const digest = crypto.createHash('sha256').update(bytes).digest('hex');
  if (digest !== '6d86151aea7befce55ebb2a1b74e0ccaf553c4ae44f224a4e4ceb0c8362ebd40') throw new Error('AWG checksum mismatch');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karlik-awg-'));
  const dest = path.join(__dirname, '..', 'core');
  try {
    fs.writeFileSync(path.join(dir, 'release.zip'), bytes);
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'),
      ['-xf', 'release.zip', 'wireproxy.exe', 'LICENSE'], { cwd: dir, windowsHide: true });
    fs.mkdirSync(dest, { recursive: true });
    fs.copyFileSync(path.join(dir, 'LICENSE'), path.join(dest, 'awg-wireproxy-LICENSE.txt'));
    fs.copyFileSync(path.join(dir, 'wireproxy.exe'), path.join(dest, 'awg-wireproxy.exe'));
  } finally {
    for (const file of ['release.zip', 'wireproxy.exe', 'LICENSE']) fs.rmSync(path.join(dir, file), { force: true });
    fs.rmdirSync(dir);
  }
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
