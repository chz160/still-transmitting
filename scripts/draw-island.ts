/**
 * Draws a map from above, to see the island as a whole while working on `src/data/island.ts`.
 *
 *   npx tsx scripts/draw-island.ts island.png [pixels per tile] [x0 y0 x1 y1]
 *
 * Nodes are dots. White rings are landings, blue ones good places for a base, yellow boxes landmarks, black patches cave mouths.
 */
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { LANDINGS, SITES } from '../src/data/island.ts';
import type { NodeKind } from '../src/data/nodes.ts';
import { GROUND } from '../src/render/palette.ts';
import { G, SEA } from '../src/sim/world/area.ts';
import { getArea } from '../src/sim/world/world.ts';

const [file = 'island.png', scale = '5', ...crop] = process.argv.slice(2);
const a = getArea('island');
const S = Number(scale);
const [x0, y0, x1, y1] = crop.length === 4 ? (crop.map(Number) as [number, number, number, number]) : [0, 0, a.w, a.h];
const [w, h] = [(x1 - x0) * S, (y1 - y0) * S];
const px = new Uint8Array(w * h * 3);

const rgb = (hex: number): [number, number, number] => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const set = (x: number, y: number, c: [number, number, number]) => {
  if (x < 0 || y < 0 || x >= w || y >= h) return;
  px.set(c, (y * w + x) * 3);
};

for (let y = 0; y < h; y++) {
  for (let x = 0; x < w; x++) {
    const [tx, ty] = [x0 + Math.floor(x / S), y0 + Math.floor(y / S)];
    const i = ty * a.w + tx;
    const g = a.ground[i]!;
    const height = a.height[i]!;
    let c: [number, number, number];
    if (g === G.deep) c = [38, 74, 92];
    else if (g === G.shallow) c = a.fresh[i] ? [92, 164, 190] : [70, 120, 134];
    else {
      const shade = 0.8 + (height - SEA) * 0.022;
      c = rgb(GROUND[g]!.top[0]).map((v) => Math.min(255, v * shade)) as [number, number, number];
    }
    // Lit from the north-west; a step that cannot be walked is a hard line.
    const [px0, py0] = [x % S, y % S];
    const up = a.height[Math.max(0, i - a.w)]!;
    const left = a.height[Math.max(0, i - 1)]!;
    if ((py0 === 0 && Math.abs(up - height) > 1 && g !== G.deep) || (px0 === 0 && Math.abs(left - height) > 1 && g !== G.deep)) c = [30, 26, 30];
    else if ((py0 === 0 && up > height) || (px0 === 0 && left > height)) c = c.map((v) => v * 0.82) as [number, number, number];
    if (a.solid[i]) c = a.solid[i] === 2 ? [40, 36, 44] : [96, 78, 70];
    if (g === G.cave) c = [0, 0, 0];
    set(x, y, c);
  }
}
const DOT: Record<NodeKind, [number, number]> = {
  pine: [0x173d2a, 0.42], birch: [0x7fae4a, 0.36], deadTree: [0x6e5c50, 0.3], paleTree: [0xf2f0dc, 0.42], driftwood: [0xb08d62, 0.25], boulder: [0x6f7278, 0.4],
  stones: [0xc6c9cc, 0.22], bush: [0xb5324a, 0.28], fern: [0x3f9a52, 0.2], reeds: [0xd9c46a, 0.25], herb: [0xb77be0, 0.25], crate: [0xff9b2f, 0.45], wreckage: [0xff5b3a, 0.3], cellDoor: [0x6f5a40, 0.5],
  growth: [0x9ff0cf, 0.5], rubble: [0x9a9c94, 0.5], spores: [0xffc65c, 0.5], mouthGrowth: [0x9ff0cf, 0.9], mouthRubble: [0x9a9c94, 0.9],
};
const disc = (x: number, y: number, r: number, c: [number, number, number], ring = false) => {
  for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    const d = Math.hypot(dx, dy);
    if (d <= r && (!ring || d > r - 2)) set(Math.round((x - x0) * S + dx), Math.round((y - y0) * S + dy), c);
  }
};
for (const n of a.nodes) disc(n.x, n.y, Math.max(1, Math.round(DOT[n.kind][1] * S)), rgb(DOT[n.kind][0]));
for (const l of Object.values(LANDINGS)) disc(l.x + 0.5, l.y + 0.5, 3 * S, [255, 255, 255], true);
for (const s of SITES) disc(s.x + 0.5, s.y + 0.5, s.r * S, [70, 120, 255], true);
for (const p of a.places) {
  for (let t = -1; t <= 1; t += 1 / 200) {
    for (const [x, y] of [[t, -1], [t, 1], [-1, t], [1, t]] as const) set(Math.round((p.x + x * p.half.x - x0) * S), Math.round((p.y + y * p.half.y - y0) * S), [255, 226, 80]);
  }
}

const chunk = (type: string, data: Uint8Array): Buffer => {
  const body = Buffer.concat([Buffer.from(type), data]);
  const out = Buffer.alloc(body.length + 8);
  out.writeUInt32BE(data.length, 0);
  body.copy(out, 4);
  out.writeUInt32BE(crc32(body), body.length + 4);
  return out;
};
const head = Buffer.alloc(13);
head.writeUInt32BE(w, 0);
head.writeUInt32BE(h, 4);
head.set([8, 2, 0, 0, 0], 8);
const rows = Buffer.alloc((w * 3 + 1) * h);
for (let y = 0; y < h; y++) rows.set(px.subarray(y * w * 3, (y + 1) * w * 3), y * (w * 3 + 1) + 1);
writeFileSync(file, Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', new Uint8Array(0))]));
console.log(`${file}: ${w} x ${h}, ${a.nodes.length} nodes`);
