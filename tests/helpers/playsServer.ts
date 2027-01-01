import { readdirSync, readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import type { Row } from '../../scripts/playsTable.ts';
import type { Play } from '../../src/platform/playsBody.ts';
import { plays, type PlaysEnv } from '../../worker/plays.ts';

const MIGRATIONS = 'worker/plays-migrations';
export const AT = 'https://game.test';

/** The server's own code for the play statistics on real SQLite with the real migrations, like `backupServer`. */
export function playsServer(limit = Infinity) {
  const db = new DatabaseSync(':memory:');
  for (const f of readdirSync(MIGRATIONS).sort()) db.exec(readFileSync(`${MIGRATIONS}/${f}`, 'utf8'));
  const asked = new Map<string, number>();
  /** Statements that were run, so that a test sees what a request costs. */
  const ran: string[] = [];
  const statement = (sql: string, values: SQLInputValue[] = []) => ({
    bind: (...v: unknown[]) => statement(sql, v as SQLInputValue[]),
    async first<T>(): Promise<T | null> {
      ran.push(sql);
      return (db.prepare(sql).get(...values) as T | undefined) ?? null;
    },
    async run() {
      ran.push(sql);
      return db.prepare(sql).run(...values);
    },
  });
  const env: PlaysEnv = {
    PLAYS: { prepare: (sql) => statement(sql) },
    PLAYS_LIMITER: {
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
    ran,
    rows: () => db.prepare('SELECT * FROM plays ORDER BY first, id').all() as unknown as Row[],
    /** What is known of each game. */
    games: () => (db.prepare('SELECT body FROM plays ORDER BY first, id').all() as { body: string }[]).map((r) => JSON.parse(r.body) as Play),
    call: (init: RequestInit = {}, url = `${AT}/api/plays`) => plays(new Request(url, init), env),
    send: (play: unknown, more: Record<string, string> = {}) => plays(new Request(`${AT}/api/plays`, { method: 'POST', headers: { origin: AT, 'content-type': 'application/json', ...more }, body: typeof play === 'string' ? play : JSON.stringify(play) }), env),
  };
}
export type PlaysServer = ReturnType<typeof playsServer>;
