import { spawnSync } from 'node:child_process';
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { IntegrationEngine } from '../src/platform/engine.js';
import { RunStore } from '../src/platform/store.js';

const root = fileURLToPath(new URL('../', import.meta.url));

async function main() {
  const tests = spawnSync(process.execPath, ['--test'], { cwd: root, encoding: 'utf8' });
  process.stdout.write(tests.stdout ?? '');
  process.stderr.write(tests.stderr ?? '');
  if (tests.status !== 0) throw new Error('Tests failed; review evidence was not generated.');
  const config = JSON.parse(await readFile(resolve(root, 'workspace.demo.json'), 'utf8'));
  const temporary = await mkdtemp(join(tmpdir(), 'swft-review-'));
  try {
    const store = new RunStore(temporary); await store.init();
    const engine = new IntegrationEngine({ config, store });
    const healthy = await engine.run();
    engine.scenario = 'schema-drift';
    const drift = await engine.run();
    const regressionDetected = drift.providers.some((p) => p.alerts.some((a) => a.type === 'response-fields-removed'));
    if (!healthy.passed || drift.passed || !regressionDetected) throw new Error('Review scenario expectations were not met.');
    const summary = {
      evidenceId: randomUUID(), generatedAt: new Date().toISOString(),
      purpose: 'SWFT technical feedback', mode: 'synthetic-only',
      nodeVersion: process.version, platform: process.platform,
      dependencyLockSha256: createHash('sha256').update(await readFile(resolve(root, 'package-lock.json'))).digest('hex'),
      testsPassed: true,
      expectationsMet: true,
      scenarios: [healthy, drift].map((run) => ({
        scenario: run.scenario, runId: run.id, passed: run.passed,
        providers: run.providers.map((p) => ({ id: p.id, summary: p.summary,
          mappingStatus: p.report.mappingStatus, alerts: p.alerts }))
      })),
      limitations: ['Synthetic evidence does not establish live API compatibility.',
        'API product, field units and partner requirements require SWFT confirmation.']
    };
    const output = resolve(root, 'review-output'); await mkdir(output, { recursive: true });
    await writeFile(join(output, 'review-summary.json'), JSON.stringify(summary, null, 2) + '\n');
    await writeFile(join(output, 'REVIEW_RESULTS.md'), [
      '# SWFT review evidence', '', `Evidence ID: ${summary.evidenceId}`, `Generated: ${summary.generatedAt}`,
      `Node: ${summary.nodeVersion} (${summary.platform})`, 'Mode: synthetic-only; no provider requests.', '',
      '| Check | Expected | Observed |', '| --- | --- | --- |',
      '| Automated tests | Pass | Pass |', '| Healthy scenario | Pass | Pass |',
      '| Schema-drift scenario | Fail validation | Fail validation |',
      '| Removed-field alert | Detected | Detected |', '',
      'The review workflow passed because both normal and intentionally failing behavior matched expectations.', '',
      'This result does not verify live SWFT or Bridgers compatibility. Review docs/API_CONTRACT_REVIEW.md and return docs/FEEDBACK.md.', '',
      `Dependency lock SHA-256: ${summary.dependencyLockSha256}`, ''
    ].join('\n'));
    console.log(`Review expectations met. Evidence: ${output}`);
  } finally { await rm(temporary, { recursive: true, force: true }); }
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
