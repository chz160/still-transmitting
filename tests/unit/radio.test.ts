import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Stage } from '../../src/data/attention.ts';
import { TIME } from '../../src/data/light.ts';
import { RADIO_SAID, type RadioWord } from '../../src/data/music.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Sim } from '../../src/sim/sim.ts';
import type { Kept } from '../../src/sim/types.ts';
import { RadioWords } from '../../src/ui/radio.ts';
import { atStage } from '../helpers/attention.ts';
import { captive } from '../helpers/captive.ts';

let kept: Record<string, string>;
beforeEach(() => {
  kept = {};
  vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
});
afterEach(() => vi.unstubAllGlobals());

function game(stage: Stage, seed = 3): Sim {
  const sim = newGame({ seed, area: 'island', peaceful: true });
  // Noon of the fourth day.
  sim.state.tick = (3 * TIME.day + 150 - TIME.start) * TICK_RATE;
  atStage(sim, stage);
  return sim;
}
/** Which of them it was. */
const word = (text: string | null) => (text === null ? null : (Object.entries(RADIO_SAID).find(([, t]) => t === text)![0] as RadioWord));
const hears = (r: RadioWords, sim: Sim, times = 1) => Array.from({ length: times }, () => word(r.heard(sim, sim.state.attention.stage)));

describe('the few words about the radio', () => {
  it('come one at a time: what it is, what they do, and what one can do about it. After that the radio is on its own', () => {
    const r = new RadioWords();
    expect(hears(r, game('scout'), 6)).toEqual(['what', 'scout', 'noise', 'quiet', null, null]);
    expect(hears(r, game('probe'), 2)).toEqual(['probe', null]);
    expect(hears(r, game('raid'), 2)).toEqual(['raid', null]);
    // Up and down again for days.
    for (const stage of ['scout', 'probe', 'scout', 'raid', 'probe'] as const) expect(hears(r, game(stage), 2)).toEqual([null, null]);
  });

  it('do not call it news when the interest is less than it has been', () => {
    const r = new RadioWords();
    expect(hears(r, game('raid'), 4)).toEqual(['what', 'raid', 'noise', 'quiet']);
    expect(hears(r, game('probe'))).toEqual([null]);
    expect(hears(r, game('scout'))).toEqual([null]);
  });

  it('are not said again after a reload or in an older save of the same game, but in a new game they are', () => {
    expect(hears(new RadioWords(), game('scout'), 2)).toEqual(['what', 'scout']);
    expect(hears(new RadioWords(), game('scout'), 3)).toEqual(['noise', 'quiet', null]);
    expect(hears(new RadioWords(), game('scout', 4))).toEqual(['what']);
    // Nor is the game itself told of it.
    expect(JSON.stringify(game('scout').state)).not.toMatch(/told|said/);
  });

  it('come once also where nothing can be kept or what is there is damaged', () => {
    for (const bad of ['{', 'null', '7', '[]', '{"seed":3,"said":7}', '{"seed":3,"said":[1,null]}']) {
      for (const k of Object.keys(kept)) kept[k] = bad;
      expect(hears(new RadioWords(), game('scout')), bad).toEqual(['what']);
    }
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
    const r = new RadioWords();
    expect(hears(r, game('scout'), 5)).toEqual(['what', 'scout', 'noise', 'quiet', null]);
  });

  it('wait while somebody is near, on the night of a raid also when it is over, and are true without the pack as well', () => {
    const r = new RadioWords();
    const sim = game('raid');
    const { player: p, attention: a } = sim.state;
    sim.state.kept = [{ area: 'island', x: p.x + 8, y: p.y, dead: false } as Kept];
    expect(hears(r, sim)).toEqual([null]);
    sim.state.kept = [];
    a.raid = { over: false, group: 0, from: 0, since: 0, at: 1e9 };
    expect(hears(r, sim)).toEqual([null]);
    a.raid.over = true;
    expect(hears(r, sim)).toEqual([null]);
    a.raid = null;
    // A few things left behind somewhere are a lost pack for as long as they lie there, and must not keep back what the radio is.
    sim.state.packs = [{ id: 1, area: 'tidewell', x: 1, y: 1, pack: [], weapon: null, quick: null }];
    expect(hears(r, sim, 2)).toEqual(['what', 'raid']);
  });

  it('tell once that it is silent because they have lost interest, and never because of a load, a cave or a raid that is over', () => {
    const r = new RadioWords();
    const sim = game('watch');
    const look = () => word(r.look(sim));
    // Nobody has heard anything yet that could be missing.
    expect([look(), look()]).toEqual([null, null]);
    atStage(sim, 'scout');
    expect(look()).toBe(null);
    hears(r, sim, 2);
    // A raid that is over leaves the stage as it is until dawn.
    sim.state.attention.raid = { over: true, group: 0, from: 0, since: 0, at: 0 };
    expect(look()).toBe(null);
    // An older save of the same game.
    atStage(sim, 'watch');
    r.begin();
    expect(look()).toBe(null);
    atStage(sim, 'scout');
    expect(look()).toBe(null);
    atStage(sim, 'watch');
    expect([look(), look()]).toEqual(['watch', null]);
    atStage(sim, 'scout');
    look();
    atStage(sim, 'watch');
    expect(look()).toBe(null);
  });

  it('wait until the player is out of the cave', () => {
    const sim = captive();
    const r = new RadioWords();
    atStage(sim, 'scout');
    expect(r.heard(sim, 'scout')).toBe(null);
    expect(r.look(sim)).toBe(null);
  });

  it('say with the very first figure that the radio needs nobody, and what to do instead', () => {
    for (const stage of ['scout', 'probe', 'raid'] as const) {
      kept = {};
      const first = new RadioWords().heard(game(stage), stage);
      expect(first, stage).toMatch(/radio .*by itself/);
      expect(first, stage).toMatch(/keep quiet/i);
    }
  });

  it('never send anybody to the bag, or to a radio that could be used', () => {
    const wrong = /\b(bag|pack|open|look|find|search|get|take|use|switch|turn|press|tap|hold|tune|listen|answer|call|reply|batter(y|ies)|on|off)\b(?! your radio:)/i;
    for (const t of Object.values(RADIO_SAID)) expect(t).not.toMatch(wrong);
    // What was there before, and worse.
    for (const t of ['The radio in your pack picks something up', 'Open your bag and switch the radio off', 'Turn your radio off', 'Look for the radio']) expect(t).toMatch(wrong);
  });

  it('do not count the ones who are heard: that would be taken for how many attack', () => {
    for (const t of Object.values(RADIO_SAID)) expect(t).not.toMatch(/\b(one|two|three|both|some|many|all|a crowd)\b/i);
  });

  it('are short, differ, name no stage and no number, and send nobody anywhere', () => {
    const all = Object.values(RADIO_SAID);
    expect(new Set(all).size).toBe(all.length);
    for (const t of all) {
      expect(t.length, t).toBeLessThanOrEqual(50);
      expect(t).not.toMatch(/\d|%|attention|stage|scout|probe|raid|siren|alarm|follow|here|nearby/i);
    }
    // Every one that goes with a stage says what it is that is heard.
    for (const w of ['what', 'scout', 'probe', 'raid', 'watch'] as const) expect(RADIO_SAID[w]).toMatch(/your radio/i);
  });
});
