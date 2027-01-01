import { describe, expect, it } from 'vitest';
import { ATTENTION, STAGES } from '../../src/data/attention.ts';
import { ITEMS } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { RACK } from '../../src/data/structures.ts';
import { besiege, duel, LAYOUTS, type Hand, type LayoutId, type Weighed } from '../helpers/scales.ts';

type Raids = Record<'health' | 'pieces' | 'seconds' | 'caught', number>;

/** What docs/BALANCE.md says each weapon, meal and base is for. `scripts/scales.ts` prints all of it, on more seeds. */

describe('no weapon makes the others pointless', () => {
  const SEEDS = 10;
  const TWO = ['watcher', 'watcher'] as const;
  const weigh = (hand: Hand, who: Parameters<typeof duel>[0] = [...TWO]): Weighed => {
    const w = duel(who, hand, 'clumsy', SEEDS);
    console.log(`${hand ?? 'hands'} against ${who.join(', ')}: ${w.won} of ${SEEDS} won, ${w.seconds.toFixed(1)} s, ${w.lost.toFixed(0)} health, ${w.arrows.toFixed(1)} arrows`);
    return w;
  };

  it('each step from bare hands to the machete is worth its materials', { meta: { seconds: 90 } }, () => {
    const [hands, club, spear, machete] = [weigh(null), weigh('club'), weigh('spear'), weigh('machete')];
    expect(club.lost).toBeLessThan(hands.lost * 0.7);
    expect(club.seconds).toBeLessThan(hands.seconds * 0.7);
    expect(spear.lost).toBeLessThan(club.lost * 0.7);
    // The machete is the quicker one, and the spear with its reach stays the safer one.
    expect(machete.seconds).toBeLessThan(spear.seconds);
    expect(spear.lost).toBeLessThanOrEqual(machete.lost);
  });

  it('the bow is for the first ones that come, and a whole raid gets to whoever has nothing else', { meta: { seconds: 60 } }, () => {
    const raid = ['breaker', 'watcher', 'watcher', 'caller', 'watcher'] as const;
    const bow = weigh('bow', [...raid]);
    expect(bow.won).toBe(SEEDS);
    expect(bow.lost).toBeGreaterThan(18);
    expect(bow.arrows).toBeGreaterThan(6);
    // By the second it does no more than the first axe. Reach and quiet are what it is made for.
    const rate = (hand: 'bow' | 'spear' | 'stoneAxe') => ITEMS[hand].tool!.damage / ITEMS[hand].tool!.swing;
    expect(rate('bow')).toBeLessThan(rate('stoneAxe'));
    expect(rate('bow')).toBeLessThan(rate('spear') * 0.6);
  });
});

describe('no meal makes the others pointless', () => {
  const use = (item: 'berries' | 'cookedMeat' | 'driedMeat' | 'stew' | 'ration') => ITEMS[item].use!;
  it('whatever takes longer to make gives more', () => {
    // The rack costs wood, rope and two minutes, and the salt a drink now and then.
    expect(RACK.seconds).toBeGreaterThan(60);
    expect(use('driedMeat').hunger! + use('driedMeat').thirst!).toBeGreaterThan(use('cookedMeat').hunger! + 3);
    expect(use('stew').hunger!).toBeGreaterThan(use('driedMeat').hunger!);
    expect(use('stew').health! + use('stew').warmth!).toBeGreaterThan(0);
    // Berries need nothing but a hand, and fill the bag for it: a stack is less than three cooked pieces.
    expect(use('berries').hunger! * ITEMS.berries.stack).toBeLessThan(use('cookedMeat').hunger! * 3);
  });
});

describe('no base makes the others pointless', () => {
  const seeds = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
  const raids = (layout: LayoutId, weapon: Hand, skill: 'clumsy' | null) => {
    const all = seeds.map((seed) => besiege(layout, seed, { weapon, skill }));
    const mean = (of: 'health' | 'pieces' | 'seconds') => all.reduce((n, s) => n + s[of], 0) / all.length;
    const r = { health: mean('health'), pieces: mean('pieces'), seconds: mean('seconds'), caught: all.filter((s) => s.fell).length };
    console.log(`${LAYOUTS[layout].name}, ${weapon ?? 'sits there'}: ${r.health.toFixed(0)} health, ${r.pieces.toFixed(1)} pieces, ${r.seconds.toFixed(0)} s, caught ${r.caught} of ${seeds.length}`);
    return r;
  };

  it('what is built is felt in a raid by somebody slow with a spear', { meta: { seconds: 180 } }, () => {
    const [camp, wood, stone, spikes] = (['camp', 'wood', 'stone', 'spikes'] as const).map((l) => raids(l, 'spear', 'clumsy')) as [Raids, Raids, Raids, Raids];
    expect(wood.health).toBeLessThan(camp.health);
    expect(stone.health).toBeLessThan(wood.health);
    expect(stone.pieces).toBeLessThan(wood.pieces);
    // Spikes at the gates end it sooner, and the open is over sooner than a closed ring.
    expect(spikes.seconds).toBeLessThan(wood.seconds * 0.8);
    expect(camp.seconds).toBeLessThan(wood.seconds);
  });

  it('none of them stands in for somebody who defends it, not even one with spikes', { meta: { seconds: 180 } }, () => {
    for (const layout of ['wood', 'stone', 'row'] as const) expect(raids(layout, null, null).caught, layout).toBeGreaterThan(7);
    // Two rows before every gate cost half as much again as the ring, and are no better than a coin.
    expect(raids('spikes', null, null).caught).toBeGreaterThan(3);
  });
});

describe('noise and quiet', () => {
  const { gains, fire, fades, fadesAway, sleep, afterRaid } = ATTENTION;
  const tree = 5 * gains.chop + gains.treeFall;
  const day = TIME.day / 60;
  const night = (TIME.day - TIME.nightStarts) / 60;

  it('somebody who fells two trees a day, keeps a fire at night and fights can expect a raid within two weeks, and within one if they fell seven', () => {
    const lives = (trees: number) => trees * tree + gains.kill + 6 * gains.fight + night * fire - day * fades;
    expect(lives(2) * 14).toBeGreaterThan(STAGES.raid);
    expect(lives(7) * 7).toBeGreaterThan(STAGES.raid);
    // After one, there is at least a night without.
    expect(afterRaid + lives(7)).toBeLessThan(STAGES.raid);
  });

  it('somebody who fells a few trees, lights no fire and sleeps is forgotten', () => {
    expect(3 * tree).toBeLessThan(day * fades + sleep);
  });

  // The first numbers of the balance pass had them scouted on half of their evenings and probed on every fifth. 12 of 26 careless bots were lost in ten days, and 3 before.
  it('somebody who fells four trees and fights by day, but sleeps at night, is not what draws them', () => {
    expect(4 * tree + 2 * gains.kill + 12 * gains.fight).toBeLessThan(day * fades + sleep);
  });

  it('a day far from home and a night asleep take back a whole stage', () => {
    expect((fades + fadesAway) * day + sleep).toBeGreaterThan(STAGES.probe - STAGES.scout);
  });
});
