import { describe, expect, it } from 'vitest';
import { FIRST_LOOK, LOOKS, type Look } from '../../src/data/survivors.ts';
import { outfitFor } from '../../src/render/models/people.ts';
import { SHOWN, wornBlocks, type Shown } from '../../src/render/models/worn.ts';
import { changed, draw } from '../helpers/likeness.ts';
import { SOME_LOOKS } from '../helpers/looks.ts';

/** Everything that can be worn, on everybody whom the game can make up. The shapes go by build, hair, orange piece and own thing. Clothes are only colours. */

const PARTS = Object.keys(LOOKS) as (keyof Look)[];
const subsets = <T>(all: readonly T[]): T[][] => all.reduce<T[][]>((sets, o) => [...sets, ...sets.map((s) => [...s, o])], [[]]);
/** Every shape of a trunk, and every shape of a head. The two never touch. */
const TRUNKS: Look[] = (['middle', 'broad'] as const).flatMap((build) => LOOKS.orange.flatMap((orange) => LOOKS.own.map((own) => ({ ...FIRST_LOOK, build, orange, own }))));
const HEADS: Look[] = LOOKS.cut.flatMap((cut) => LOOKS.own.map((own) => ({ ...FIRST_LOOK, cut, own })));

describe('what is worn, on every body', () => {
  /** The blocks that are in somebody, and those that nothing holds: they do not lead to the body from side to side. */
  const wrong = (look: Look, worn: readonly Shown[], masked = false) => {
    let inside = 0;
    let loose = 0;
    for (const v of wornBlocks(new Set(worn), outfitFor(look), masked)) {
      const { x: X, y: Y, z: Z } = v.from;
      const open = new Set<string>();
      const todo: [number, number, number][] = [];
      const near = ([x, y, z]: readonly [number, number, number]) => [[x + 1, y, z], [x - 1, y, z], [x, y + 1, z], [x, y - 1, z], [x, y, z + 1], [x, y, z - 1]] as [number, number, number][];
      for (let z = -Z; z < v.d - Z; z++) for (let y = -Y; y < v.h - Y; y++) for (let x = -X; x < v.w - X; x++) {
        if (v.get(x + X, y + Y, z + Z) < 0) continue;
        if (v.taken(x, y, z)) inside++;
        else if (near([x, y, z]).some((at) => v.taken(...at))) todo.push([x, y, z]);
        else open.add(`${x},${y},${z}`);
      }
      for (let at = todo.pop(); at; at = todo.pop()) for (const o of near(at)) if (open.delete(o.join())) todo.push(o);
      loose += open.size;
    }
    return { inside, loose };
  };

  it('is never inside of it, and holds on to it or to the next piece, in every combination', () => {
    let n = 0;
    for (const look of TRUNKS) for (const worn of subsets(['hideCoat', 'paddedVest', 'satchel', 'waterskin'] as const)) {
      n++;
      expect(wrong(look, worn), `${look.build}, ${look.orange}, ${look.own}: ${worn.join()}`).toEqual({ inside: 0, loose: 0 });
    }
    for (const look of HEADS) for (const masked of [false, true]) {
      n++;
      expect(wrong(look, ['filterMask'], masked), `${look.cut}, ${look.own}${masked ? ', on the face' : ''}`).toEqual({ inside: 0, loose: 0 });
    }
    expect(n).toBe(TRUNKS.length * 16 + HEADS.length * 2);
  });

  it('is there as a whole on every one of them, and not only a stray block of it', () => {
    const size = (look: Look, worn: readonly Shown[], masked = false) => wornBlocks(new Set(worn), outfitFor(look), masked).reduce((n, v) => n + v.data.filter((c) => c >= 0).length, 0);
    for (const look of TRUNKS) for (const id of ['hideCoat', 'paddedVest', 'satchel', 'waterskin'] as const) expect(size(look, [id]), `${id} on ${look.build}, ${look.orange}, ${look.own}`).toBeGreaterThan(size(FIRST_LOOK, [id]) * 0.7);
    for (const look of HEADS) for (const masked of [false, true]) expect(size(look, ['filterMask'], masked), `${look.cut}, ${look.own}`).toBeGreaterThan(size(FIRST_LOOK, ['filterMask'], masked) * 0.6);
  });
});

describe('the picture of somebody who wears things, as large as on a phone', () => {
  /** A little off the corner, as in the browser test of the same: seen exactly from there, the body hides what is carried in front of it. */
  const TURNS = [0.22, 1.22, 2.22, 3.22];
  const name = (look: Look) => PARTS.map((part) => look[part]).join(' ');
  const first = TURNS.map((t) => draw(FIRST_LOOK, t));
  const all = SOME_LOOKS.map((look) => ({ look, full: TURNS.map((t) => draw(look, t, { worn: SHOWN })) }));

  it('is of every part of a look', () => {
    for (const part of PARTS) for (const o of LOOKS[part]) expect(SOME_LOOKS.filter((l) => l[part] === o).length, o).toBeGreaterThanOrEqual(2);
  });

  it('shows every piece from every side, under and over all of the others', () => {
    const least = new Map<string, number>();
    for (const { look, full } of all) for (const id of SHOWN) for (const [i, t] of TURNS.entries()) {
      const n = changed(full[i]!, draw(look, t, { worn: SHOWN.filter((o) => o !== id) }));
      least.set(id, Math.min(least.get(id) ?? Infinity, n));
      expect(n, `${id}, side ${i}, on ${name(look)}`).toBeGreaterThan(60);
    }
    console.log(`pixels of about ${first[0]!.body} that a piece changes, at least: ${[...least].map(([id, n]) => `${id} ${n}`).join(', ')}`);
  });

  it('leaves so much of the orange that one finds them, also with the mask on the face', () => {
    let least = { part: Infinity, who: '' };
    for (const { look, full } of all) for (const [i, t] of TURNS.entries()) {
      for (const p of [full[i]!, draw(look, t, { worn: SHOWN, masked: true })]) if (p.orange / first[i]!.orange < least.part) least = { part: p.orange / first[i]!.orange, who: `${name(look)}, side ${i}` };
    }
    console.log(`least orange with everything on: ${(least.part * 100).toFixed(0)} % of that of the first without anything (${least.who})`);
    expect(least.part).toBeGreaterThan(0.6);
  });

  it('does not hide the thing of their own, which is still to be seen from one side at least', () => {
    for (const { look, full } of all) {
      if (look.own === 'none') continue;
      const best = Math.max(...TURNS.map((t, i) => changed(full[i]!, draw({ ...look, own: 'none' }, t, { worn: SHOWN }))));
      expect(best, name(look)).toBeGreaterThan(20);
    }
  });
});
