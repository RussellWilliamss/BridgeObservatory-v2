import { compareDecimals } from '../lab.js';

const key = (quote) => JSON.stringify([quote.depositCoinCode, quote.receiveCoinCode]);

export function analyzeReport(current, previous) {
  const alerts = [];
  const latencies = current.quotes.map((q) => q.latencyMs).filter(Number.isFinite).sort((a, b) => a - b);
  const prior = new Map((previous?.quotes ?? []).map((quote) => [key(quote), quote]));
  for (const quote of current.quotes) {
    const before = prior.get(key(quote));
    const route = `${quote.depositCoinCode} -> ${quote.receiveCoinCode}`;
    if (quote.status !== 'passed') alerts.push({ severity: 'error', type: 'route-unavailable', route });
    if (quote.latencyMs > 3000) alerts.push({ severity: 'warning', type: 'slow-response', route });
    if (!before) continue;
    if (before.status === 'passed' && quote.status !== 'passed') alerts.push({ severity: 'error', type: 'availability-regression', route });
    const removed = Object.keys(before.fields ?? {}).filter((field) => !Object.hasOwn(quote.fields ?? {}, field));
    if (removed.length) alerts.push({ severity: 'warning', type: 'response-fields-removed', route, fields: removed });
    const added = Object.keys(quote.fields ?? {}).filter((field) => !Object.hasOwn(before.fields ?? {}, field));
    if (added.length) alerts.push({ severity: 'info', type: 'response-fields-added', route, fields: added });
    if (before.fields?.instantRate && quote.fields?.instantRate && compareDecimals(before.fields.instantRate, quote.fields.instantRate) !== 0) {
      alerts.push({ severity: 'info', type: 'indicative-rate-changed', route });
    }
  }
  if (current.mappingStatus !== 'passed') alerts.push({ severity: 'error', type: 'catalog-validation-failed' });
  return {
    alerts,
    summary: { total: current.quotes.length, passed: current.quotes.filter((q) => q.status === 'passed').length,
      failed: current.quotes.filter((q) => q.status === 'failed').length,
      skipped: current.quotes.filter((q) => q.status === 'skipped').length,
      p50Ms: latencies.length ? latencies[Math.ceil(latencies.length * 0.5) - 1] : null,
      p95Ms: latencies.length ? latencies[Math.ceil(latencies.length * 0.95) - 1] : null }
  };
}

export function buildGraph(providers) {
  const nodes = new Map();
  const edges = [];
  for (const provider of providers) {
    for (const quote of provider.report.quotes) {
      for (const code of [quote.depositCoinCode, quote.receiveCoinCode]) {
        const id = `${provider.id}:${code}`;
        nodes.set(id, { id, label: code, provider: provider.id });
      }
      edges.push({ from: `${provider.id}:${quote.depositCoinCode}`, to: `${provider.id}:${quote.receiveCoinCode}`, provider: provider.id, status: quote.status });
    }
  }
  return { nodes: [...nodes.values()], edges };
}
