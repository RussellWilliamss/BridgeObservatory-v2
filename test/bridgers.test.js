import test from 'node:test';
import assert from 'node:assert/strict';
import { BridgersClient, decimalToUnits, runBridgersLab } from '../src/bridgers.js';

test('unit conversion preserves precision and zero-decimal token semantics', () => {
  assert.equal(decimalToUnits('1.000000000000000001', 18), '1000000000000000001');
  assert.equal(decimalToUnits('2', 0), '2');
  assert.throws(() => decimalToUnits('0.1', 0), /precision/);
  assert.throws(() => decimalToUnits('0', 18), /positive/);
});

test('Bridgers uses its own envelope and integer quote payload', async () => {
  const client = new BridgersClient({ baseUrl: 'https://example.com', sourceFlag: 'test', fetchImpl: async (url, options) => {
    assert.equal(url, 'https://example.com/api/sswap/quote');
    const body = JSON.parse(options.body);
    assert.equal(body.fromTokenAmount, '2');
    assert.equal(body.sourceFlag, 'test');
    return new Response(JSON.stringify({ resCode: 100, data: { txData: { amountOut: '123' } } }));
  } });
  const result = await client.quote({ from: { decimals: 0 }, to: {}, amount: '2' });
  assert.equal(result.txData.amountOut, '123');
});

test('catalog decimal mismatches prevent quotes', async () => {
  const token = { chain: 'ETH', address: 'token', symbol: 'TEST', decimals: 0 };
  let called = false;
  const report = await runBridgersLab({ timeoutMs: 1000, delayMs: 0, tokens: [], pairs: [{
    depositCoinCode: 'TEST', receiveCoinCode: 'TEST', from: token, to: token,
    amount: '2', userAddress: 'private-address', equipmentNo: 'private-device'
  }] }, {
    async coins() { return { tokens: [{ ...token, decimals: 18 }] }; },
    async quote() { called = true; }
  });
  assert.equal(called, false);
  assert.equal(report.passed, false);
  assert.ok(!JSON.stringify(report).includes('private-address'));
  assert.ok(!JSON.stringify(report).includes('private-device'));
});
