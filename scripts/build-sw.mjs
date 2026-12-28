// Writes dist/sw.js: src/platform/sw.js with the list of built files, the hash of each, and a name for all of it together.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const sha = (data) => createHash('sha256').update(data);
const source = readFileSync(new URL('../src/platform/sw.js', import.meta.url), 'utf8');
const files = Object.fromEntries(
  readdirSync('dist', { recursive: true })
    .map((f) => String(f).replaceAll('\\', '/'))
    .filter((f) => statSync(join('dist', f)).isFile() && !f.endsWith('.map') && f !== 'sw.js')
    .sort()
    .map((f) => [f === 'index.html' ? '/' : `/${f}`, `sha256-${sha(readFileSync(join('dist', f))).digest('base64')}`]),
);
if (!files['/']) throw new Error('Nothing in dist. Build first.');
const list = JSON.stringify(files, null, 2);
// A change to the worker alone counts as well, or two workers would share one store.
const version = sha(source + list).digest('hex').slice(0, 12);
writeFileSync('dist/sw.js', source.replace('__FILES__', () => list).replace('__VERSION__', JSON.stringify(version)));
console.log(`Service worker ${version} with ${Object.keys(files).length} files.`);
