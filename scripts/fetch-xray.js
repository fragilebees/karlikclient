'use strict';
// Install the official Windows x64 Xray release; no geodata is needed because
// karlik client, not the subscription's routing rules, decides which traffic is proxied.
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const VERSION = process.argv[2] || '26.11.9';
async function main() {
  const release = await fetch(`https://api.github.com/repos/XTLS/Xray-core/releases/tags/v${VERSION}`);
  if (!release.ok) throw new Error(`Release: HTTP ${release.status}`);
  const asset = (await release.json()).assets.find(a => a.name === 'Xray-windows-64.zip');
  if (!asset || !/^sha256:[a-f0-9]{64}$/.test(asset.digest || '')) throw new Error('Missing release asset or SHA-256 digest');
  const response = await fetch(asset.url, { headers: { Accept: 'application/octet-stream' } });
  if (!response.ok) throw new Error(`Download: HTTP ${response.status}`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (`sha256:${crypto.createHash('sha256').update(bytes).digest('hex')}` !== asset.digest) throw new Error('Xray download checksum mismatch');
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'karlik-xray-'));
  const zip = path.join(temp, 'xray.zip');
  fs.writeFileSync(zip, bytes);
  try {
    const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
    execFileSync(tar, ['-xf', zip, '-C', temp, 'xray.exe'], { windowsHide: true });
    const dest = path.join(__dirname, '..', 'core');
    fs.mkdirSync(dest, { recursive: true });
    fs.copyFileSync(path.join(temp, 'xray.exe'), path.join(dest, 'xray.exe'));
    console.log(`Xray ${VERSION} installed (SHA-256 verified).`);
  } finally {
    // Only the two known files created by this invocation are removed.
    for (const file of [zip, path.join(temp, 'xray.exe')]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(temp);
  }
}
main().catch(e => { console.error(e.message); process.exitCode = 1; });
