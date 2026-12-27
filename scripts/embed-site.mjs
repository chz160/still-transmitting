// Writes worker/site.gen.js, which imports every built file so that the site ships inside the Worker script.
// Why not Workers static assets: see "Site files are embedded" in docs/DECISIONS.md.
import { createHash } from 'node:crypto';
import { cpSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const out = 'worker/site';
rmSync(out, { recursive: true, force: true });
const files = readdirSync('dist', { recursive: true }).map(String).filter((f) => statSync(join('dist', f)).isFile() && !f.endsWith('.map'));
let imports = '';
let entries = '';
files.forEach((file, i) => {
  const path = file.replaceAll('\\', '/');
  const bytes = readFileSync(join('dist', file));
  cpSync(join('dist', file), join(out, `${i}.bin`));
  imports += `import f${i} from './site/${i}.bin';\n`;
  entries += `  ${JSON.stringify(`/${path}`)}: { body: f${i}, etag: '"${createHash('sha256').update(bytes).digest('hex').slice(0, 20)}"' },\n`;
});
writeFileSync('worker/site.gen.js', `${imports}export const files = {\n${entries}};\n`);
console.log(`Embedded ${files.length} files.`);
