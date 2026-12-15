import { spawnSync } from 'node:child_process';
import { lstat, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash, randomUUID } from 'node:crypto';
import { createZip } from './zip.js';

const root = fileURLToPath(new URL('../', import.meta.url));
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const allowedExtensions = new Set(['.js', '.html', '.css', '.md', '.yml']);

async function main() {
  const review = spawnSync(process.execPath, ['scripts/review.js'], { cwd: root, stdio: 'inherit' });
  if (review.status !== 0) throw new Error('Review failed; no archive created.');
  const entries = [];
  async function add(name) {
    const path = resolve(root, name);
    if (!(await lstat(path)).isFile()) throw new Error('Only regular files may be packaged.');
    entries.push({ name, data: await readFile(path) });
  }
  async function folder(name) {
    for (const child of await readdir(resolve(root, name), { withFileTypes: true })) {
      if (child.isSymbolicLink()) throw new Error('Linked files are not allowed in review packages.');
      const path = `${name}/${child.name}`;
      if (child.isDirectory()) await folder(path);
      else if (child.isFile() && allowedExtensions.has(extname(child.name))) await add(path);
    }
  }
  for (const name of ['START_HERE.md', 'README.md', 'THIRD_PARTY.md', 'package.json',
    'package-lock.json', 'platform.js', 'bridgers.js', 'workspace.demo.json', '.gitignore']) await add(name);
  for (const name of ['src', 'web', 'test', 'docs', 'scripts', '.github/workflows']) await folder(name);
  for (const name of ['review-output/REVIEW_RESULTS.md', 'review-output/review-summary.json']) await add(name);
  // Regenerate legacy CLI examples from synthetic fixtures, never from local configs.
  const workspace = JSON.parse(await readFile(join(root, 'workspace.demo.json'), 'utf8'));
  for (const [type, name] of [['swft', 'config.json'], ['bridgers', 'config.bridgers.json']]) {
    const config = workspace.providers.find((p) => p.type === type).config;
    entries.push({ name, data: Buffer.from(JSON.stringify({ ...config, provider: type }, null, 2) + '\n') });
  }
  entries.sort((a, b) => a.name.localeCompare(b.name));
  const manifest = { formatVersion: 1, purpose: 'SWFT technical review', evidenceMode: 'synthetic-only',
    generatedAt: new Date().toISOString(),
    files: entries.map(({ name, data }) => ({ path: name, bytes: data.length, sha256: sha256(data) })) };
  entries.push({ name: 'MANIFEST.json', data: Buffer.from(JSON.stringify(manifest, null, 2) + '\n') });
  const archive = createZip(entries);
  const directory = join(root, 'dist'); await mkdir(directory, { recursive: true });
  const filename = `bridge-observatory-swft-review-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID().slice(0, 8)}.zip`;
  const destination = join(directory, filename);
  await writeFile(destination, archive, { flag: 'wx' });
  await writeFile(`${destination}.sha256`, `${sha256(archive)}  ${filename}\n`, { flag: 'wx' });
  console.log(`Review archive: ${destination}`);
  console.log(`Files: ${entries.length}; SHA-256: ${sha256(archive)}`);
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
