'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { setFetch, ensureRuleSets, ruleSources } = require('../src/main/net-utils');

test('manual refresh bypasses freshness and shares a download; failures preserve the old file and date', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'karlik-rules-'));
  const name = 'geoip-example';
  const file = path.join(dir, name + '.srs');
  const names = [name];
  const files = () => ruleSources(names, dir).find(s => s.kind === 'geoip').files;
  let requests = 0;
  try {
    assert.equal(files()[0].updatedAt, 0);
    setFetch(async url => {
      requests++;
      assert.equal(url, files()[0].url);
      return new Response(Buffer.from('SRS\x01test'));
    });
    await ensureRuleSets(names, dir);
    await ensureRuleSets(names, dir);
    assert.equal(requests, 1);
    await Promise.all([ensureRuleSets(names, dir, true), ensureRuleSets(names, dir, true)]);
    assert.equal(requests, 2);
    const before = fs.readFileSync(file);
    const date = files()[0].updatedAt;
    assert(date > 0);
    setFetch(async () => new Response('not a rule set'));
    const result = await ensureRuleSets(names, dir, true);
    assert.deepEqual(result.failed, names);
    assert.deepEqual(result.missing, []);
    assert.deepEqual(fs.readFileSync(file), before);
    assert.equal(files()[0].updatedAt, date);
  } finally {
    setFetch(fetch);
    fs.rmSync(file, { force: true });
    fs.rmdirSync(dir);
  }
});
