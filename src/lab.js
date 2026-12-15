import { setTimeout as sleep } from 'node:timers/promises';
import exodusFetch from '@exodus/fetch/fetch';

const decimal = /^(?:0|[1-9]\d*)(?:\.\d+)?$/;
const isDecimal = (value) => typeof value === 'string' && decimal.test(value);
const positive = (value) => isDecimal(value) && /[1-9]/.test(value);

export function compareDecimals(a, b) {
  const [ai, af = ''] = a.split('.');
  const [bi, bf = ''] = b.split('.');
  const width = Math.max(af.length, bf.length);
  const left = BigInt(ai + af.padEnd(width, '0'));
  const right = BigInt(bi + bf.padEnd(width, '0'));
  return left < right ? -1 : left > right ? 1 : 0;
}

export function validateConfig(config) {
  if (!config || !Array.isArray(config.tokens) || !Array.isArray(config.pairs)) {
    throw new Error('Config must contain tokens and pairs arrays.');
  }
  for (const [key, min, max] of [['timeoutMs', 1, 120000], ['delayMs', 0, 60000]]) {
    if (!Number.isInteger(config[key]) || config[key] < min || config[key] > max) {
      throw new Error(`Invalid ${key}. Expected an integer from ${min} to ${max}.`);
    }
  }
  const text = (value) => typeof value === 'string' && value.trim().length > 0;
  for (const token of config.tokens) {
    if (!token || !['assetId', 'network', 'coinCode'].every((key) => text(token[key]))) {
      throw new Error('Each token requires assetId, network and coinCode.');
    }
    for (const key of ['mainNetwork', 'contractAddress']) {
      if (token[key] !== undefined && typeof token[key] !== 'string') throw new Error(`${key} must be a string.`);
    }
  }
  for (const pair of config.pairs) {
    if (!pair || !text(pair.depositCoinCode) || !text(pair.receiveCoinCode)) {
      throw new Error('Each pair requires depositCoinCode and receiveCoinCode.');
    }
  }
  return config;
}

export class SwftClient {
  constructor({ baseUrl, sourceFlag, timeoutMs = 10000, fetchImpl = exodusFetch }) {
    const url = new URL(baseUrl);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) {
      throw new Error('SWFT_BASE_URL must be an HTTPS URL without credentials, query or fragment.');
    }
    this.baseUrl = url.href.replace(/\/$/, '');
    this.timeoutMs = timeoutMs;
    this.fetchImpl = fetchImpl;
    this.sourceFlag = sourceFlag;
  }

  async request(path, body) {
    const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(this.timeoutMs),
      redirect: 'error'
    });
    if (!response.ok) throw new Error(`SWFT HTTP error: ${response.status}`);
    let payload;
    try { payload = await response.json(); }
    catch { throw new Error('SWFT returned invalid JSON.'); }
    if (!payload || String(payload.resCode) !== '800') {
      // Do not copy upstream messages or response bodies into diagnostic reports.
      throw new Error('SWFT returned an unsuccessful API response.');
    }
    return payload.data;
  }

  coins() {
    return this.request('/api/v1/queryCoinList', {
      supportType: 'advanced', ...(this.sourceFlag ? { sourceFlag: this.sourceFlag } : {})
    });
  }
  quote(pair) {
    return this.request('/api/v1/getBaseInfo', {
      depositCoinCode: pair.depositCoinCode,
      receiveCoinCode: pair.receiveCoinCode
    });
  }
}

export function validateMappings(tokens, coins) {
  if (!Array.isArray(coins) || coins.some((coin) => !coin || typeof coin.coinCode !== 'string')) {
    throw new Error('Coin list schema mismatch: expected an array with coinCode strings.');
  }
  const findings = [];
  const remote = new Set(coins.map((coin) => coin.coinCode));
  const local = new Set();
  const codes = new Set();
  for (const token of tokens) {
    const identity = JSON.stringify([token.assetId, token.network]);
    if (local.has(identity)) findings.push({ type: 'duplicate-asset-network', assetId: token.assetId, network: token.network });
    if (codes.has(token.coinCode)) findings.push({ type: 'duplicate-provider-code', coinCode: token.coinCode });
    if (!remote.has(token.coinCode)) findings.push({ type: 'unsupported-coin-code', coinCode: token.coinCode });
    const matches = coins.filter((coin) => coin.coinCode === token.coinCode);
    if (matches.length > 1) findings.push({ type: 'ambiguous-provider-code', coinCode: token.coinCode });
    const match = matches[0];
    if (match && token.mainNetwork !== undefined && match.mainNetwork !== token.mainNetwork) {
      findings.push({ type: 'network-mismatch', coinCode: token.coinCode });
    }
    if (match && token.contractAddress !== undefined && String(match.contact ?? '') !== token.contractAddress) {
      findings.push({ type: 'contract-mismatch', coinCode: token.coinCode });
    }
    local.add(identity);
    codes.add(token.coinCode);
  }
  // Provider codes are checked exactly; symbol suffixes are never guessed.
  return findings;
}

