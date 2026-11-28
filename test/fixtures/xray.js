'use strict';
const UUID = '11111111-2222-3333-4444-555555555555';
function profile() {
  return {
    remarks: 'Example group',
    inbounds: [{ listen: '0.0.0.0', port: 1080, protocol: 'socks' }],
    dns: { servers: ['https://provider.example/dns-query'] },
    outbounds: [
      {
        tag: 'proxy-paid-tcp', protocol: 'vless',
        settings: { vnext: [{ address: 'tcp.example', port: 443, users: [{ id: UUID, encryption: 'none', flow: 'xtls-rprx-vision' }] }] },
        streamSettings: { network: 'tcp', security: 'reality', realitySettings: { serverName: 'tls.example', fingerprint: 'chrome', publicKey: 'Jk7KRHVL5_hSRBgHmBUQHx5QZsGKkJTh_-VP8oH4ugo', shortId: 'abcd', spiderX: '/' } },
        mux: { enabled: false, concurrency: -1, xudpConcurrency: 8, xudpProxyUDP443: 'allow' },
      },
      {
        tag: 'proxy-xhttp', protocol: 'vless',
        settings: { vnext: [{ address: 'xhttp.example', port: 443, users: [{ id: UUID, encryption: 'none', flow: '' }] }] },
        streamSettings: { network: 'xhttp', security: 'tls', tlsSettings: { serverName: 'tls.example', alpn: ['h2', 'http/1.1'], fingerprint: 'chrome' },
          xhttpSettings: { host: 'tls.example', path: '/test', mode: 'packet-up', extra: { mode: 'packet-up', seqKey: 'seq', xPaddingBytes: '100-200', scMaxEachPostBytes: '1000000', xPaddingObfsMode: true } } },
        mux: { enabled: false, concurrency: -1 },
      },
      {
        tag: 'proxy-hy2', protocol: 'hysteria', settings: { address: 'hy2.example', port: 443, version: 2 },
        streamSettings: { network: 'hysteria', security: 'tls', hysteriaSettings: { version: 2, auth: 'test-password' },
          tlsSettings: { serverName: 'tls.example', alpn: ['h3'], fingerprint: 'chrome' }, finalmask: { quicParams: { congestion: 'bbr' } } },
        mux: { enabled: false, concurrency: -1 },
      },
      { tag: 'direct', protocol: 'freedom' }, { tag: 'block', protocol: 'blackhole' },
    ],
    routing: { rules: [{ type: 'field', domain: ['geosite:category-ru'], outboundTag: 'direct' }],
      balancers: [{ tag: 'auto', selector: ['proxy-'], fallbackTag: 'proxy-paid-tcp',
        strategy: { type: 'leastLoad', settings: { expected: 1, maxRTT: '1500ms', baselines: ['150ms', '280ms'], tolerance: 0.4, costs: [{ regexp: true, match: '^proxy-paid-', value: 4 }] } } }] },
    burstObservatory: { subjectSelector: ['proxy-'], pingConfig: { destination: 'https://example.com/', connectivity: 'http://example.com/', interval: '30s', sampling: 3, timeout: '12s' } },
  };
}
module.exports = { profile, UUID };
