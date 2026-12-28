/** How a save travels to the backup and back, and how large it may be. Shared with the Worker, so that both ends agree. */

/** Compressed, as it is sent and stored. A usual save has 3 KB. A test packs the largest that the game can make. */
export const MOST_PACKED = 96 * 1024;
/** Unpacked. The budget for a save (`docs/budgets.json`) is 400 KB. */
export const MOST_UNPACKED = 512 * 1024;
export const PACKED_TYPE = 'application/gzip';

/** Reads to the end, or gives up with null as soon as there is more than allowed: what a sender says about the length need not be true. */
export async function readUpTo(from: ReadableStream<Uint8Array> | null, most: number): Promise<Uint8Array<ArrayBuffer> | null> {
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = from?.getReader();
  while (reader) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > most) {
      void reader.cancel().catch(() => {});
      return null;
    }
    parts.push(value);
  }
  const all = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    all.set(p, at);
    at += p.length;
  }
  return all;
}

/**
 * Whether all the words in a state are plain ones, as the game writes them. A copy can come from a stranger who hands out a code, and the pages of the
 * game put some of what is in it into their HTML.
 */
export function isPlain(value: unknown): boolean {
  if (typeof value === 'string') return /^[\p{L}\d .,:'_-]*$/u.test(value);
  return typeof value !== 'object' || value === null || Object.entries(value).every(([key, v]) => isPlain(key) && isPlain(v));
}

const through = (bytes: Uint8Array<ArrayBuffer>, change: CompressionStream | DecompressionStream) => new Blob([bytes]).stream().pipeThrough(change) as ReadableStream<Uint8Array>;

/** Older browsers (Safari before 16.4) cannot. */
export const canPack = (): boolean => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

export const pack = async (text: string): Promise<Uint8Array<ArrayBuffer>> => (await readUpTo(through(new TextEncoder().encode(text), new CompressionStream('gzip')), Infinity))!;

/** Null if it is more than a save can be. A few bytes can unpack to gigabytes, so it stops there. Throws if it is not packed text at all. */
export async function unpack(bytes: Uint8Array<ArrayBuffer>): Promise<string | null> {
  const all = await readUpTo(through(bytes, new DecompressionStream('gzip')), MOST_UNPACKED);
  return all && new TextDecoder('utf-8', { fatal: true }).decode(all);
}
