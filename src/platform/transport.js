import exodusFetch from '@exodus/fetch/fetch';
import { setTimeout as sleep } from 'node:timers/promises';

const allowed = new Set(['/api/v1/queryCoinList', '/api/v1/getBaseInfo',
  '/api/exchangeRecord/getToken', '/api/sswap/quote']);

// Only read-only diagnostics can pass through this transport.
export class DiagnosticTransport {
  constructor({ fetchImpl = exodusFetch, minIntervalMs = 500, failureThreshold = 3,
    cooldownMs = 30000, retries = 1, now = Date.now, pause = sleep } = {}) {
    Object.assign(this, { fetchImpl, minIntervalMs, failureThreshold, cooldownMs, retries, now, pause });
    this.tail = Promise.resolve();
    this.lastStart = null;
    this.failures = 0;
    this.openUntil = 0;
    this.metrics = { requests: 0, retries: 0, failedRequests: 0, circuitRejections: 0, totalLatencyMs: 0 };
  }

  fetch = (url, options) => {
    const operation = this.tail.then(() => this.execute(url, options));
    this.tail = operation.catch(() => {});
    return operation;
  };

  async execute(url, options) {
    if (!allowed.has(new URL(url).pathname) || options.method !== 'POST') throw new Error('Unsupported diagnostic endpoint.');
    if (this.openUntil > this.now()) {
      this.metrics.circuitRejections++;
      throw new Error('Provider circuit is open.');
    }
    for (let attempt = 0; attempt <= this.retries; attempt++) {
      options.signal?.throwIfAborted();
      if (this.lastStart !== null) await this.pause(Math.max(0, this.minIntervalMs - (this.now() - this.lastStart)));
      options.signal?.throwIfAborted();
      this.lastStart = this.now();
      this.metrics.requests++;
      let response;
      try {
        response = await this.fetchImpl(url, options);
      } catch (error) {
        this.metrics.failedRequests++;
        this.failures++;
        if (this.failures >= this.failureThreshold) this.openUntil = this.now() + this.cooldownMs;
        // A shared deadline is not extended by retries.
        if (attempt === this.retries || options.signal?.aborted || this.openUntil > this.now()) throw error;
        this.metrics.retries++;
        await this.pause(200 * 2 ** attempt);
        continue;
      } finally {
        this.metrics.totalLatencyMs += Math.max(0, this.now() - this.lastStart);
      }
      if (response.status === 429 || response.status >= 500) {
        this.metrics.failedRequests++;
        this.failures++;
        if (this.failures >= this.failureThreshold) this.openUntil = this.now() + this.cooldownMs;
        if (attempt < this.retries && this.openUntil <= this.now()) {
          this.metrics.retries++;
          const header = response.headers.get('retry-after');
          const seconds = header && /^\d+$/.test(header) ? Number(header) : 0;
          await response.body?.cancel();
          await this.pause(Math.min(5000, Math.max(200 * 2 ** attempt, seconds * 1000)));
          continue;
        }
      } else {
        this.failures = 0;
        this.openUntil = 0;
      }
      return response;
    }
  }

  snapshot() {
    return { ...this.metrics, circuit: this.openUntil > this.now() ? 'open' : 'closed', consecutiveFailures: this.failures };
  }
}
