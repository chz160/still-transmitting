import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';

// Files that are kept out of the even split and then not run on their own would never run again, and nobody would see it.
test('every file of browser tests runs in one part of CI', () => {
  const yml = readFileSync('.github/workflows/ci.yml', 'utf8');
  const parts = /part: \[(.*)\]/.exec(yml)![1]!.split(', ');
  const apart = /APART: (.*)/.exec(yml)![1]!.split('|');
  const shards = parts.filter((p) => /^\d+$/.test(p));
  expect(parts.filter((p) => !shards.includes(p))).toEqual(apart);
  expect(shards).toEqual(shards.map((_, i) => `${i + 1}`));
  // Word for word: a wrong condition or a wrong number of parts leaves tests out while every job stays green.
  expect(yml).toContain(`
      - if: \${{ !contains(env.APART, matrix.part) }}
        run: npm run test:e2e -- --grep-invert "(\${APART})\\.spec" --shard=\${{ matrix.part }}/${shards.length}
      - if: \${{ contains(env.APART, matrix.part) }}
        run: npm run test:e2e -- "/\${{ matrix.part }}\\.spec"
`);
  const files = readdirSync('tests/e2e').filter((f) => f.endsWith('.spec.ts'));
  // Each takes out its own file and no other whose name ends alike.
  for (const name of apart) expect(files.filter((f) => f.includes(`${name}.spec`))).toEqual([`${name}.spec.ts`]);
});
