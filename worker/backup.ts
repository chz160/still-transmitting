import { isPlain, MOST_PACKED, PACKED_TYPE, readUpTo, unpack } from '../src/platform/backupBody.ts';
import { isCode } from '../src/platform/backupCode.ts';
import { isSaved, SAVE_VERSION, sumOf, type Saved } from '../src/sim/save.ts';

/**
 * `/api/backup`: copies of saves, each under a code that a phone has made up. "Cloud backup" in docs/ARCHITECTURE.md has the whole picture.
 * The code comes in the `authorization` header and never leaves this file except as a hash. Nothing in here writes a log. Cloudflare's own logs
 * (`observability` in wrangler.jsonc) hold the headers of a request but blank out this one, because its name contains "auth". Send the code in no other place.
 */

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<unknown>;
}
/** What this needs of D1 and of the rate limiter. The tests put real SQLite behind it. */
export interface BackupEnv {
  DB: { prepare(sql: string): Statement };
  LIMITER: { limit(of: { key: string }): Promise<{ success: boolean }> };
}

const DAY = 86_400_000;
/** Days after which a copy goes that was not renewed. The player is told "half a year". */
export const KEEP_DAYS = 183;
/** Outdated copies that one backup clears away on its way in. More than one, so that they become fewer. */
const CLEAR = 20;
/**
 * How many copies there may be whose hash begins with the same two digits. Hashes are spread evenly, so this holds the whole table to 256 times as
 * many, which at `MOST_PACKED` each stays below the 500 MB of a D1 database, and counting never reads more than these few rows.
 */
export const PER_SHELF = 20;

const FIELDS = 'build,by,land,n,sum,text,v';
const SUM = /^[0-9a-f]{16}$/;

const HEADERS = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' };
const answer = (body: object, status = 200, headers = {}) => Response.json(body, { status, headers: { ...HEADERS, ...headers } });
/** The words that the game knows (`Failure` in src/platform/backup.ts). They say what went wrong, never why. */
const no = (error: string, status: number, headers = {}) => answer({ error }, status, headers);

/** Who is asking, for the rate limiter only. It counts for a minute in memory, and nothing in here writes the address down. */
export function askerOf(request: Request): string {
  const ip = request.headers.get('cf-connecting-ip') ?? '';
  if (!ip.includes(':')) return ip || 'nobody';
  // A single line has at least 2^64 addresses of the newer kind, all with the same first half.
  const [front, back = ''] = ip.split('::') as [string, string?];
  const [a, b] = [front, back].map((s) => s.split(':').filter(Boolean)) as [string[], string[]];
  const all = ip.includes('::') ? [...a, ...Array<string>(Math.max(0, 8 - a.length - b.length)).fill('0'), ...b] : a;
  return all.slice(0, 4).map((s) => s.toLowerCase().replace(/^0+(?=.)/, '')).join(':');
}

