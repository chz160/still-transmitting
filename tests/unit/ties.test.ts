import { describe, expect, it } from 'vitest';
import type { ItemId } from '../../src/data/items.ts';
import { FIRST_LOOK, LOOKS, type Look } from '../../src/data/survivors.ts';
import { B, KEPT_OUTFIT, outfitFor, outfitOf, personGeometry, type Outfit } from '../../src/render/models/people.ts';
import { dress, SHOWN, wornGeometry } from '../../src/render/models/worn.ts';
import { facesOf, ties, type Face, type Tie } from '../helpers/ties.ts';

/** Whole figures, with all that is worn: no two faces that a camera can see lie in one plane, one over the other, or they would flicker all the time. */

const subsets = <T>(all: readonly T[]): T[][] => all.reduce<T[][]>((sets, o) => [...sets, ...sets.map((s) => [...s, o])], [[]]);

function faces(outfit: Outfit, worn: readonly ItemId[] = [], masked = false, inGrid = false): Face[] {
  const body = personGeometry(outfit);
  const gear = wornGeometry(new Set(worn), outfit, masked);
  const all = gear ? dress(body, gear) : body;
  const out = facesOf(all, outfit, inGrid);
  for (const g of new Set([body, gear, all])) g?.dispose();
  return out;
}

const said = (found: readonly Tie[]) => found.map((t) => `bones ${t.bones.join(' and ')}: ${t.area.toFixed(0)} cm² at ${t.middle.toArray().map((n) => n.toFixed(2)).join()}`);
/** Bare, with every combination of what lies around the trunk, and with all of it and the lantern. */
const AROUND: ItemId[][] = [...subsets<ItemId>(['hideCoat', 'paddedVest', 'satchel', 'waterskin']), SHOWN.filter((id) => id !== 'filterMask')];
const ON_HEAD: [name: string, worn: ItemId[], masked: boolean][] = [['no mask', [], false], ['the mask pushed up', ['filterMask'], false], ['the mask on', ['filterMask'], true]];

describe('faces in one plane', () => {
  it.each(LOOKS.own)('are nowhere to be seen on anybody with: %s, whatever they wear', (own) => {
    let n = 0;
    // The trunk is the same under every head and the head the same on every trunk of a build, so each is made once and held against all of the others.
    for (const build of ['middle', 'broad'] as const) {
      const look: Look = { ...FIRST_LOOK, build, own };
      const heads = LOOKS.cut.flatMap((cut) => ON_HEAD.map(([name, worn, masked]) => ({ name: `${cut}, ${name}`, all: faces(outfitFor({ ...look, cut }), worn, masked).filter((f) => f.bone === B.head) })));
      for (const orange of LOOKS.orange) for (const worn of AROUND) {
        const who = `${build}, ${orange}, ${own}, ${worn.join()}`;
        const rest = faces(outfitFor({ ...look, orange }), worn).filter((f) => f.bone !== B.head);
        expect(said(ties(rest)), who).toEqual([]);
        for (const head of heads) {
          n++;
          expect(said(ties(head.all, rest)), `${who}, ${head.name}`).toEqual([]);
        }
      }
    }
    expect(n).toBe(2 * LOOKS.cut.length * 3 * LOOKS.orange.length * 17);
  }, 60_000);

  it('are nowhere to be seen on the Kept', () => {
    for (const outfit of [...Object.values(KEPT_OUTFIT), outfitOf('watcher', 2)]) expect(said(ties(faces(outfit)))).toEqual([]);
  });

  it('would be found: hair in one plane with a scarf or a collar, and an arm with a coil of rope', () => {
    const broad: Look = { ...FIRST_LOOK, build: 'broad', cut: 'long' };
    const bones = (look: Look, worn: ItemId[] = []) => ties(faces(outfitFor(look), worn, false, true)).map((t) => t.bones.join());
    expect(bones({ ...broad, own: 'scarf' })).toContain(`${B.body},${B.head}`);
    expect(bones(broad, ['hideCoat'])).toContain(`${B.body},${B.head}`);
    expect(bones({ ...FIRST_LOOK, own: 'ropeCoil' })).toContain(`${B.body},${B.armL}`);
  });
});
