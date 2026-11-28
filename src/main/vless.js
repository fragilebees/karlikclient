'use strict';
// Parsing vless:// links into a neutral server object and converting that
// object to a sing-box outbound.

const crypto = require('crypto');
const net = require('net');

const SUPPORTED_TRANSPORTS = new Set(['tcp', 'ws', 'grpc', 'http', 'h2', 'httpupgrade', 'quic']);

function safeDecode(s) {
  try { return decodeURIComponent(s.replace(/\+/g, '%20')); } catch { return s; }
}

/**
 * Parse a vless:// URI.
 * Returns { ok: true, server } or { ok: false, error }.
 */
function parseVless(link) {
  if (typeof link !== 'string') return { ok: false, error: 'err.badLink' };
  link = link.trim();
  const m = /^vless:\/\/([^@]+)@(\[[^\]]+\]|[^:/?#]+):(\d+)\/?(\?[^#]*)?(#.*)?$/i.exec(link);
  if (!m) return { ok: false, error: 'err.badLink' };

  const uuid = safeDecode(m[1]);
  const host = m[2].replace(/^\[|\]$/g, '');
  const port = Number(m[3]);
  if (!port || port > 65535) return { ok: false, error: 'err.badPort' };
  const q = new URLSearchParams((m[4] || '').slice(1));
  const name = m[5] ? safeDecode(m[5].slice(1)) : `${host}:${port}`;
  const get = (k) => (q.get(k) || '').trim();

  let type = (get('type') || 'tcp').toLowerCase();
  if (type === 'raw') type = 'tcp';
  const security = (get('security') || 'none').toLowerCase();

  const server = {
    id: crypto.randomUUID(),
    name: name || `${host}:${port}`,
    protocol: 'vless',
    host,
    port,
    uuid,
    flow: get('flow'),
    type,
    security,
    sni: get('sni') || get('peer'),
    fp: get('fp'),
    alpn: get('alpn') ? get('alpn').split(',').map((s) => s.trim()).filter(Boolean) : [],
    pbk: get('pbk'),
    sid: get('sid'),
    path: safeDecode(get('path')),
    hostHeader: get('host'),
    serviceName: safeDecode(get('serviceName') || get('servicename')),
    insecure: ['1', 'true'].includes(get('allowInsecure').toLowerCase()) || ['1', 'true'].includes(get('insecure').toLowerCase()),
    link,
  };

  if (!/^[0-9a-f-]{8,}$/i.test(uuid) && uuid.length < 1) {
    return { ok: false, error: 'err.badLink' };
  }
  if (!SUPPORTED_TRANSPORTS.has(type)) {
    server.unsupported = `transport:${type}`;
  }
  if (security === 'reality' && !server.pbk) {
    server.unsupported = 'reality-nopbk';
  }
  return { ok: true, server };
}

/** Extract every vless:// link from arbitrary text (clipboard, subscription body). */
function extractLinks(text) {
  if (!text) return [];
  const found = text.match(/vless:\/\/[^\s"'<>]+/gi) || [];
  return [...new Set(found)];
}

/** Decode a subscription body: either plain links or base64 of plain links. */
function decodeSubscription(body) {
  const trimmed = (body || '').trim();
  if (/vless:\/\//i.test(trimmed)) return trimmed;
  const compact = trimmed.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=_-]+$/.test(compact)) {
    try {
      const decoded = Buffer.from(compact.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
      if (/:\/\//.test(decoded) || /^[\[{]/.test(decoded.trim())) return decoded;
    } catch { /* not base64 */ }
  }
  return trimmed;
}

function isIp(s) { return net.isIP(s) !== 0; }

/** Convert a server object to a sing-box outbound. */
function toOutbound(s, tag) {
  const out = {
    type: 'vless',
    tag,
    server: s.host,
    server_port: s.port,
    uuid: s.uuid,
    packet_encoding: 'xudp',
  };
  if (s.flow && s.type === 'tcp') out.flow = s.flow;

  if (s.security === 'tls' || s.security === 'reality') {
    const serverName = s.sni || (s.hostHeader && !isIp(s.hostHeader) ? s.hostHeader : '') || (!isIp(s.host) ? s.host : '');
    const tls = { enabled: true };
    if (serverName) tls.server_name = serverName;
    if (s.insecure) tls.insecure = true;
    if (s.alpn && s.alpn.length) tls.alpn = s.alpn;
    if (s.fp || s.security === 'reality') {
      tls.utls = { enabled: true, fingerprint: s.fp && s.fp !== 'random' && s.fp !== 'randomized' ? s.fp : 'chrome' };
    }
    if (s.security === 'reality') {
      tls.reality = { enabled: true, public_key: s.pbk };
      if (s.sid) tls.reality.short_id = s.sid;
    }
    out.tls = tls;
  }

  switch (s.type) {
    case 'ws': {
      const t = { type: 'ws', path: s.path || '/' };
      const ed = /[?&]ed=(\d+)/.exec(t.path);
      if (ed) {
        t.path = t.path.replace(/[?&]ed=\d+/, '').replace(/\?$/, '') || '/';
        t.max_early_data = Number(ed[1]);
        t.early_data_header_name = 'Sec-WebSocket-Protocol';
      }
      if (s.hostHeader) t.headers = { Host: s.hostHeader };
      out.transport = t;
      break;
    }
    case 'grpc':
      out.transport = { type: 'grpc', service_name: s.serviceName || '' };
      break;
    case 'http':
    case 'h2': {
      const t = { type: 'http' };
      if (s.hostHeader) t.host = s.hostHeader.split(',').map((x) => x.trim()).filter(Boolean);
      if (s.path) t.path = s.path;
      out.transport = t;
      break;
    }
    case 'httpupgrade': {
      const t = { type: 'httpupgrade', path: s.path || '/' };
      if (s.hostHeader) t.host = s.hostHeader;
      out.transport = t;
      break;
    }
    case 'quic':
      out.transport = { type: 'quic' };
      break;
    default:
      break;
  }
  return out;
}

module.exports = { parseVless, extractLinks, decodeSubscription, toOutbound };
