import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { versionOf } from '../../scripts/version.ts';

let dir: string;
let repo: string;
const now = new Date('2027-01-02T03:04:05Z');
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=x', '-c', 'user.email=x@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, GIT_COMMITTER_DATE: '2026-12-29T10:09:09-06:00' } }).trim();

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'version-'));
  repo = join(dir, 'repo');
  mkdirSync(repo);
  git('init', '-q');
  for (const n of ['1', '2']) {
    writeFileSync(join(repo, 'game'), n);
    git('add', '.');
    git('commit', '-q', '-m', n);
  }
});
afterEach(() => rmSync(dir, { recursive: true }));

it('is the beginning of the commit and its time, whenever it is built', () => {
  const v = versionOf(repo, now);
  expect(v).toEqual({ label: git('rev-parse', 'HEAD').slice(0, 7), time: '2026-12-29 16:09' });
  expect(versionOf(repo)).toEqual(v);
  // Which is how the commit is found.
  expect(git('rev-parse', v.label)).toBe(git('rev-parse', 'HEAD'));
});

it('is the same in a shallow clone, as CI makes them, whatever git takes for a short name there', () => {
  const v = versionOf(repo, now);
  git('clone', '-q', '--depth', '1', `file://${repo}`, join(dir, 'shallow'));
  git('config', 'core.abbrev', '12');
  expect(versionOf(join(dir, 'shallow'), now)).toEqual(v);
  expect(versionOf(repo, now)).toEqual(v);
});

it('says that something was changed since the commit', () => {
  const { label } = versionOf(repo, now);
  writeFileSync(join(repo, 'new'), '');
  expect(versionOf(repo, now)).toEqual({ label: `${label}+`, time: '2027-01-02 03:04' });
});

it('is not known without git, also inside a repository that is another one', () => {
  cpSync(repo, join(dir, 'copy'), { recursive: true });
  rmSync(join(dir, 'copy/.git'), { recursive: true });
  expect(versionOf(join(dir, 'copy'), now)).toEqual({ label: '', time: '2027-01-02 03:04' });
  mkdirSync(join(repo, 'inside'));
  writeFileSync(join(repo, 'inside/game'), '');
  expect(versionOf(join(repo, 'inside'), now).label).toBe('');
});
