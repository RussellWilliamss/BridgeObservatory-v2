import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { once } from 'node:events';
import { randomUUID } from 'node:crypto';
import { DiagnosticTransport } from '../src/platform/transport.js';
import { RunStore } from '../src/platform/store.js';
import { IntegrationEngine } from '../src/platform/engine.js';
import { inspectWallets } from '../src/platform/wallet.js';
import { createDashboard } from '../src/platform/server.js';

const workspace = JSON.parse(await readFile(new URL('../workspace.demo.json', import.meta.url), 'utf8'));
async function setup(t) {
  const directory = await mkdtemp(join(tmpdir(), 'bridge-observatory-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const store = new RunStore(directory); await store.init();
  return { store, directory };
}

test('transport retries read-only requests and honors provider backoff', async () => {
  const pauses = [];
  let calls = 0;
  const transport = new DiagnosticTransport({ minIntervalMs: 0, pause: async (ms) => pauses.push(ms),
    fetchImpl: async () => ++calls === 1 ? new Response('', { status: 429, headers: { 'retry-after': '2' } }) : new Response('{}') });
  const response = await transport.fetch('https://example.com/api/sswap/quote', { method: 'POST' });
  assert.equal(response.status, 200);
  assert.equal(transport.snapshot().retries, 1);
  assert.ok(pauses.includes(2000));
  await assert.rejects(transport.fetch('https://example.com/api/sswap/swap', { method: 'POST' }), /Unsupported/);
});

test('circuit rejects calls after repeated upstream failures and recovers after cooldown', async () => {
  let clock = 0, failed = true;
  const transport = new DiagnosticTransport({ retries: 0, failureThreshold: 1, cooldownMs: 100,
    now: () => clock, minIntervalMs: 0, pause: async () => {},
    fetchImpl: async () => { if (failed) throw new Error('upstream'); return new Response('{}'); } });
  const request = () => transport.fetch('https://example.com/api/v1/getBaseInfo', { method: 'POST' });
  await assert.rejects(request());
  assert.equal(transport.snapshot().circuit, 'open');
  await assert.rejects(request(), /circuit/);
  clock = 101; failed = false;
  await request();
  assert.equal(transport.snapshot().circuit, 'closed');
});

test('store detects corruption and rejects path traversal identifiers', async (t) => {
  const { store, directory } = await setup(t);
  const run = { id: randomUUID(), startedAt: new Date().toISOString(), passed: true };
  await store.save(run);
  assert.deepEqual(await store.read(run.id), run);
  assert.equal(await store.read('../secret'), null);
  const path = join(directory, `${run.id}.json`);
  const record = JSON.parse(await readFile(path, 'utf8')); record.run.passed = false;
  await writeFile(path, JSON.stringify(record));
  await assert.rejects(store.read(run.id), /integrity/);
  assert.equal((await store.list()).corruptRecords, 1);
});

test('engine deduplicates overlapping cycles, persists results and detects response regression', async (t) => {
  const { store } = await setup(t);
  const engine = new IntegrationEngine({ config: workspace, store });
  const first = engine.run();
  assert.equal(first, engine.run());
  const run = await first;
  assert.equal(run.passed, true);
  assert.equal(run.providers.length, 2);
  assert.equal(run.graph.edges.length, 6);
  assert.ok(engine.events.some((event) => event.type === 'run.completed'));
  engine.scenario = 'schema-drift';
  const drift = await engine.run();
  assert.equal(drift.passed, false);
  assert.ok(drift.providers.some((p) => p.alerts.some((a) => a.type === 'response-fields-removed')));
  assert.equal((await store.list()).runs.length, 2);
  assert.ok(!JSON.stringify(run).includes('synthetic-wallet'));
  assert.ok(!JSON.stringify(run).includes('xpub6D4K'));
});

test('wallet compatibility uses Exodus converter without exposing extended keys', () => {
  const [valid, invalid, privateKey] = inspectWallets([...workspace.wallets, { extendedPublicKey: 'xpub-invalid' }, { extendedPublicKey: 'xprv-private' }]);
  assert.equal(valid.status, 'passed');
  assert.equal(valid.prefix, 'xpub');
  assert.equal(invalid.status, 'failed');
  assert.equal(privateKey.status, 'failed');
  assert.ok(!Object.hasOwn(valid, 'extendedPublicKey'));
});

test('dashboard serves persisted runs, metrics, assets and live events', async (t) => {
  const { store } = await setup(t);
  const engine = new IntegrationEngine({ config: workspace, store });
  const run = await engine.run();
  const server = createDashboard({ engine, store });
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  t.after(() => { server.closeStreams(); server.closeAllConnections(); return new Promise((resolve) => server.close(resolve)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const history = await (await fetch(`${base}/api/runs`)).json();
  assert.equal(history.runs[0].id, run.id);
  assert.equal((await fetch(`${base}/`, { method: 'POST' })).status, 405);
  assert.match(await (await fetch(`${base}/metrics`)).text(), /integration_route_checks/);
  assert.match(await (await fetch(`${base}/`)).text(), /Bridge Observatory/);
  assert.equal((await fetch(`${base}/api/runs/not-an-id`)).status, 404);
  const events = await fetch(`${base}/api/events`);
  assert.match(new TextDecoder().decode((await events.body.getReader().read()).value), /run.started/);
  await events.body.cancel().catch(() => {});
});
