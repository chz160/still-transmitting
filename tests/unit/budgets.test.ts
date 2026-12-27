import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const script = resolve('scripts/check-budgets.mjs');
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'budgets-'));
  mkdirSync(join(dir, 'docs'));
  mkdirSync(join(dir, 'dist/assets'), { recursive: true });
  writeFileSync(join(dir, 'docs/budgets.json'), '{ "firstLoadBytes": 20000 }');
  writeFileSync(join(dir, 'dist/index.html'), '<p>hello');
});
afterEach(() => rmSync(dir, { recursive: true }));

const check = () => spawnSync('node', [script], { cwd: dir, encoding: 'utf8' });

describe('the bundle check', () => {
  it('passes under the limit, measuring compressed size and leaving source maps out', () => {
    writeFileSync(join(dir, 'dist/assets/a.js'), 'x'.repeat(500_000));
    writeFileSync(join(dir, 'dist/assets/a.js.map'), randomBytes(50_000));
    expect(check()).toMatchObject({ status: 0 });
  });

  it('fails when all files together are over it', () => {
    writeFileSync(join(dir, 'dist/assets/a.js'), randomBytes(11_000));
    expect(check().status).toBe(0);
    writeFileSync(join(dir, 'dist/assets/b.js'), randomBytes(11_000));
    expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining('over budget') });
  });

  it('fails when there is no build or no limit', () => {
    writeFileSync(join(dir, 'docs/budgets.json'), '{}');
    expect(check().status).toBe(1);
    writeFileSync(join(dir, 'docs/budgets.json'), '{ "firstLoadBytes": 20000 }');
    rmSync(join(dir, 'dist/index.html'));
    expect(check()).toMatchObject({ status: 1, stderr: expect.stringContaining('Build first') });
  });
});
