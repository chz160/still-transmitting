// Fails when the compressed first load is over budget. Everything in dist counts, because the service worker fetches it all.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const limit = JSON.parse(readFileSync('docs/budgets.json', 'utf8')).firstLoadBytes;
// A missing or misspelled limit would otherwise pass every build: nothing is greater than undefined.
if (!(limit > 0)) fail('docs/budgets.json has no firstLoadBytes.');
if (!existsSync('dist/index.html')) fail('Nothing to measure in dist. Build first.');

const files = readdirSync('dist', { recursive: true })
  .map((f) => join('dist', String(f)))
  .filter((f) => statSync(f).isFile() && !f.endsWith('.map'))
  .map((file) => ({ file, size: gzipSync(readFileSync(file)).length }))
  .sort((a, b) => b.size - a.size);

const kb = (bytes) => (bytes / 1024).toFixed(1).padStart(8);
for (const { file, size } of files) console.log(`${kb(size)} KB  ${file}`);
const total = files.reduce((sum, f) => sum + f.size, 0);
console.log(`${kb(total)} KB  total, ${((100 * total) / limit).toFixed(0)}% of the ${(limit / 1024).toFixed(0)} KB budget`);
if (total > limit) fail(`First load is over budget by ${kb(total - limit).trim()} KB.`);

function fail(why) {
  console.error(why);
  process.exit(1);
}
