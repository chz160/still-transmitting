/**
 * Checks the backup on a deployed address from end to end, with a made-up game and a made-up code, and takes the copy away again:
 *   BASE_URL=https://… npm run check:backup
 * The last step uses up this address's requests for a minute, so wait that long before running it again.
 */
import { pack, PACKED_TYPE, unpack } from '../src/platform/backupBody.ts';
import { makeCode } from '../src/platform/backupCode.ts';
import { newGame } from '../src/sim/newGame.ts';
import { seal } from '../src/sim/save.ts';

const base = process.env.BASE_URL;
if (!base) throw new Error('Set BASE_URL to the address to check.');
const url = new URL('/api/backup', base).href;
const code = makeCode();
const headers = { authorization: `Bearer ${code}`, 'content-type': PACKED_TYPE };
const gameText = (seed: number) => JSON.stringify(seal(newGame({ seed, area: 'island' }).state, 0, '', 'check'));
const [one, two] = [gameText(1), gameText(2)];
const sum = (JSON.parse(one) as { sum: string }).sum;

let wrong = 0;
function say(what: string, ok: boolean, got: unknown): void {
  if (!ok) wrong++;
  console.log(`${ok ? 'ok   ' : 'WRONG'} ${what}${ok ? '' : `: ${String(got)}`}`);
}
/** Status and error word. Never prints the code. */
async function call(init: RequestInit): Promise<[number, string, Response]> {
  const r = await fetch(url, { ...init, redirect: 'error' });
  const said = await r.clone().json().catch(() => ({})) as { error?: string; ok?: boolean };
  return [r.status, said.error ?? (said.ok ? 'ok' : ''), r];
}
async function expect(what: string, init: RequestInit, status: number, word: string): Promise<Response> {
  const [s, w, r] = await call(init);
  say(what, s === status && w === word, `${s} ${w}`);
  return r;
}

await expect('a wrong method is refused', { method: 'POST', headers }, 405, 'method');
await expect('a code without a copy is unknown', { headers }, 404, 'unknown');
try {
  await expect('what is not a save is refused', { method: 'PUT', headers, body: await pack('{"hello":1}') }, 400, 'save');
  await expect('what is too large is refused', { method: 'PUT', headers, body: new Uint8Array(200_000) }, 413, 'large');
  await expect('a game is kept', { method: 'PUT', headers, body: await pack(one) }, 200, 'ok');
  const back = await fetch(url, { headers });
  const text = back.ok ? await unpack(new Uint8Array(await back.arrayBuffer())).catch(() => null) : null;
  say('it comes back as it was', text === one, `${back.status}, ${text?.length} characters`);
  await expect('another phone does not replace it unasked', { method: 'PUT', headers, body: await pack(two) }, 409, 'other');
  await expect('who knows the copy replaces it', { method: 'PUT', headers: { ...headers, 'x-replaces': sum }, body: await pack(two) }, 200, 'ok');
} finally {
  await expect('the copy is deleted', { method: 'DELETE', headers }, 200, 'ok');
}
let tries = 0;
let status = 0;
// Cloudflare counts loosely, so the limit does not fall on an exact request.
while (status !== 429 && tries++ < 60) [status] = await call({ headers });
say(`too many requests are refused (after ${tries} more)`, status === 429, status);
console.log(wrong ? `${wrong} wrong` : 'All as it should be.');
process.exit(wrong ? 1 : 0);
