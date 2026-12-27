// Fails when the compressed first load is over budget. Everything in dist counts, because the service worker fetches it all.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

const budgets = JSON.parse(readFileSync('docs/budgets.json', 'utf8'));
const files = readdirSync('dist', { recursive: true })
  .map((f) => join('dist', String(f)))
  .filter((f) => statSync(f).isFile() && !f.endsWith('.map'));

let total = 0;
for (const file of files) {
  const size = gzipSync(readFileSync(file)).length;
  total += size;
  console.log(`${(size / 1024).toFixed(1).padStart(8)} KB  ${file}`);
}
console.log(`${(total / 1024).toFixed(1).padStart(8)} KB  total, budget ${(budgets.firstLoadBytes / 1024).toFixed(0)} KB`);
if (total > budgets.firstLoadBytes) {
  console.error('First load is over budget.');
  process.exit(1);
}
