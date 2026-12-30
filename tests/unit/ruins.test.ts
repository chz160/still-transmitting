import { Color, type BufferGeometry } from 'three';
import { describe, expect, it } from 'vitest';
import { STRUCTURE_IDS, type StructureKind } from '../../src/data/structures.ts';
import { journalGeometry, leanOf, markerGeometry, shroudGeometry, sproutGeometry, SPROUTS, WAYS } from '../../src/render/models/ruins.ts';
import { FULL, structureGeometry } from '../../src/render/models/structures.ts';
import { rangesOf } from '../../src/render/voxel.ts';
import { journalPage } from '../../src/ui/journal.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { die, next } from '../helpers/ruins.ts';

/** What a ruin looks like, measured on its models: green, crooked and lower than what somebody lives in, and with nothing about it of a fresh break. */

/** The area of the outer faces by their colour: how much of it is something that grows, how much is as black as a fresh break or a burnt log. */
function faces(g: BufferGeometry): { green: number; black: number; orange: number; high: number; triangles: number } {
  const [pos, col, index] = [g.getAttribute('position'), g.getAttribute('color'), g.getIndex()!];
  const [from, n] = rangesOf(g).main;
  const c = new Color();
  let [all, green, black, orange, high] = [0, 0, 0, 0, 0];
  for (let i = from; i < from + n; i += 3) {
    const [a, b, d] = [index.getX(i), index.getX(i + 1), index.getX(i + 2)] as [number, number, number];
    const [u, v] = [[pos.getX(b) - pos.getX(a), pos.getY(b) - pos.getY(a), pos.getZ(b) - pos.getZ(a)], [pos.getX(d) - pos.getX(a), pos.getY(d) - pos.getY(a), pos.getZ(d) - pos.getZ(a)]] as [number[], number[]];
    const area = Math.hypot(u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!) / 2;
    c.setRGB(col.getX(a), col.getY(a), col.getZ(a)).convertLinearToSRGB();
    all += area;
    if (c.g > c.r * 1.12 && c.g > c.b * 1.12) green += area;
    if (Math.max(c.r, c.g, c.b) < 0.16) black += area;
    if (c.r > c.g * 1.7 && c.g > c.b * 1.3) orange += area;
    high = Math.max(high, pos.getY(a), pos.getY(b), pos.getY(d));
  }
  return { green: green / all, black: black / all, orange: orange / all, high, triangles: n / 3 };
}
const ruined = (kind: StructureKind, way: number) => structureGeometry({ kind, stage: 3, damage: 0, open: false, water: 0, ruin: way + 1 });
const own = (kind: StructureKind, damage: number) => structureGeometry({ kind, stage: 3, damage, open: false, water: damage ? 0 : FULL });

describe('a piece of a ruin', () => {
  it.each(STRUCTURE_IDS)('is overgrown and lower, which no %s of the player ever is, whole or damaged', (kind) => {
    const mine = [0, 1, 2, 3].map((d) => faces(own(kind, d)));
    for (let way = 0; way < WAYS; way++) {
      const f = faces(ruined(kind, way));
      // Leaves on the roof and on the collector are green while they are fresh, so it counts how much more there is.
      const most = Math.max(...mine.map((o) => o.green));
      expect(f.green, `way ${way}`).toBeGreaterThan(['shelter', 'collector'].includes(kind) ? 0.2 : most + 0.15);
      if (kind !== 'campfire') expect(f.black).toBeLessThan(0.05);
      expect(f.triangles).toBeGreaterThan(20);
      expect(f.triangles).toBeLessThan(2000);
    }
  });

  it('stands crooked where it is tall, in a way of its own, and goes to ruin in more than one way', () => {
    for (const kind of ['wall', 'stoneWall', 'gate', 'shelter', 'collector', 'dryingRack', 'standingTorch'] as const) {
      const leans = Array.from({ length: WAYS }, (_, way) => leanOf(kind, way));
      for (const l of leans) expect(Math.hypot(...l)).toBeGreaterThan(0.12);
      expect(new Set(leans.map(String)).size).toBe(WAYS);
    }
    for (const kind of STRUCTURE_IDS) expect(new Set(Array.from({ length: WAYS }, (_, way) => JSON.stringify(faces(ruined(kind, way))))).size).toBe(WAYS);
  });

  it('is one model for all of that way, so a hundred pieces are made of a few', () => {
    expect(ruined('wall', 1)).toBe(ruined('wall', 1));
  });
});

describe('what lies there of the dead', () => {
  it('shows the orange of the flotilla, and nothing red', () => {
    for (const g of [shroudGeometry(), journalGeometry(), markerGeometry()]) {
      expect(faces(g).orange).toBeGreaterThan(0.01);
      const col = g.getAttribute('color');
      for (let i = 0; i < col.count; i++) {
        const c = new Color().setRGB(col.getX(i), col.getY(i), col.getZ(i)).convertLinearToSRGB();
        expect(c.r > 0.4 && c.g < c.r * 0.35, `corner ${i}`).toBe(false);
      }
    }
  });

  it('is small: a cloth, a book and a marker that hide nobody, and low plants', () => {
    expect(faces(shroudGeometry()).high).toBeLessThan(0.5);
    expect(faces(journalGeometry()).high).toBeLessThan(0.5);
    expect(faces(markerGeometry()).high).toBeLessThan(1.7);
    for (let n = 0; n < SPROUTS; n++) expect(faces(sproutGeometry(n)).high).toBeLessThan(0.7);
  });
});

it('the page of a journal stays under ninety words, whoever wrote it and wherever everything lies', () => {
  for (let nth = 1; nth <= 60; nth++) {
    const sim = newGame({ seed: 4, area: 'island', peaceful: true });
    sim.state.player.nth = nth;
    sim.state.player.pack = [{ item: 'wood', n: 1 }];
    die(sim, 'warmth');
    next(sim);
    const f = sim.state.fallen[0]!;
    f.until = Math.round(21.4 * 480 * 30);
    f.home = { area: 'island', x: 118, y: 104, r: 9, region: 'pinewood', kinds: ['shelter', 'wall', 'campfire', 'gate'] };
    const [bag] = sim.state.packs;
    sim.state.packs.push({ ...bag!, id: 990, area: 'tidewell', x: 30, y: 30 });
    f.bags.push({ pack: 990, carried: [] });
    Object.assign(f.deeds, { beaten: 14, hunted: 23, built: 40, nights: 8, regions: ['coast', 'pinewood', 'fen', 'orchard', 'ridge'], caves: ['tidewell', 'rootcellar', 'sump', 'choir'], read: ['logbook'], opened: ['x'], taken: 5 * 480 * 30, out: true, raids: 3, mended: 12, ruins: ['Anselm Marchetti'] });
    const text = journalPage(sim, f, true).replace(/<button.*?<\/button>/g, '').replace(/<[^>]+>/g, ' ').trim();
    expect(text).toContain('The map shows both');
    expect(text.split(/\s+/).length, text).toBeLessThan(90);
  }
});