async function hashOf(code: string): Promise<string> {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
  return [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

const isObject = (o: unknown): o is Record<string, unknown> => typeof o === 'object' && o !== null && !Array.isArray(o);

/** The save in a body, if the game could have written it: the wrapper with nothing else in it, the right checksum, and a state of a version that exists. */
export function savedIn(text: string): Saved | null {
  try {
    const o = JSON.parse(text) as unknown;
    if (!isObject(o) || Object.keys(o).sort().join() !== FIELDS || !isSaved(o)) return null;
    const { v, by, build, land, sum } = o;
    if (v < 1 || v > SAVE_VERSION || !/^[a-z0-9]{0,16}$/.test(by) || typeof build !== 'string' || build.length > 32) return null;
    if (!isObject(land) || !Object.entries(land).every(([area, print]) => area.length <= 32 && typeof print === 'string' && SUM.test(print))) return null;
    if (sum !== sumOf(o)) return null;
    const s = JSON.parse(o.text) as unknown;
    if (!isObject(s) || s.v !== v || !Number.isSafeInteger(s.tick) || !Number.isFinite(s.seed) || !isObject(s.player) || !isObject(s.nodes) || !isPlain(s)) return null;
    return Array.isArray(s.structures) && Array.isArray(s.drops) && Array.isArray(s.kept) ? o : null;
  } catch {
    return null;
  }
}

async function keep(request: Request, db: BackupEnv['DB'], hash: string): Promise<Response> {
  if (request.headers.get('content-type') !== PACKED_TYPE) return no('type', 415);
  const replaces = request.headers.get('x-replaces') ?? '';
  if (replaces && !SUM.test(replaces)) return no('save', 400);
  if (Number(request.headers.get('content-length') ?? 0) > MOST_PACKED) return no('large', 413);
  const data = await readUpTo(request.body, MOST_PACKED);
  if (!data) return no('large', 413);
  const text = await unpack(data).catch(() => '');
  if (text === null) return no('large', 413);
  const saved = savedIn(text);
  if (!saved) return no('save', 400);

  const today = Math.floor(Date.now() / DAY);
  await db.prepare('DELETE FROM backups WHERE code_hash IN (SELECT code_hash FROM backups WHERE updated_at < ?1 ORDER BY updated_at LIMIT ?2)').bind(today - KEEP_DAYS, CLEAR).run();
  // All in one statement, so that two phones cannot get in between. A copy is replaced only by who knows it, or by itself if the answer got lost.
  const done = await db
    .prepare(
      `INSERT INTO backups (code_hash, data, updated_at, sum)
       SELECT ?1, ?2, ?3, ?4
       WHERE EXISTS (SELECT 1 FROM backups WHERE code_hash = ?1)
          OR (SELECT COUNT(*) FROM backups WHERE code_hash >= ?5 AND code_hash < ?5 || 'g') < ?6
       ON CONFLICT (code_hash) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at, sum = excluded.sum
         WHERE backups.sum IN (?4, ?7)
       RETURNING 1 AS done`,
    )
    .bind(hash, data.buffer, today, saved.sum, hash.slice(0, 2), PER_SHELF, replaces)
    .first();
  if (done) return answer({ ok: true });
  const there = await db.prepare('SELECT sum FROM backups WHERE code_hash = ?1').bind(hash).first<{ sum: string }>();
  return there ? answer({ error: 'other', sum: there.sum }, 409) : no('full', 507);
}

export async function backup(request: Request, env: BackupEnv): Promise<Response> {
  const { method } = request;
  // Also turns away other sites: their browser asks with OPTIONS first.
  if (method !== 'GET' && method !== 'PUT' && method !== 'DELETE') return no('method', 405, { allow: 'GET, PUT, DELETE' });
  try {
    if (!(await env.LIMITER.limit({ key: askerOf(request) })).success) return no('busy', 429, { 'retry-after': '60' });
    const code = /^Bearer (\S+)$/.exec(request.headers.get('authorization') ?? '')?.[1] ?? '';
    // The same words for one that cannot be and one that is not there.
    if (!isCode(code)) return no('unknown', 404);
    const hash = await hashOf(code);
    if (method === 'PUT') return await keep(request, env.DB, hash);
    if (method === 'DELETE') {
      const gone = await env.DB.prepare('DELETE FROM backups WHERE code_hash = ?1 RETURNING 1 AS done').bind(hash).first();
      return gone ? answer({ ok: true }) : no('unknown', 404);
    }
    // D1 hands out bytes as a list of numbers.
    const row = await env.DB.prepare('SELECT data FROM backups WHERE code_hash = ?1').bind(hash).first<{ data: number[] }>();
    return row ? new Response(new Uint8Array(row.data), { headers: { ...HEADERS, 'content-type': PACKED_TYPE } }) : no('unknown', 404);
  } catch {
    // Whatever it was is nobody's business out there, and may name the hash.
    return no('away', 503);
  }
}
