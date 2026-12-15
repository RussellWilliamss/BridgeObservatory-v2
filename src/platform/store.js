import { mkdir, readFile, readdir, rename, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export const digest = (value) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const validId = /^[a-f0-9-]{36}$/;

export class RunStore {
  constructor(directory) { this.directory = resolve(directory); }
  async init() { await mkdir(this.directory, { recursive: true }); }
  async save(run) {
    if (!validId.test(run.id)) throw new Error('Invalid run identifier.');
    const record = { version: 1, checksum: digest(run), run };
    const target = resolve(this.directory, `${run.id}.json`);
    const temporary = `${target}.${randomUUID()}.tmp`;
    await writeFile(temporary, JSON.stringify(record, null, 2) + '\n', { flag: 'wx' });
    await rename(temporary, target);
    return record;
  }
  async read(id) {
    if (!validId.test(id)) return null;
    try {
      const record = JSON.parse(await readFile(resolve(this.directory, `${id}.json`), 'utf8'));
      if (record.version !== 1 || record.run.id !== id || digest(record.run) !== record.checksum) throw new Error('Run integrity check failed.');
      return record.run;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  async list(limit = 50) {
    const names = (await readdir(this.directory)).filter((name) => validId.test(name.replace(/\.json$/, '')) && name.endsWith('.json'));
    const runs = [];
    let corruptRecords = 0;
    for (const name of names) {
      try { const run = await this.read(name.slice(0, -5)); if (run) runs.push(run); }
      catch { corruptRecords++; }
    }
    runs.sort((a, b) => b.startedAt.localeCompare(a.startedAt));
    return { runs: runs.slice(0, limit), corruptRecords };
  }
}
