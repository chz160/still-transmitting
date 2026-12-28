import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { SAVE_VERSION, sumOf, type Saved } from '../../src/sim/save.ts';
import { backup, type BackupEnv } from '../../worker/backup.ts';

const MIGRATIONS = 'worker/migrations';

/** The server's own code on real SQLite with the real migrations, and a rate limiter that counts like the one in wrangler.jsonc, without ever forgetting. */
export function backupServer(limit = Infinity) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(`${MIGRATIONS}/${f}`, 'utf8'));
  const asked = new Map<string, number>();
  const statement = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...v: unknown[]) => statement(sql, v.map((o) => (o instanceof ArrayBuffer ? new Uint8Array(o) : (o as SQLInputValue)))),
    async first<T>(): Promise<T | null> {
      const row = db.prepare(sql).get(...values);
      // Like D1, which has no bytes in its answers, only lists of numbers.
      return row ? (Object.fromEntries(Object.entries(row).map(([k, v]) => [k, v instanceof Uint8Array ? [...v] : v])) as T) : null;
    },
    run: async () => db.prepare(sql).run(...values),
  });
  const env: BackupEnv = {
    DB: { prepare: (sql) => statement(sql) },
    LIMITER: {
      async limit({ key }) {
        asked.set(key, (asked.get(key) ?? 0) + 1);
        return { success: asked.get(key)! <= limit };
      },
    },
  };
  return {
    db,
    env,
    asked,
    rows: () => db.prepare('SELECT * FROM backups ORDER BY code_hash').all() as { code_hash: string; data: Uint8Array; updated_at: number; sum: string }[],
    call: (init: RequestInit = {}, url = 'https://game.test/api/backup') => backup(new Request(url, init), env),
  };
}
export type BackupServer = ReturnType<typeof backupServer>;

/** The save of a game version that does not exist yet. The server would not take it, so it has to be put into the table by hand. */
export function newerCopy(): string {
  const v = SAVE_VERSION + 1;
  const saved: Omit<Saved, 'sum'> = { n: 0, by: '', v, build: '2099-01-01 00:00', land: {}, text: JSON.stringify({ v, new: 'shape' }) };
  return JSON.stringify({ ...saved, sum: sumOf(saved) });
}
