import { backup } from './backup.ts';
import { plays } from './plays.ts';
import { serveSite } from './site.ts';
import { files } from './site.gen.js';

interface Env {
  DB: D1Database;
  LIMITER: RateLimit;
  PLAYS: D1Database;
  PLAYS_LIMITER: RateLimit;
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' } });

export default {
  async fetch(request, env): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === '/api/health') return json({ ok: true });
    if (pathname === '/api/backup') return backup(request, env);
    if (pathname === '/api/plays') return plays(request, env);
    if (pathname.startsWith('/api/')) return json({ error: 'not found' }, 404);
    return serveSite(request, files);
  },
} satisfies ExportedHandler<Env>;
