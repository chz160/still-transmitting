/**
 * Draws the icons for the home screen from blocks, as the game does: the beacon's mast at night on its bit of island.
 *
 *   npx tsx scripts/draw-icons.ts
 *
 * Writes to public/. Run it again after a change here and look at the pictures, also at the size of a thumbnail.
 */
import { writeFileSync } from 'node:fs';
import { crc32, deflateSync } from 'node:zlib';
import { shade, Vox } from '../src/render/voxel.ts';
import { hash2 } from '../src/sim/world/noise.ts';

type Rgb = readonly [number, number, number];
const rgb = (hex: number): Rgb => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

const SIZE = 17;
const MID = 8;
const MAST = 17;
const LAMP: Rgb = [255, 139, 94];

/** Much stouter than the mast on the island, which would be a hair at this size. The colours are the same. */
function scene(): Vox {
  const v = new Vox(SIZE, MAST + 3, SIZE);
  for (let z = 0; z < SIZE; z++) {
    for (let x = 0; x < SIZE; x++) {
      const d = Math.hypot(x - MID, z - MID) + (hash2(x >> 1, z >> 1, 3) - 0.5) * 1.6;
      const n = (hash2(x >> 1, z >> 1, 7) - 0.5) * 0.12;
      if (d < 8.2) v.set(x, 0, z, shade(0xa8906a, n));
      if (d < 6.4) v.box(x, 1, z, 1, 2, 1, shade(0x6d5a48, n)).set(x, 2, z, shade(0x74843f, n));
    }
  }
  v.box(MID - 2, 3, MID - 2, 5, 1, 5, 0x9b9d95);
  // Wide legs below, as on the island, and a pole above.
  for (let y = 4; y < MAST; y++) {
    const color = Math.floor((y - 4) / 3) % 2 ? 0xd9d6c8 : 0xb8573f;
    if (y > 9) v.box(MID - 1, y, MID - 1, 3, 1, 3, color);
    else for (const [i, k] of [[-2, -2], [2, -2], [-2, 2], [2, 2]] as const) v.set(MID + i, y, MID + k, color).box(MID - 1, y, MID - 1, 3, 1, 3, shade(color, -0.45));
  }
  v.box(MID - 2, 9, MID - 2, 5, 1, 5, 0xd9d6c8).box(MID - 1, MAST, MID - 1, 3, 3, 3, 0xff8b5e, true);
  // A dish
  v.box(MID + 2, 12, MID - 1, 1, 3, 3, 0xeceadf);
  const pine = (x: number, z: number, high: number) => {
    v.box(x, 3, z, 1, 2, 1, 0x5a4836);
    for (let y = 0; y < high; y++) {
      const r = y === high - 1 ? 0 : 2 - Math.floor((y * 2) / high) - (y % 2 ? 0.6 : 0);
      for (let i = -2; i <= 2; i++) for (let k = -2; k <= 2; k++) if (Math.hypot(i, k) <= r + 0.3) v.set(x + i, 5 + y, z + k, shade(0x376746, y % 2 ? 0.1 : -0.1));
    }
  };
  pine(3, 11, 6);
  pine(12, 3, 7);
  return v;
}

const DOWN = Math.sin((38 * Math.PI) / 180);
const UP = Math.cos((38 * Math.PI) / 180);
const TURN = Math.SQRT1_2;

