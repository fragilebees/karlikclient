// Downloads the sing-box core for Windows x64 into ./core.
// Usage: node scripts/fetch-core.js [version]   (default: the version below)
'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');
const { execFileSync } = require('child_process');

const VERSION = process.argv[2] || '1.14.4';
const NAME = `sing-box-${VERSION}-windows-amd64`;
const CORE = path.join(__dirname, '..', 'core');

async function main() {
  // The API asset URL works where direct release links sometimes time out.
  const rel = await (await fetch(`https://api.github.com/repos/SagerNet/sing-box/releases/tags/v${VERSION}`)).json();
  const asset = (rel.assets || []).find((a) => a.name === `${NAME}.zip`);
  if (!asset) throw new Error(`Release asset ${NAME}.zip not found`);
  console.log(`Downloading ${asset.name} (${(asset.size / 1048576).toFixed(1)} MB)…`);
  const res = await fetch(asset.url, { headers: { Accept: 'application/octet-stream' } });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sing-box-'));
  const zip = path.join(tmp, 'core.zip');
  fs.writeFileSync(zip, Buffer.from(await res.arrayBuffer()));
  // Windows' own tar (bsdtar) extracts zip; a GNU tar from Git may be first on PATH.
  const tar = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe');
  execFileSync(fs.existsSync(tar) ? tar : 'tar', ['-xf', zip, '-C', tmp]);
  fs.mkdirSync(CORE, { recursive: true });
  for (const f of fs.readdirSync(path.join(tmp, NAME))) {
    if (/\.(exe|dll)$/i.test(f)) fs.copyFileSync(path.join(tmp, NAME, f), path.join(CORE, f));
  }
  fs.rmSync(tmp, { recursive: true, force: true });
  console.log(`sing-box ${VERSION} installed to ${CORE}`);
}

main().catch((e) => { console.error(e.message); process.exit(1); });
