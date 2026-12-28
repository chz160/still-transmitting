import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';

const script = resolve('scripts/build-sw.mjs');
let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'sw-'));
  mkdirSync(join(dir, 'dist/assets'), { recursive: true });
  writeFileSync(join(dir, 'dist/index.html'), '<p>hello');
  writeFileSync(join(dir, 'dist/assets/x-1.js'), 'play()');
  writeFileSync(join(dir, 'dist/assets/x-1.js.map'), '{}');
});
afterEach(() => rmSync(dir, { recursive: true }));

/** Builds, and returns the list and the name of the store. */
function build(): { files: Record<string, string>; name: string } {
  expect(spawnSync('node', [script], { cwd: dir, encoding: 'utf8' })).toMatchObject({ status: 0 });
  const text = readFileSync(join(dir, 'dist/sw.js'), 'utf8');
  expect(text).not.toMatch(/__[A-Z]+__/);
  return { files: JSON.parse(/const FILES = (\{[^}]*\})/.exec(text)![1]!) as Record<string, string>, name: /const CACHE = PREFIX \+ "(\w+)"/.exec(text)![1]! };
}

it('lists every built file with its hash, but neither source maps nor itself', () => {
  build();
  // A second time, when there is a worker from before.
  const { files } = build();
  expect(Object.keys(files).sort()).toEqual(['/', '/assets/x-1.js']);
  expect(files['/assets/x-1.js']).toBe(`sha256-${createHash('sha256').update('play()').digest('base64')}`);
});

it('gives the same files the same name, and any other file a new one', () => {
  const { name } = build();
  expect(build().name).toBe(name);
  writeFileSync(join(dir, 'dist/index.html'), '<p>hello!');
  expect(build().name).not.toBe(name);
});

it('fails without a build', () => {
  rmSync(join(dir, 'dist/index.html'));
  expect(spawnSync('node', [script], { cwd: dir }).status).toBe(1);
});