export function validateQuote(data) {
  const issues = [];
  for (const field of ['depositMin', 'depositMax', 'instantRate', 'minerFee', 'receiveCoinFee']) {
    if (!isDecimal(data?.[field])) issues.push(`Invalid or missing decimal string: ${field}`);
  }
  if (isDecimal(data?.instantRate) && !positive(data.instantRate)) issues.push('instantRate must be positive');
  if (isDecimal(data?.depositMin) && isDecimal(data?.depositMax) && compareDecimals(data.depositMin, data.depositMax) > 0) {
    issues.push('depositMin exceeds depositMax');
  }
  return issues;
}

export async function runLab(config, client, mode) {
  validateConfig(config);
  const report = {
    generatedAt: new Date().toISOString(), mode,
    mappingStatus: 'failed', mappingFindings: [], quotes: [], errors: [],
    notes: ['Network and contract identity require manual verification against the provider catalog.',
      'Rates are indicative. No executable quote or final receive amount is calculated.']
  };
  let codes;
  try {
    const coins = await client.coins();
    report.mappingFindings = validateMappings(config.tokens, coins);
    codes = new Set(coins.map((coin) => coin.coinCode));
    report.mappingStatus = report.mappingFindings.length ? 'failed' : 'passed';
  } catch (error) {
    report.errors.push({ stage: 'coin-list', message: safeError(error) });
  }
  for (const pair of config.pairs) {
    await sleep(config.delayMs);
    const result = { depositCoinCode: pair.depositCoinCode, receiveCoinCode: pair.receiveCoinCode };
    if (!codes || !codes.has(pair.depositCoinCode) || !codes.has(pair.receiveCoinCode)) {
      report.quotes.push({ ...result, status: 'skipped', issues: ['Pair cannot be verified against the coin list.'] });
      continue;
    }
    const start = performance.now();
    try {
      const data = await client.quote(pair);
      const issues = validateQuote(data);
      const fields = ['depositMin', 'depositMax', 'instantRate', 'minerFee', 'receiveCoinFee'];
      report.quotes.push({ ...result, status: issues.length ? 'failed' : 'passed',
        latencyMs: Math.round(performance.now() - start), issues,
        fields: Object.fromEntries(fields.filter((key) => isDecimal(data?.[key])).map((key) => [key, data[key]])) });
    } catch (error) {
      report.quotes.push({ ...result, status: 'failed', latencyMs: Math.round(performance.now() - start), issues: [safeError(error)] });
    }
  }
  report.passed = report.mappingStatus === 'passed' && report.quotes.every((quote) => quote.status === 'passed');
  return report;
}

function safeError(error) {
  if (error?.name === 'TimeoutError' || error?.name === 'AbortError') return 'SWFT request timed out.';
  const message = error?.message ?? '';
  return /^(SWFT (HTTP error: \d+|returned (invalid JSON\.|an unsuccessful API response\.))|Coin list schema mismatch:)/.test(message)
    ? message : 'Request failed. Check connectivity and provider configuration.';
}

export function demoClient() {
  return {
    async coins() { return [{ coinCode: 'BTC' }, { coinCode: 'ETH' }]; },
    async quote(pair) {
      return { depositMin: '0.001', depositMax: '10',
        instantRate: pair.depositCoinCode === 'BTC' ? '30' : '0.033333333333333333',
        minerFee: '0.001', receiveCoinFee: '0.0001' };
    }
  };
}

export function markdownReport(report) {
  const escape = (value) => String(value).replace(/[|\r\n]/g, ' ');
  return [
    '# SWFT Integration Lab', '', `Generated: ${report.generatedAt}`,
    `Mode: ${report.mode}`, `Result: ${report.passed ? 'PASS' : 'FAIL'}`,
    `Mapping validation: ${report.mappingStatus}`, '',
    '| Deposit | Receive | Status | Latency (ms) | Issues |',
    '| --- | --- | --- | --- | --- |',
    ...report.quotes.map((q) => `| ${[q.depositCoinCode, q.receiveCoinCode, q.status, q.latencyMs ?? '-', q.issues.join('; ')].map(escape).join(' | ')} |`),
    '', '## Mapping findings', '', ...report.mappingFindings.map((item) => `- ${escape(JSON.stringify(item))}`),
    '', '## Errors', '', ...report.errors.map((item) => `- ${item.stage}: ${escape(item.message)}`),
    '', '## Notes', '', ...report.notes.map((note) => `- ${note}`), ''
  ].join('\n');
}
