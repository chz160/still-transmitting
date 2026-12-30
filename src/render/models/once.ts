import type { BufferGeometry } from 'three';

const made = new Map<string, BufferGeometry>();

/** Makes a model the first time that it is asked for by this name, and keeps it. So the queue can make it ahead of time (`queue.ts`), and whoever draws it finds it. */
export function once(name: string, make: () => BufferGeometry): BufferGeometry {
  let g = made.get(name);
  if (!g) made.set(name, (g = make()));
  return g;
}
