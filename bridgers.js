import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { SwftClient, demoClient, runLab, markdownReport, validateConfig } from './src/lab.js';
import { BridgersClient, runBridgersLab } from './src/bridgers.js';

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    console.log('Usage: node bridgers.js [--demo] [--config FILE] [--out DIRECTORY]');
    return;
  }
  let demo = false;
  let configPath = 'config.json';
  let outputPath = 'reports';
  for (let index = 0; index < args.length; index++) {
    const arg = args[index];
    if (arg === '--demo') demo = true;
    else if (['--config', '--out'].includes(arg) && args[index + 1] && !args[index + 1].startsWith('--')) {
      const value = args[++index];
      if (arg === '--config') configPath = value;
      else outputPath = value;
    } else throw new Error('Unknown argument or missing value. Use --help.');
  }
  const config = validateConfig(JSON.parse(await readFile(resolve(configPath), 'utf8')));
  const isBridgers = config.provider === 'bridgers';
  if (config.provider && !['bridgers', 'swft'].includes(config.provider)) throw new Error('Unsupported provider.');
  if (demo && isBridgers) throw new Error('Demo mode supports the SWFT example config only.');
  const baseUrl = isBridgers ? process.env.BRIDGERS_API_BASE : process.env.SWFT_BASE_URL;
  const sourceFlag = isBridgers ? process.env.BRIDGERS_SOURCE_FLAG : process.env.SWFT_SOURCE_FLAG;
  if (!demo && !baseUrl) {
    throw new Error('Set SWFT_BASE_URL to the endpoint confirmed by your SWFT integration team, or use --demo.');
  }
  if (!demo && !sourceFlag) throw new Error('Set the provider source flag supplied by your integration team.');
  const Client = isBridgers ? BridgersClient : SwftClient;
  const client = demo ? demoClient() : new Client({ baseUrl, sourceFlag, timeoutMs: config.timeoutMs });
  const report = isBridgers ? await runBridgersLab(config, client) : await runLab(config, client, demo ? 'demo (synthetic data)' : 'live');
  const directory = resolve(outputPath);
  await mkdir(directory, { recursive: true });
  const stem = `report-${report.generatedAt.replace(/[:.]/g, '-')}`;
  await writeFile(resolve(directory, `${stem}.json`), JSON.stringify(report, null, 2) + '\n');
  await writeFile(resolve(directory, `${stem}.md`), markdownReport(report));
  console.log(`${report.passed ? 'PASS' : 'FAIL'}: ${report.quotes.length} pairs checked. Mode: ${report.mode}`);
  console.log(`Reports: ${directory}`);
  if (!report.passed) process.exitCode = 1;
}

main().catch(() => {
  console.error('Unable to run diagnostics. Check CLI arguments, config, file permissions, provider API host and source flag. Use --help for usage.');
  process.exitCode = 1;
});
