import { execFileSync } from 'node:child_process';
import { parseArgs } from 'node:util';
import { idFor, report, type Row } from './playsTable.ts';

/**
 * Shows how the games of all players went, or deletes that: "Play statistics" in docs/ARCHITECTURE.md. It asks the database through wrangler, like the deploys, which takes CLOUDFLARE_API_TOKEN from
 * the environment and the names from wrangler.jsonc.
 */
const HELP = `npm run plays -- [options]
  --production       the Worker still-transmitting. Without it still-transmitting-preview, which players have at stilltransmitting.com
  --local            the database of "wrangler dev --local" on this machine, without a connection or a token
  --json             everything as it lies there
  --delete 1a2b3c4d  deletes one game, by the characters in the table
  --delete all       deletes all of them`;

const { values } = parseArgs({ options: { production: { type: 'boolean' }, local: { type: 'boolean' }, json: { type: 'boolean' }, delete: { type: 'string' }, help: { type: 'boolean' } } });
if (values.help) {
  console.log(HELP);
  process.exit(0);
}
if (!values.local && !process.env.CLOUDFLARE_API_TOKEN) {
  console.error(`CLOUDFLARE_API_TOKEN is not set.\n\n${HELP}`);
  process.exit(2);
}

function ask<T>(sql: string): T[] {
  const args = ['d1', 'execute', 'PLAYS', values.local ? '--local' : '--remote', `--env=${values.production ? '' : 'preview'}`, '--json', '--command', sql];
  const out = execFileSync('node_modules/.bin/wrangler', args, { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'inherit'] });
  return (JSON.parse(out) as { results: T[] }[])[0]!.results;
}

const from = `${values.production ? 'production' : 'preview'}${values.local ? ', on this machine' : ''}`;
try {
  if (values.delete === undefined) {
    const rows = ask<Row>('SELECT id, first, last, n, body FROM plays');
    console.log(values.json ? JSON.stringify(rows, null, 2) : report(rows, from));
  } else {
    // An id has only been let in as hexadecimal digits, and is checked for that again.
    const one = values.delete === 'all' ? null : idFor(ask<{ id: string }>('SELECT id FROM plays'), values.delete);
    const gone = ask<{ id: string }>(`DELETE FROM plays${one ? ` WHERE id = '${one}'` : ''} RETURNING id`);
    console.log(`Deleted ${gone.length} from ${from}. A phone that goes on with such a game brings it back, unless the switch is off there.`);
  }
} catch (e) {
  // With --json wrangler also says there what went wrong.
  const { stdout } = e as { stdout?: string };
  console.error(stdout?.trim() || (e instanceof Error ? e.message.split('\n')[0] : e));
  process.exit(1);
}
