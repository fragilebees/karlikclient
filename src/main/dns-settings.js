'use strict';
const { isIP } = require('node:net');

const DEFAULT_REMOTE = { type: 'https', url: 'https://cloudflare-dns.com/dns-query', ip: '1.1.1.1' };
const DEFAULT_LOCAL = { type: 'system' };

function legacyRemote(ip) {
  if (typeof ip !== 'string' || !isIP(ip)) return { ...DEFAULT_REMOTE };
  const host = isIP(ip) === 6 ? '[' + ip + ']' : ip;
  return { type: 'https', url: 'https://' + host + '/dns-query', ip };
}

function normalizeDns(input, local) {
  if (local && input?.type === 'system') return { type: 'system' };
  if (!['udp', 'https'].includes(input?.type)) throw new Error('dns.badType');
  const ip = typeof input.ip === 'string' && input.ip.trim();
  if (!ip || !isIP(ip) || ip.includes('%')) throw new Error('dns.badIp');
  if (input.type === 'udp') return { type: 'udp', ip };
  let url;
  try { url = new URL(input.url); } catch { throw new Error('dns.badUrl'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.port === '0') {
    throw new Error('dns.badUrl');
  }
  return { type: 'https', ip, url: url.href };
}

function dnsTransport(input, local) {
  const profile = normalizeDns(input, local);
  const tag = local ? 'dns-local' : 'dns-remote';
  if (profile.type === 'system') return { type: 'local', tag };
  const transport = { type: profile.type, tag, server: profile.ip };
  if (!local) transport.detour = 'proxy';
  if (profile.type === 'https') {
    const url = new URL(profile.url);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    transport.path = url.pathname;
    if (url.port) transport.server_port = Number(url.port);
    transport.tls = { enabled: true, server_name: hostname };
  }
  return transport;
}
module.exports = { DEFAULT_REMOTE, DEFAULT_LOCAL, legacyRemote, normalizeDns, dnsTransport };
