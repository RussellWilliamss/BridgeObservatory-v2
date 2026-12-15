import test from 'node:test';
import assert from 'node:assert/strict';
import { SwftClient, compareDecimals, validateMappings, validateQuote, runLab, demoClient } from '../src/lab.js';

const config = {
  timeoutMs: 1000, delayMs: 0,
  tokens: [{ assetId: 'bitcoin', network: 'bitcoin', coinCode: 'BTC' }],
  pairs: [{ depositCoinCode: 'BTC', receiveCoinCode: 'ETH' }]
};

test('decimal comparisons preserve precision beyond Number limits', () => {
  assert.equal(compareDecimals('9007199254740993.000000000000000001', '9007199254740993.000000000000000002'), -1);
  assert.equal(compareDecimals('1.0', '1.000'), 0);
});

test('mapping validation detects ambiguity and exact code mismatches', () => {
  const findings = validateMappings([...config.tokens, ...config.tokens, { assetId: 'other', network: 'other', coinCode: 'btc' }], [{ coinCode: 'BTC' }]);
  assert.deepEqual(findings.map((item) => item.type), ['duplicate-asset-network', 'duplicate-provider-code', 'unsupported-coin-code']);
  assert.throws(() => validateMappings([], {}), /schema mismatch/);
});

test('quote validation rejects schema drift and inverted limits', async () => {
  const quote = await demoClient().quote(config.pairs[0]);
  assert.deepEqual(validateQuote(quote), []);
  assert.ok(validateQuote({ ...quote, instantRate: 30 }).length);
  assert.ok(validateQuote({ ...quote, depositMin: '11' }).includes('depositMin exceeds depositMax'));
});

test('transport sends the expected request and rejects business failures', async () => {
  const client = new SwftClient({ baseUrl: 'https://example.com', fetchImpl: async (url, options) => {
    assert.equal(url, 'https://example.com/api/v1/getBaseInfo');
    assert.deepEqual(JSON.parse(options.body), config.pairs[0]);
    return new Response(JSON.stringify({ resCode: '900', resMsg: 'private upstream data' }));
  } });
  await assert.rejects(client.quote(config.pairs[0]), /unsuccessful API response/);
});

test('failed catalog checks skip quotes and redact transport details', async () => {
  const report = await runLab(config, {
    async coins() { throw new Error('secret-token upstream body'); },
    async quote() { assert.fail('Quote must be skipped'); }
  }, 'test');
  assert.equal(report.passed, false);
  assert.equal(report.quotes[0].status, 'skipped');
  assert.ok(!JSON.stringify(report).includes('secret-token'));
});

test('demo completes successfully and labels synthetic data', async () => {
  const report = await runLab(config, demoClient(), 'demo (synthetic data)');
  assert.equal(report.passed, true);
  assert.match(report.mode, /synthetic/);
});

test('timeouts are bounded and reported without upstream content', async () => {
  const client = new SwftClient({ baseUrl: 'https://example.com', timeoutMs: 10,
    fetchImpl: async () => { throw new DOMException('private data', 'TimeoutError'); } });
  const report = await runLab(config, client, 'test');
  assert.equal(report.errors[0].message, 'SWFT request timed out.');
});
