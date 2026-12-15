import { EventEmitter } from 'node:events';
import { randomUUID } from 'node:crypto';
import { runLab, SwftClient, validateConfig } from '../lab.js';
import { runBridgersLab, BridgersClient } from '../bridgers.js';
import { analyzeReport, buildGraph } from './analytics.js';
import { inspectWallets } from './wallet.js';
import { DiagnosticTransport } from './transport.js';
import { bridgersFixture, swftFixture } from './fixtures.js';
import { digest } from './store.js';

export function validateWorkspace(config) {
  if (!Array.isArray(config.providers) || config.providers.length < 1 || config.providers.length > 10) throw new Error('Configure one to ten providers.');
  if (!Number.isInteger(config.concurrency) || config.concurrency < 1 || config.concurrency > 4) throw new Error('Concurrency must be from one to four.');
  if (!Number.isInteger(config.intervalMs) || config.intervalMs < 1000 || config.intervalMs > 3600000) throw new Error('Invalid monitoring interval.');
  const ids = new Set();
  for (const provider of config.providers) {
    if (!/^[a-z0-9-]{1,40}$/.test(provider.id) || ids.has(provider.id) || !['swft', 'bridgers'].includes(provider.type)) throw new Error('Invalid provider identifier or type.');
    ids.add(provider.id);
    validateConfig(provider.config);
    if (!provider.config.pairs.length || provider.config.pairs.length > 100) throw new Error('Configure one to one hundred pairs per provider.');
    if (new Set(provider.config.pairs.map((p) => JSON.stringify([p.depositCoinCode, p.receiveCoinCode]))).size !== provider.config.pairs.length) throw new Error('Duplicate directed pair.');
  }
  return config;
}

export class IntegrationEngine extends EventEmitter {
  constructor({ config, store, mode = 'demo', scenario = 'healthy', clientFactory }) {
    super();
    this.config = validateWorkspace(config);
    if (!['demo', 'live'].includes(mode) || !['healthy', 'outage', 'schema-drift'].includes(scenario)) throw new Error('Invalid mode or scenario.');
    Object.assign(this, { store, mode, scenario, clientFactory });
    this.events = [];
    this.active = null;
    this.sequence = 0;
    this.transports = new Map();
  }

  publish(type, data) {
    const event = { sequence: ++this.sequence, time: new Date().toISOString(), type, ...data };
    this.events.push(event);
    if (this.events.length > 200) this.events.shift();
    this.emit('event', event);
  }

  run() {
    if (this.active) return this.active;
    this.active = this.execute().finally(() => { this.active = null; });
    return this.active;
  }

  client(provider) {
    if (this.clientFactory) return this.clientFactory(provider);
    if (this.mode === 'demo') return provider.type === 'swft' ? swftFixture(this.scenario) : bridgersFixture(provider.config, this.scenario);
    const prefix = provider.type === 'swft' ? 'SWFT' : 'BRIDGERS';
    const baseUrl = process.env[`${prefix}_${provider.type === 'swft' ? 'BASE_URL' : 'API_BASE'}`];
    const sourceFlag = process.env[`${prefix}_SOURCE_FLAG`];
    if (!baseUrl || !sourceFlag) throw new Error('Provider environment variables are missing.');
    let transport = this.transports.get(provider.id);
    if (!transport) {
      transport = new DiagnosticTransport({ minIntervalMs: Math.max(100, provider.config.delayMs) });
      this.transports.set(provider.id, transport);
    }
    const Client = provider.type === 'swft' ? SwftClient : BridgersClient;
    return new Client({ baseUrl, sourceFlag, timeoutMs: provider.config.timeoutMs, fetchImpl: transport.fetch });
  }

  async execute() {
    const run = { id: randomUUID(), startedAt: new Date().toISOString(), mode: this.mode,
      scenario: this.mode === 'demo' ? this.scenario : null, configFingerprint: digest(this.config),
      providers: [], wallets: inspectWallets(this.config.wallets), graph: null };
    this.publish('run.started', { runId: run.id, mode: run.mode });
    const history = await this.store.list(100);
    const tasks = [...this.config.providers];
    const worker = async () => {
      while (tasks.length) {
        const provider = tasks.shift();
        this.publish('provider.started', { runId: run.id, provider: provider.id });
        let report;
        try {
          const client = this.client(provider);
          report = provider.type === 'swft'
            ? await runLab(provider.config, client, this.mode)
            : await runBridgersLab(provider.config, client);
          report.mode = this.mode === 'demo' ? 'demo (synthetic data)' : 'live';
        } catch {
          report = { generatedAt: new Date().toISOString(), mode: this.mode, passed: false,
            mappingStatus: 'failed', mappingFindings: [], quotes: [], notes: [],
            errors: [{ stage: 'provider', message: 'Provider execution failed. Verify configuration and connectivity.' }] };
        }
        const baseline = history.runs.find((entry) => entry.mode === this.mode && entry.configFingerprint === run.configFingerprint);
        const previous = baseline?.providers.find((entry) => entry.id === provider.id)?.report;
        const analysis = analyzeReport(report, previous);
        const metrics = this.transports.get(provider.id)?.snapshot() ?? { requests: 0, retries: 0, circuit: 'not-used', synthetic: this.mode === 'demo' };
        run.providers.push({ id: provider.id, type: provider.type, report, ...analysis, transport: metrics });
        this.publish('provider.completed', { runId: run.id, provider: provider.id, passed: report.passed, summary: analysis.summary });
      }
    };
    await Promise.all(Array.from({ length: Math.min(this.config.concurrency, tasks.length) }, worker));
    run.providers.sort((a, b) => a.id.localeCompare(b.id));
    run.graph = buildGraph(run.providers);
    run.finishedAt = new Date().toISOString();
    run.durationMs = Date.parse(run.finishedAt) - Date.parse(run.startedAt);
    run.passed = run.providers.every((provider) => provider.report.passed) && run.wallets.every((wallet) => wallet.status === 'passed');
    await this.store.save(run);
    this.publish('run.completed', { runId: run.id, passed: run.passed, durationMs: run.durationMs });
    return run;
  }
}
