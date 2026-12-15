import { demoClient } from '../lab.js';

export function swftFixture(scenario = 'healthy') {
  const base = demoClient();
  return {
    async coins() { return [{ coinCode: 'BTC' }, { coinCode: 'ETH' }, { coinCode: 'USDT' }]; },
    async quote(pair) {
      if (scenario === 'outage' && pair.depositCoinCode === 'ETH') throw new Error('Synthetic timeout.');
      const data = await base.quote(pair);
      if (scenario === 'schema-drift') delete data.receiveCoinFee;
      return data;
    }
  };
}

export function bridgersFixture(config, scenario = 'healthy') {
  const tokens = [...new Map(config.pairs.flatMap((p) => [p.from, p.to]).map((token) => [JSON.stringify([token.chain, token.address]), token])).values()];
  return {
    async coins() { return { tokens }; },
    async quote() {
      if (scenario === 'outage') throw new Error('Synthetic provider outage.');
      return { txData: scenario === 'schema-drift' ? { unsupportedOutput: '123' } : { amountOut: '123000000', amountOutMin: '121770000' } };
    }
  };
}
