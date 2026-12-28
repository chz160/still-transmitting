import type { StructureKind } from '../data/structures.ts';
import { ELEVATION } from '../render/direction.ts';
import { flameVox, structureVox } from '../render/models/structures.ts';
import type { Vox } from '../render/voxel.ts';

/** Pixels each way. Shown at less than half of that, so that it stays sharp on a phone. */
const SIZE = 168;
/** Where a flame stands on what burns, in blocks from the ground. */
const FLAMES: Partial<Record<StructureKind, number>> = { campfire: 2, standingTorch: 16 };

const RISE = Math.cos(ELEVATION);
const SINK = Math.sin(ELEVATION) * Math.SQRT1_2;

/** The three sides of a block that the camera sees: its corners, the neighbour that would hide it, and how much light falls on it. */
const SIDES = [
  { corners: [[0, 1, 0], [1, 1, 0], [1, 1, 1], [0, 1, 1]], next: [0, 1, 0], light: 1.08 },
  { corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]], next: [0, 0, 1], light: 0.84 },
  { corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]], next: [1, 0, 0], light: 0.62 },
] as const;

const made = new Map<StructureKind, string>();

/**
 * What a piece looks like when it is finished, drawn from the very model that will stand there and from the same side, so that nobody has to learn a
 * second picture for it. Returns an address for an image.
 */
export function picture(kind: StructureKind): string {
  const known = made.get(kind);
  if (known) return known;
  const v = structureVox(kind);
  const parts: [Vox, number, number, number][] = [[v, 0, 0, 0]];
  const flame = FLAMES[kind];
  if (flame !== undefined) parts.push([flameVox(), (v.w - 5) / 2, flame, (v.d - 5) / 2]);
  const high = Math.max(...parts.map(([p, , y]) => p.h + y));
  // Screen right and down, for a point in blocks.
  const across = (x: number, z: number) => (x - z) * Math.SQRT1_2;
  const down = (x: number, y: number, z: number) => (x + z) * SINK - y * RISE;
  const wide = (v.w + v.d) * Math.SQRT1_2;
  const tall = (v.w + v.d) * SINK + high * RISE;
  // Small things are shown larger, but not so large that a trap looks like a house.
  const scale = Math.min(SIZE / Math.max(wide, tall), SIZE / 17);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  const c = canvas.getContext('2d');
  if (!c) return '';
  c.translate(SIZE / 2 - across(v.w / 2, v.d / 2) * scale, (SIZE + tall * scale) / 2 - (v.w + v.d) * SINK * scale);
  c.scale(scale, scale);
  c.lineWidth = 0.06;
  for (const [p, ox, oy, oz] of parts) {
    // Back to front.
    for (let z = 0; z < p.d; z++) {
      for (let x = 0; x < p.w; x++) {
        for (let y = 0; y < p.h; y++) {
          const block = p.get(x, y, z);
          if (block < 0) continue;
          for (const { corners, next, light } of SIDES) {
            if (p.get(x + next[0], y + next[1], z + next[2]) >= 0) continue;
            const part = (shift: number) => Math.min(255, Math.round(((block >> shift) & 255) * light * 1.12));
            c.fillStyle = c.strokeStyle = `rgb(${part(16)},${part(8)},${part(0)})`;
            c.beginPath();
            for (const [a, b, d] of corners) c.lineTo(across(x + ox + a, z + oz + d), down(x + ox + a, y + oy + b, z + oz + d));
            c.closePath();
            c.fill();
            c.stroke();
          }
        }
      }
    }
  }
  const url = canvas.toDataURL();
  made.set(kind, url);
  return url;
}
