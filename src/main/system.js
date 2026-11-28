'use strict';
const { t } = require('./lang');
// Windows-specific helpers: system proxy, admin check, elevated relaunch.

const { execFile, spawn } = require('child_process');

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true }, (err, stdout, stderr) => {
      resolve({ code: err ? (err.code || 1) : 0, stdout, stderr });
    });
  });
}

// Writes the WinINet proxy settings and notifies running programs so the change
// takes effect immediately (plain registry edits are only seen after restart).
const PS_TEMPLATE = (enable, server) => `
$ErrorActionPreference = 'Stop'
$k = 'HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Internet Settings'
${enable
    ? `Set-ItemProperty -Path $k -Name ProxyEnable -Value 1 -Type DWord
Set-ItemProperty -Path $k -Name ProxyServer -Value '${server}'
Set-ItemProperty -Path $k -Name ProxyOverride -Value 'localhost;127.*;10.*;${Array.from({ length: 16 }, (_, i) => `172.${16 + i}.*`).join(';')};192.168.*;<local>'`
    : 'Set-ItemProperty -Path $k -Name ProxyEnable -Value 0 -Type DWord'}
$sig = '[DllImport("wininet.dll", SetLastError=true)] public static extern bool InternetSetOption(System.IntPtr h, int o, System.IntPtr b, int l);'
$t = Add-Type -MemberDefinition $sig -Name WinInet -Namespace KarlikClient -PassThru
[void]$t::InternetSetOption([System.IntPtr]::Zero, 39, [System.IntPtr]::Zero, 0)
[void]$t::InternetSetOption([System.IntPtr]::Zero, 37, [System.IntPtr]::Zero, 0)
`;

async function setSystemProxy(enable, port) {
  const script = PS_TEMPLATE(enable, `127.0.0.1:${port}`);
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script]);
  if (r.code !== 0) throw new Error(t(enable ? 'err.proxyOn' : 'err.proxyOff', { e: r.stderr.trim() }));
}

async function isAdmin() {
  const r = await run('net.exe', ['session']);
  return r.code === 0;
}

/** Start a new copy of this app with admin rights. Resolves true if UAC was accepted. */
async function relaunchAsAdmin(exe, args) {
  const quote = (s) => `'${String(s).replace(/'/g, "''")}'`;
  const argList = args.length ? `-ArgumentList ${args.map((a) => quote(`"${a}"`)).join(',')}` : '';
  const r = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
    `Start-Process -FilePath ${quote(exe)} ${argList} -Verb RunAs`]);
  return r.code === 0;
}

module.exports = { setSystemProxy, isAdmin, relaunchAsAdmin, spawn };
