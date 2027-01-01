import { readUpTo } from '../src/platform/backupBody.ts';
import { MOST_BYTES, playIn, type Play } from '../src/platform/playsBody.ts';
import { askerOf, type BackupEnv } from './backup.ts';

/**
 * `/api/plays`: how far games get. "Play statistics" in docs/ARCHITECTURE.md has the whole picture. It shares neither the database nor the limiter of the backups, so nothing that happens here
 * keeps anybody from a backup. Nothing in here writes a log or keeps anything about the request itself. The address of whoever asks goes to the limiter, which forgets it after a minute.
 */

export interface PlaysEnv {
  PLAYS: BackupEnv['DB'];
  PLAYS_LIMITER: BackupEnv['LIMITER'];
}

const HOUR = 3_600_000;
/**
 * Anybody can send made-up games to an open address, and all databases of the account share what the free plan writes and reads in a day (100,000 and 5 million rows). So this is the most that is let in.
 * A message writes two rows, and only a new game looks at the whole table: on the worst day about 7% of the one and 5% of the other. The preview and production have these limits each, so for the account it is
 * twice that: 14% and 10%. Four hours of play are about 50 messages.
 */
export const MOST = {
  /** In a day, by UTC. */
  messages: 3000,
  /** The same for games that nobody has heard of, whether there was room for them or not. */
  fresh: 100,
  games: 1000,
  /** Days after which a game goes that nobody has gone on with. */
  days: 365,
} as const;

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const answer = (body: object, status = 200, headers = {}) => Response.json(body, { status, headers: { ...HEADERS, ...headers } });
const no = (error: string, status: number, headers = {}) => answer({ error }, status, headers);

async function keep(db: PlaysEnv['PLAYS'], play: Play): Promise<Response> {
  const hour = Math.floor(Date.now() / HOUR);
  const day = Math.floor(hour / 24);
  const first = (sql: string, ...values: unknown[]) => db.prepare(sql).bind(...values).first();
  // First of all, so that beyond the limit nothing but this one row is looked at.
  if (!(await first('INSERT INTO days (day, messages, fresh) VALUES (?1, 1, 0) ON CONFLICT (day) DO UPDATE SET messages = messages + 1 WHERE messages < ?2 RETURNING 1 AS done', day, MOST.messages)))
    return no('full', 429);
  const body = JSON.stringify(play);
  if (await first('UPDATE plays SET last = ?2, n = ?3, body = ?4 WHERE id = ?1 AND n < ?3 RETURNING 1 AS done', play.id, hour, play.n, body)) return answer({ ok: true });
  // The same one again, or one that was overtaken on its way.
  if (await first('SELECT 1 AS there FROM plays WHERE id = ?1', play.id)) return answer({ ok: true });
  if (!(await first('UPDATE days SET fresh = fresh + 1 WHERE day = ?1 AND fresh < ?2 RETURNING 1 AS done', day, MOST.fresh))) return no('full', 429);
  await db.prepare('DELETE FROM plays WHERE last < ?1').bind(hour - MOST.days * 24).run();
  await db.prepare('DELETE FROM days WHERE day < ?1').bind(day - MOST.days).run();
  const done = await first(
    `INSERT INTO plays (id, first, last, n, body) SELECT ?1, ?2, ?2, ?3, ?4 WHERE (SELECT COUNT(*) FROM plays) < ?5
     ON CONFLICT (id) DO UPDATE SET last = excluded.last, n = excluded.n, body = excluded.body WHERE excluded.n > plays.n RETURNING 1 AS done`,
    play.id, hour, play.n, body, MOST.games,
  );
  return done ? answer({ ok: true }) : no('full', 429);
}

export async function plays(request: Request, env: PlaysEnv): Promise<Response> {
  if (request.method !== 'POST') return no('method', 405, { allow: 'POST' });
  // Browsers always say where a page comes from that sends something. Anything else can claim what it likes, so this only keeps other sites from using their visitors for it.
  if (request.headers.get('origin') !== new URL(request.url).origin) return no('origin', 403);
  if (request.headers.get('content-type') !== 'application/json') return no('type', 415);
  try {
    if (!(await env.PLAYS_LIMITER.limit({ key: askerOf(request) })).success) return no('busy', 429, { 'retry-after': '60' });
    if (Number(request.headers.get('content-length') ?? 0) > MOST_BYTES) return no('large', 413);
    const data = await readUpTo(request.body, MOST_BYTES);
    if (!data) return no('large', 413);
    let play: Play | null = null;
    try {
      play = playIn(JSON.parse(new TextDecoder().decode(data)));
    } catch {
      // Not even JSON.
    }
    return play ? await keep(env.PLAYS, play) : no('play', 400);
  } catch {
    return no('away', 503);
  }
}
