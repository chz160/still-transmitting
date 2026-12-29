import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { serveSite, type SiteFile } from '../../worker/site.ts';
import type { BackupServer } from './backupServer.ts';

type Files = Record<string, SiteFile>;
/** What goes wrong with a file: the server says no, the connection breaks in the middle of it, or no answer ever comes. */
export type Fault = 'refuse' | 'cut' | 'hang';

/** What the settings page says in a version of the test's own. */
export const labelOf = (name: string) => `Version ${name.repeat(7)}`;

/** The build in dist as if it were another version: `window.__version` and the settings page say which, and no script has the name that it has in another one. */
function version(name: string): Files {
  const dir = mkdtempSync(join(tmpdir(), 'site-'));
  cpSync('dist', join(dir, 'dist'), { recursive: true });
  const at = (f: string) => join(dir, 'dist', f);
  const html = readFileSync(at('index.html'), 'utf8');
  const script = /assets\/[^"]+\.js/.exec(html)![0];
  const code = readFileSync(at(script), 'utf8');
  const label = /Version (?:[0-9a-f]{7}\+?|unknown)(?=<)/;
  if (!label.test(code)) throw new Error('The script does not say which version it is.');
  writeFileSync(at(`assets/index-${name}.js`), `${code.replace(label, labelOf(name))}\nwindow.__version = '${name}';\n`);
  rmSync(at(script));
  writeFileSync(at('index.html'), html.replace(script, `assets/index-${name}.js`));
  execFileSync('node', [resolve('scripts/build-sw.mjs')], { cwd: dir });
  const files: Files = {};
  for (const f of readdirSync(at(''), { recursive: true }).map(String)) {
    if (!statSync(at(f)).isFile()) continue;
    const bytes = readFileSync(at(f));
    files[`/${f}`] = { body: new Uint8Array(bytes).buffer, etag: `"${name}-${f}"` };
  }
  rmSync(dir, { recursive: true });
  return files;
}

/** A server of the test's own, with the code of the real one, that can publish another version, fail and go away. */
export class Site {
  /** By path. `*` stands for everything. */
  readonly faults = new Map<string, Fault>();
  /** By path: files that come only after this. */
  readonly holds = new Map<string, Promise<void>>();
  /** What was asked for, with the method in front. */
  readonly asked: string[] = [];
  /** Answers for /api/backup. */
  backup: BackupServer | null = null;
  /**
   * What somebody between the server and the browser writes into the start page, at the end of its body. The live site has Cloudflare do that for its statistics: only for who asks for
   * a page (`accept: text/html`), so not for the service worker, and without the etag, which no longer fits.
   */
  added = '';
  private files: Files = {};
  private server = createServer((req, res) => {
    const { pathname } = new URL(req.url!, 'http://site');
    this.asked.push(`${req.method} ${pathname}`);
    const fault = this.faults.get('*') ?? this.faults.get(pathname);
    if (pathname === '/api/backup' && this.backup && !fault) return void this.toBackup(this.backup, req, res);
    if (pathname.startsWith('/api/')) return void res.end(`${this.asked.length}`);
    if (fault === 'hang') return;
    if (fault === 'refuse') return void res.writeHead(500).end();
    const headers = { ...(req.headers as Record<string, string>) };
    const changed = this.added !== '' && pathname === '/' && headers.accept?.includes('text/html');
    if (changed) delete headers['if-none-match'];
    const answer = serveSite(new Request(`http://site${req.url}`, { method: req.method, headers }), this.files);
    if (changed) answer.headers.delete('etag');
    void Promise.all([answer.arrayBuffer(), this.holds.get(pathname)]).then(([sent]) => {
      const body = changed ? new TextEncoder().encode(new TextDecoder().decode(sent).replace('</body>', () => `${this.added}</body>`)) : new Uint8Array(sent);
      res.writeHead(answer.status, { ...Object.fromEntries(answer.headers), ...(answer.status === 200 && { 'content-length': `${body.byteLength}` }) });
      if (fault === 'cut') res.write(Buffer.from(body).subarray(0, body.byteLength / 2), () => res.destroy());
      else res.end(Buffer.from(body));
    });
  });
  url = '';

  static async open(name: string): Promise<Site> {
    const site = new Site();
    site.publish(name);
    await new Promise<void>((done) => site.server.listen(0, 'localhost', done));
    site.url = `http://localhost:${(site.server.address() as AddressInfo).port}`;
    return site;
  }

  private async toBackup(server: BackupServer, req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const answer = await server.call({ method: req.method, headers: req.headers as Record<string, string>, ...(parts.length && { body: new Uint8Array(Buffer.concat(parts)) }) });
    res.writeHead(answer.status, Object.fromEntries(answer.headers));
    res.end(Buffer.from(await answer.arrayBuffer()));
  }

  /** From now on this version is online, and only this one. `but` are files that still come from another version. */
  publish(name: string, but: Record<string, string> = {}): void {
    this.files = version(name);
    for (const [path, other] of Object.entries(but)) this.files[path] = version(other)[path]!;
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }
}

/** What becomes of a file that does not belong to the game. */
export type Fate = 'comes' | 'refused' | 'never answers' | 'is not what was expected';

/** A server with another address, whose files the start page asks for although the game does not need them. */
export class Foreign {
  readonly asked: string[] = [];
  private server = createServer((req, res) => {
    const [, what, fate] = decodeURIComponent(req.url!).split('/') as [string, keyof typeof Foreign.BODIES, Fate];
    this.asked.push(`${what} ${fate}`);
    if (fate === 'never answers') return;
    if (fate === 'refused') return void req.socket.destroy();
    res.writeHead(200, { 'content-type': what === 'style' ? 'text/css' : 'text/javascript', 'access-control-allow-origin': '*', 'cache-control': 'no-store' });
    res.end(fate === 'comes' ? Foreign.BODIES[what] : `${Foreign.BODIES[what]}/**/`);
  });
  private url = '';

  static readonly BODIES = { script: 'window.__foreign = true;', thrower: "throw new Error('not ours');", style: 'p { outline: 0 }' };

  static async open(): Promise<Foreign> {
    const foreign = new Foreign();
    await new Promise<void>((done) => foreign.server.listen(0, 'localhost', done));
    foreign.url = `http://localhost:${(foreign.server.address() as AddressInfo).port}`;
    return foreign;
  }

  address(what: keyof typeof Foreign.BODIES, fate: Fate): string {
    return `${this.url}/${what}/${encodeURIComponent(fate)}`;
  }

  /** As Cloudflare writes it. A module waits for its turn, so with `soon` it does what it does as early as it can. */
  script(fate: Fate, what: 'script' | 'thrower' = 'script', soon = false): string {
    const integrity = `sha512-${createHash('sha512').update(Foreign.BODIES[what]).digest('base64')}`;
    return `<script type="module"${soon ? ' async' : ''} src="${this.address(what, fate)}" integrity="${integrity}" data-cf-beacon='{"token":"0"}' crossorigin="anonymous"></script>\n`;
  }

  close(): void {
    this.server.closeAllConnections();
    this.server.close();
  }
}
