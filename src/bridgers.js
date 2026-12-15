import { SwftClient, validateConfig } from './lab.js';
import { setTimeout as sleep } from 'node:timers/promises';

export function decimalToUnits(amount, decimals) {
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) throw new Error('Invalid token decimals.');
  if (typeof amount !== 'string' || !/^(0|[1-9]\d*)(\.\d+)?$/.test(amount)) throw new Error('Invalid decimal amount.');
  const [whole, fraction = ''] = amount.split('.');
  if (fraction.length > decimals) throw new Error('Amount exceeds token precision.');
  const units = BigInt(whole + fraction.padEnd(decimals, '0'));
  if (units <= 0n) throw new Error('Amount must be positive.');
  return units.toString();
}

const identity = (token) => JSON.stringify([token.chain, token.address]);

export class BridgersClient extends SwftClient {
  async request(path, body) {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body), signal: AbortSignal.timeout(this.timeoutMs), redirect: 'error'
    });
    if (!response.ok) throw new Error(`Bridgers HTTP error: ${response.status}`);
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error('Bridgers returned invalid JSON.'); }
    if (!payload || !['100', '0', '200'].includes(String(payload.resCode ?? payload.code))) {
      throw new Error('Bridgers rejected the API request.');
    }
    return payload.data;
  }

  coins() { return this.request('/api/exchangeRecord/getToken', { chain: '' }); }
  quote(pair) {
    return this.request('/api/sswap/quote', {
      fromTokenAddress: pair.from.address, toTokenAddress: pair.to.address,
      fromTokenChain: pair.from.chain, toTokenChain: pair.to.chain,
      fromCoinCode: pair.from.symbol, toCoinCode: pair.to.symbol,
      fromTokenAmount: decimalToUnits(pair.amount, pair.from.decimals),
      userAddr: pair.userAddress, equipmentNo: pair.equipmentNo,
      sourceFlag: this.sourceFlag, sourceType: 'H5', fixedRateFlag: 0,
      slippage: pair.slippage ?? '0.01'
    });
  }
}

export async function runBridgersLab(config, client) {
  validateConfig(config);
  for (const pair of config.pairs) {
    for (const token of [pair.from, pair.to]) {
      if (!token || !['chain', 'address', 'symbol'].every((key) => typeof token[key] === 'string' && token[key])) {
        throw new Error('Bridgers pairs require explicit chain, address and symbol.');
      }
      decimalToUnits('1', token.decimals);
    }
    decimalToUnits(pair.amount, pair.from.decimals);
    if (!pair.userAddress || !pair.equipmentNo) throw new Error('Bridgers requires userAddress and equipmentNo.');
  }
  const report = {
    generatedAt: new Date().toISOString(), mode: 'bridgers live', mappingStatus: 'failed',
    mappingFindings: [], quotes: [], errors: [],
    notes: ['Amounts use explicit token decimals. No transaction is created or signed.',
      'Wallet addresses, equipment identifiers and raw responses are excluded from reports.',
      'Quote output fields are preserved without inferring their units or calculating a final receive amount.']
  };
  let catalog;
  try {
    const result = await client.coins();
    catalog = Array.isArray(result) ? result : result?.tokens;
    if (!Array.isArray(catalog) || catalog.some((t) => !t || typeof t.chain !== 'string' || typeof t.address !== 'string')) {
      throw new Error('Invalid catalog.');
    }
    report.mappingStatus = 'passed';
  } catch {
    report.errors.push({ stage: 'coin-list', message: 'Bridgers catalog request failed or returned an unsupported schema.' });
  }
  for (const pair of config.pairs) {
    await sleep(config.delayMs);
    const item = { depositCoinCode: pair.depositCoinCode, receiveCoinCode: pair.receiveCoinCode, issues: [], fields: {} };
    if (!catalog) {
      report.quotes.push({ ...item, status: 'skipped', issues: ['Catalog validation unavailable.'] });
      continue;
    }
    for (const token of [pair.from, pair.to]) {
      const matches = catalog.filter((entry) => identity(entry) === identity(token));
      if (matches.length !== 1 || matches[0].available === false || matches[0].enable === false ||
          Number(matches[0].decimals ?? matches[0].precision) !== token.decimals || matches[0].symbol !== token.symbol) {
        item.issues.push('Token identity, availability, symbol or decimals do not match the catalog.');
      }
    }
    if (item.issues.length) {
      report.mappingStatus = 'failed';
      report.quotes.push({ ...item, status: 'skipped' });
      continue;
    }
    const start = performance.now();
    try {
      const result = await client.quote(pair);
      const data = result?.txData ?? result;
      for (const field of ['amountOut', 'amountOutMin', 'toTokenAmount', 'receiveCoinAmt', 'receiveTokenAmount']) {
        if (typeof data?.[field] === 'string' && /^(0|[1-9]\d*)(\.\d+)?$/.test(data[field])) item.fields[field] = data[field];
      }
      if (!Object.values(item.fields).some((value) => /[1-9]/.test(value))) item.issues.push('No positive decimal string output amount was returned.');
    } catch {
      item.issues.push('Bridgers quote request failed. Check provider configuration and request parameters.');
    }
    report.quotes.push({ ...item, status: item.issues.length ? 'failed' : 'passed', latencyMs: Math.round(performance.now() - start) });
  }
  report.passed = report.mappingStatus === 'passed' && report.quotes.every((q) => q.status === 'passed');
  return report;
}
