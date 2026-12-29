import { execFileSync } from 'node:child_process';

/** How many characters of the commit are told. Git's own short form grows with what is in the clone, so a shallow one would give another. */
const LENGTH = 7;

/**
 * Which version this folder is. `label` is the beginning of the commit, with a + if something has been changed since, or empty if there is no telling.
 * `time` puts versions in order, as "2026-12-29 16:09" in UTC. Two builds of the same commit get the same, or phones would load a new version that is none.
 */
export function versionOf(dir: string, now = new Date()): { label: string; time: string } {
  const git = (...args: string[]) => execFileSync('git', ['-c', 'log.showSignature=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  const say = (t: Date) => t.toISOString().slice(0, 16).replace('T', ' ');
  try {
    // A copy without its history that lies in somebody else's repository would get the commits of that one.
    if (git('rev-parse', '--show-prefix')) throw new Error('not a repository of its own');
    const [commit, seconds] = git('log', '-1', '--format=%H %ct').split(' ') as [string, string];
    const changed = git('status', '--porcelain') !== '';
    return { label: commit.slice(0, LENGTH) + (changed ? '+' : ''), time: say(changed ? now : new Date(Number(seconds) * 1000)) };
  } catch {
    return { label: '', time: say(now) };
  }
}
