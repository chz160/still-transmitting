import { describe, expect, it } from 'vitest';
import { FIRST_LOOK, FIRST_NAMES, LAST_NAMES, LOOKS, NEVER_TWICE, REMEMBERED, type Look } from '../../src/data/survivors.ts';
import { outfitFor, personGeometry } from '../../src/render/models/people.ts';
import { lookFor, nameFor } from '../../src/sim/person.ts';

const PARTS = Object.keys(LOOKS) as (keyof Look)[];
const drawn = (look: Look): string => {
  const outfit = outfitFor(look);
  const g = personGeometry(outfit);
  // The size is not in the body itself but in the bones that carry it.
  const text = `${outfit.scale} ` + [...(g.getAttribute('position').array as Float32Array)].map((n) => n.toFixed(2)).join() + [...(g.getAttribute('color').array as Float32Array)].map((n) => n.toFixed(2)).join();
  g.dispose();
  return text;
};

describe('the look of a survivor', () => {
  it('is made from parts, each of which can be seen, in far more than fifty ways', () => {
    // Without the colour of the hair of somebody bald and the like, every one of these is a figure of its own.
    const some = new Set<string>();
    for (const cut of LOOKS.cut) for (const orange of LOOKS.orange) for (const clothes of LOOKS.clothes.slice(0, 4)) some.add(drawn({ ...FIRST_LOOK, cut, orange, clothes }));
    expect(some.size).toBe(LOOKS.cut.length * LOOKS.orange.length * 4);
    expect(some.size).toBeGreaterThan(50);
    for (const part of PARTS) expect(new Set(LOOKS[part].map((o) => drawn({ ...FIRST_LOOK, [part]: o }))).size, part).toBe(LOOKS[part].length);
  });

  it('is never like that of the one before, in none of the parts that can be told on a phone, and all that there is turns up', () => {
    const met = new Map(PARTS.map((part) => [part, new Set<string>()]));
    const all = new Set<string>();
    for (let seed = 0; seed < 200; seed++) {
      let last = FIRST_LOOK;
      for (let nth = 2; nth < 12; nth++) {
        const look = lookFor(seed, nth, last);
        for (const part of NEVER_TWICE) expect(look[part]).not.toBe(last[part]);
        for (const part of PARTS) met.get(part)!.add(look[part]);
        all.add(JSON.stringify(look));
        // The same game always gives the same one.
        if (seed < 5) expect(lookFor(seed, nth, last)).toEqual(look);
        last = look;
      }
    }
    for (const part of PARTS) expect([...met.get(part)!].sort(), part).toEqual([...LOOKS[part]].sort());
    expect(all.size).toBeGreaterThan(1500);
  });
});

describe('the name of a survivor', () => {
  it('is short, of letters only, and not that of anybody who is remembered', () => {
    for (const n of [...FIRST_NAMES, ...LAST_NAMES]) expect(n).toMatch(/^[A-Z][a-z]{2,8}$/);
    expect(new Set([...FIRST_NAMES, ...LAST_NAMES]).size).toBe(FIRST_NAMES.length + LAST_NAMES.length);
    const heard = new Set<string>();
    for (let seed = 0; seed < 100; seed++) {
      const before: { name: string }[] = [];
      for (let nth = 1; nth < 30; nth++) {
        const name = nameFor(seed, nth, before);
        const words = name.split(' ');
        expect(words).toHaveLength(2);
        expect(name.length).toBeLessThanOrEqual(17);
        expect(before.flatMap((o) => o.name.split(' ')).filter((w) => words.includes(w))).toEqual([]);
        before.push({ name });
        if (before.length > REMEMBERED) before.shift();
        heard.add(name);
      }
    }
    expect(heard.size).toBeGreaterThan(700);
  });
});
