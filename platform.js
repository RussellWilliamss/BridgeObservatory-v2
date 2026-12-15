import { readFile } from 'node:fs/promises';
import { RunStore } from './src/platform/store.js';
import { IntegrationEngine } from './src/platform/engine.js';
import { createDashboard } from './src/platform/server.js';

async function main() {
  const args = process.argv.slice(2);
  const options = { mode: 'demo', scenario: 'healthy', config: 'workspace.demo.json', data: 'data/runs', port: 4173, once: false };
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--once') options.once = true;
    else if (arg === '--live') options.mode = 'live';
    else if (['--config', '--data', '--port', '--scenario'].includes(arg) && args[i + 1] && !args[i + 1].startsWith('--')) options[arg.slice(2)] = args[++i];
    else throw new Error('Usage: node platform.js [--once] [--live --config FILE] [--scenario healthy|outage|schema-drift] [--port PORT] [--data DIRECTORY]');
  }
  if (!Number.isInteger(Number(options.port)) || Number(options.port) < 1 || Number(options.port) > 65535) throw new Error('Invalid port.');
  if (options.mode === 'live' && !args.includes('--config')) throw new Error('Live mode requires an explicit workspace config.');
  const config = JSON.parse(await readFile(options.config, 'utf8'));
  const store = new RunStore(options.data);
  await store.init();
  const engine = new IntegrationEngine({ config, store, mode: options.mode, scenario: options.scenario });
  engine.on('event', (event) => console.log(JSON.stringify(event)));
  if (options.once) {
    const run = await engine.run();
    console.log(`Run ${run.id}: ${run.passed ? 'PASS' : 'FAIL'} (${run.mode})`);
    if (!run.passed) process.exitCode = 1;
    return;
  }
  const server = createDashboard({ engine, store });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(Number(options.port), '127.0.0.1', resolve); });
  console.log(`Dashboard: http://127.0.0.1:${options.port} | Mode: ${options.mode}`);
  let stopping = false;
  let timer;
  const tick = async () => {
    try { await engine.run(); }
    catch { console.error('Diagnostic cycle failed. Check data directory permissions.'); }
    if (!stopping) timer = setTimeout(tick, config.intervalMs);
  };
  const stop = async () => {
    if (stopping) return;
    stopping = true;
    clearTimeout(timer);
    server.closeStreams();
    server.close();
    await engine.active?.catch(() => {});
  };
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
  await tick();
}

main().catch((error) => { console.error(error.message.startsWith('Usage:') ? error.message : 'Platform startup failed. Check configuration, mode, port and data directory.'); process.exitCode = 1; });
