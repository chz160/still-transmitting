import { describe, expect, it } from 'vitest';
import { ATTENTION, STAGES } from '../../src/data/attention.ts';
import { ITEMS } from '../../src/data/items.ts';
import { TIME } from '../../src/data/light.ts';
import { RACK } from '../../src/data/structures.ts';
import { besiege, duel, type Hand, type LayoutId, type Weighed } from '../helpers/scales.ts';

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
  it('what is built is felt in a raid, and nothing saves somebody who only sits there', { meta: { seconds: 180 } }, () => {
    const seeds = [1, 2, 3, 4, 5, 6];
    const mean = (layout: LayoutId, weapon: Hand, skill: 'clumsy' | null, of: 'health' | 'pieces' | 'seconds') => seeds.reduce((n, seed) => n + besiege(layout, seed, { weapon, skill })[of], 0) / seeds.length;
    const [camp, wood, stone] = (['camp', 'wood', 'stone'] as const).map((l) => mean(l, 'spear', 'clumsy', 'health'));
    console.log(`health lost with a spear: ${camp!.toFixed(0)} in the open, ${wood!.toFixed(0)} behind wood, ${stone!.toFixed(0)} behind stone`);
    expect(wood!).toBeLessThan(camp!);
    expect(stone!).toBeLessThan(wood!);
    // Spikes at the gates end it sooner.
    expect(mean('spikes', 'spear', 'clumsy', 'seconds')).toBeLessThan(mean('wood', 'spear', 'clumsy', 'seconds') * 0.8);
    expect(seeds.filter((seed) => besiege('stone', seed, { weapon: null, skill: null }).fell).length).toBeGreaterThan(4);
  });
});

describe('noise and quiet', () => {
  const { gains, fire, fades, fadesAway, sleep, afterRaid } = ATTENTION;
  const tree = 5 * gains.chop + gains.treeFall;
  const day = TIME.day / 60;
  const night = (TIME.day - TIME.nightStarts) / 60;

  it('somebody who fells two trees a day, keeps a fire at night and fights can expect a raid in their third week, and in the first if they fell seven', () => {
    const lives = (trees: number) => trees * tree + gains.kill + 6 * gains.fight + night * fire - day * fades;
    expect(lives(2) * 20).toBeGreaterThan(STAGES.raid);
    expect(lives(7) * 7).toBeGreaterThan(STAGES.raid);
    // After one, there is at least a night without.
    expect(afterRaid + lives(7)).toBeLessThan(STAGES.raid);
  });

  it('somebody who fells a few trees, lights no fire and sleeps is forgotten', () => {
    expect(3 * tree).toBeLessThan(day * fades + sleep);
  });

  it('a day far from home and a night asleep take back a whole stage', () => {
    expect((fades + fadesAway) * day + sleep).toBeGreaterThan(STAGES.probe - STAGES.scout);
  });
});