/** `fill` is the part of the picture's height that the model takes. */
function draw(size: number, fill: number): Uint8Array {
  const n = size * 3;
  const v = scene();
  const tall = SIZE * 2 * TURN * DOWN + v.h * UP;
  const s = (n * fill) / tall;
  const at = (x: number, y: number, z: number): [number, number] => [n / 2 + (x - z) * TURN * s, n / 2 + ((x + z - SIZE) * TURN * DOWN - (y - v.h / 2) * UP) * s];
  const px = new Float32Array(n * n * 3);
  const [lx, ly] = at(MID + 0.5, MAST + 1.5, MID + 0.5);
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const sky = mix(rgb(0x122831), rgb(0x0c1518), Math.abs(y / n - 0.45) * 1.6);
      px.set(mix(sky, LAMP, 0.62 * Math.exp(-Math.hypot(x - lx, y - ly) / (n * 0.13))), (y * n + x) * 3);
    }
  }
  const quad = (p: [number, number][], c: Rgb) => {
    const [top, bottom] = [Math.min(...p.map((q) => q[1])), Math.max(...p.map((q) => q[1]))];
    for (let y = Math.max(0, Math.ceil(top - 0.5)); y + 0.5 <= bottom && y < n; y++) {
      const cuts = p.flatMap((a, i) => {
        const b = p[(i + 1) % p.length]!;
        return a[1] > y + 0.5 !== b[1] > y + 0.5 ? [a[0] + ((y + 0.5 - a[1]) / (b[1] - a[1])) * (b[0] - a[0])] : [];
      });
      for (let x = Math.max(0, Math.ceil(Math.min(...cuts) - 0.5)); x + 0.5 <= Math.max(...cuts) + 0.02 && x < n; x++) px.set(c, (y * n + x) * 3);
    }
  };
  // Back to front. Night, with the lamp as the only warm light.
  for (let sum = 0; sum < SIZE * 2 + v.h; sum++) {
    for (let y = 0; y <= sum && y < v.h; y++) {
      for (let x = 0; x <= sum - y && x < SIZE; x++) {
        const z = sum - x - y;
        const c = v.get(x, y, z);
        if (c < 0) continue;
        const far = Math.hypot(x - MID, (y - MAST) * 0.45, z - MID);
        const face = (light: number, warm: number): Rgb => {
          if (c > 0xffffff) return mix([255, 176, 128], [255, 240, 214], light);
          const base = rgb(c & 0xffffff);
          const lit = light + warm * 0.55 * Math.exp(-far / 6);
          return [base[0] * lit, base[1] * (lit * 0.95), base[2] * (light * 1.05 + warm * 0.2 * Math.exp(-far / 6))].map((k) => Math.min(255, k)) as unknown as Rgb;
        };
        if (v.get(x, y + 1, z) < 0) quad([at(x, y + 1, z), at(x + 1, y + 1, z), at(x + 1, y + 1, z + 1), at(x, y + 1, z + 1)], face(0.92, 1));
        if (v.get(x + 1, y, z) < 0) quad([at(x + 1, y + 1, z), at(x + 1, y + 1, z + 1), at(x + 1, y, z + 1), at(x + 1, y, z)], face(0.5, 0.5));
        if (v.get(x, y, z + 1) < 0) quad([at(x, y + 1, z + 1), at(x + 1, y + 1, z + 1), at(x + 1, y, z + 1), at(x, y, z + 1)], face(0.72, 0.7));
      }
    }
  }
  // What it is about: it is still transmitting.
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      const [dx, dy] = [Math.abs(x - lx) / s, (y - ly) / s];
      const r = Math.hypot(dx, dy);
      if (Math.abs(dy) > dx * 0.8) continue;
      const i = (y * n + x) * 3;
      for (const [ring, strong] of [[4.6, 1], [7.6, 0.8]] as const) if (Math.abs(r - ring) < 0.62) px.set(mix([px[i]!, px[i + 1]!, px[i + 2]!], LAMP, strong), i);
    }
  }
  const out = new Uint8Array(size * size * 3);
  for (let i = 0; i < size * size * 3; i++) {
    const [x, y, k] = [Math.floor(i / 3) % size, Math.floor(i / 3 / size), i % 3];
    let sum = 0;
    for (let b = 0; b < 3; b++) for (let a = 0; a < 3; a++) sum += px[((y * 3 + b) * n + x * 3 + a) * 3 + k]!;
    out[i] = sum / 9;
  }
  return out;
}

function png(size: number, px: Uint8Array): Buffer {
  const chunk = (type: string, data: Uint8Array): Buffer => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const out = Buffer.alloc(body.length + 8);
    out.writeUInt32BE(data.length, 0);
    body.copy(out, 4);
    out.writeUInt32BE(crc32(body), body.length + 4);
    return out;
  };
  const head = Buffer.alloc(13);
  head.writeUInt32BE(size, 0);
  head.writeUInt32BE(size, 4);
  head.set([8, 2, 0, 0, 0], 8);
  const rows = Buffer.alloc((size * 3 + 1) * size);
  for (let y = 0; y < size; y++) rows.set(px.subarray(y * size * 3, (y + 1) * size * 3), y * (size * 3 + 1) + 1);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', new Uint8Array(0))]);
}

// Phones cut a maskable icon to any shape. Only what is within 40% of the middle is sure to stay.
const ICONS: [string, number, number][] = [['icon-192', 192, 1.0], ['icon-512', 512, 1.0], ['icon-maskable-512', 512, 0.84], ['apple-touch-icon', 180, 1.0]];
for (const [name, size, fill] of ICONS) {
  const file = png(size, draw(size, fill));
  writeFileSync(`public/${name}.png`, file);
  console.log(`${name}.png: ${(file.length / 1024).toFixed(1)} KB`);
}
