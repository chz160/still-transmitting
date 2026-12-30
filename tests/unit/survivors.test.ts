import { describe, expect, it } from 'vitest';
import { defeatPage } from '../../src/ui/pages.ts';
import { FIRST_LOOK, FIRST_NAMES, LAST_NAMES, LOOKS, NEVER_TWICE, REMEMBERED, type Look } from '../../src/data/survivors.ts';
import { B, outfitFor, personGeometry } from '../../src/render/models/people.ts';
import { lookFor, nameFor } from '../../src/sim/person.ts';
import { draw, PIXELS, unlike } from '../helpers/likeness.ts';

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

  it('has the band of the earmuffs close to the head, on every kind of hair', () => {
    const top = (look: Look) => {
      const g = personGeometry(outfitFor(look));
      const p = g.getAttribute('position').array as Float32Array;
      const head = Array.from(g.getAttribute('skinIndex').array).flatMap((b, i) => (i % 4 === 0 && b === B.head ? [p[(i / 4) * 3 + 1]!] : []));
      g.dispose();
      return Math.max(...head);
    };
    for (const cut of LOOKS.cut) {
      const higher = top({ ...FIRST_LOOK, cut, own: 'earmuffs' }) - top({ ...FIRST_LOOK, cut });
      expect(higher, cut).toBeLessThan(1.01 / 12);
    }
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

describe('the picture of a survivor, as large as on a phone', () => {
  const TURNS = [0, 1, 2, 3];
  const first = TURNS.map((t) => draw(FIRST_LOOK, t));
  const sixty = (h: number) => h > 55 && h < 85;

  it('is about sixty pixels high here, as on a phone, or this would be about something else', () => {
    const rows = Array.from({ length: PIXELS }, (_, y) => first[0]!.rgb.slice(y * PIXELS * 3, (y + 1) * PIXELS * 3).some((n) => n >= 0));
    expect(rows.filter(Boolean).length).toSatisfy(sixty);
  });

  it('shows the orange of the flotilla from every side, in every look, about as much as that of the first', () => {
    let least = { part: Infinity, who: '' };
    // The orange goes by the shape alone, so the colours of all the rest stay as they are. The smallest in a vest show the least of it.
    for (const cut of LOOKS.cut) for (const own of LOOKS.own) for (const orange of LOOKS.orange) {
      for (const t of orange === 'vest' ? TURNS : [1]) {
        const look: Look = { ...FIRST_LOOK, build: 'slight', cut, own, orange };
        const part = draw(look, t).orange / first[t]!.orange;
        if (part < least.part) least = { part, who: `${cut}, ${own}, ${orange}, turn ${t}` };
        if (orange !== 'vest') expect(part, `${cut} ${own} ${orange}`).toBeGreaterThan(1);
      }
    }
    console.log(`least orange: ${(least.part * 100).toFixed(0)} % of that of the first (${least.who})`);
    expect(least.part).toBeGreaterThan(0.65);
    for (const build of LOOKS.build) expect(draw({ ...FIRST_LOOK, build }, 1).orange).toBeGreaterThanOrEqual(draw({ ...FIRST_LOOK, build: 'slight' }, 1).orange);
  });

  it('is plainly another one than that of the survivor before, from every side', () => {
    const all: number[] = [];
    for (let seed = 0; seed < 25; seed++) {
      let last = FIRST_LOOK;
      for (let nth = 2; nth < 7; nth++) {
        const look = lookFor(seed, nth, last);
        for (const t of [0, 1]) all.push(unlike(draw(last, t), draw(look, t)));
        last = look;
      }
    }
    all.sort((a, b) => a - b);
    console.log(`two in a row: at least ${(all[0]! * 100).toFixed(0)} % of the figure is of another colour or shape, ${(all[all.length >> 1]! * 100).toFixed(0)} % in the middle of ${all.length}`);
    expect(all[0]).toBeGreaterThan(0.33);
    // What the measure says about two who are hard to tell apart.
    expect(unlike(first[0]!, draw(FIRST_LOOK, 0))).toBe(0);
    expect(unlike(first[0]!, draw({ ...FIRST_LOOK, skin: 'fair', cut: 'beard' }, 0))).toBeLessThan(0.1);
  });
});

describe('the page about the end', () => {
  const said = (bags: Parameters<typeof defeatPage>[0]['bags']) => defeatPage({ name: 'Maren Quist', days: 3.2, cause: 'boar', bags }).replace(/<[^>]*>/g, ' ');
  it('names every place where something lies, and says nothing about a bag if there is none', () => {
    expect(said([])).not.toMatch(/bag|carried|lies/);
    expect(said(['coast'])).toContain('The bag still lies on the Wreck Coast, for whoever comes next.');
    expect(said(['tidewell'])).toContain('The bag still lies in the Tidewell, for whoever comes next.');
    expect(said(['ridge', 'tidewell'])).toContain('What was carried still lies on Cinder Ridge and in the Tidewell, for whoever comes next.');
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
