import { readdirSync, readFileSync } from 'node:fs';
import { MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { ANIMALS } from '../../src/data/animals.ts';
import { SOUND_CUES, type SoundName } from '../../src/data/cues.ts';
import { DECOY } from '../../src/data/gear.ts';
import { FEEL, type Moment } from '../../src/data/feel.ts';
import { byEar, DIFFICULTIES, feels, marks, SHOWN, SIGNAL_ROWS, SOUND_ROWS, STAY_AWAY, tells, type Difficulty, type Row, type SignalName } from '../../src/data/difficulty.ts';
import { KEPT } from '../../src/data/enemies.ts';
import { BLOWS, type Blow } from '../../src/data/warden.ts';
import { KeptView } from '../../src/render/actors.ts';
import { AnimalView } from '../../src/render/animals.ts';
import { ChamberView } from '../../src/render/chamber.ts';
import { DecoysView } from '../../src/render/decoys.ts';
import type { Figure } from '../../src/render/models/people.ts';
import { WardenView } from '../../src/render/warden.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { spawnAnimal } from '../../src/sim/systems/animals.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import type { Animal, Kept, KeptMode } from '../../src/sim/types.ts';
import { him, inTheRoom } from '../helpers/chamber.ts';

/** How much of the game is shown on each difficulty (#231). What the page shows of it is in `tests/e2e/difficulty.spec.ts`. */

describe('the table', () => {
  it('is the one that was decided on', () => {
    const row = (easy: boolean, normal: boolean, hard: boolean) => ({ easy, normal, hard });
    expect(SHOWN).toEqual({
      attack: row(true, true, false), raid: row(true, true, false),
      kept: row(true, false, false), around: row(true, false, false), signal: row(true, false, false), earshot: row(true, false, false),
      // Not in the issue. "On hard you see none of them."
      landmark: row(true, true, false),
    });
    // Whatever is only there to tell something, on Hard there is none of it.
    for (const what of Object.keys(SIGNAL_ROWS) as SignalName[]) expect([tells('easy', what), tells('hard', what)], what).toEqual([true, false]);
  });

  it('has every sound with a mark in one of its rows, so Easy marks all that it did before and Hard none', () => {
    expect(Object.keys(SOUND_ROWS).sort()).toEqual(Object.keys(SOUND_CUES).sort());
    for (const [name, cue] of Object.entries(SOUND_CUES) as [SoundName, object][]) {
      if (!('mark' in cue)) continue;
      expect(SOUND_ROWS[name], name).not.toBe('told');
      expect([marks('easy', name), marks('hard', name)], name).toEqual([true, false]);
    }
  });

  it('leaves Normal the marks of an attack and of a raid, and nothing else', () => {
    const left = (Object.keys(SOUND_CUES) as SoundName[]).filter((s) => 'mark' in SOUND_CUES[s] && marks('normal', s));
    expect(left.sort()).toEqual(['bough', 'charge', 'gallop', 'gasp', 'heave', 'hoist', 'slam', 'snort', 'stamp', 'surge', 'sweep', 'well', 'windup']);
    // What is red at the edge is the call to dodge, and nothing that calls for that is missing.
    for (const [name, cue] of Object.entries(SOUND_CUES) as [SoundName, { mark?: string }][]) if (cue.mark === 'threat') expect(left, name).toContain(name);
  });

  it('is asked by whatever is drawn only to tell the player something', () => {
    const files = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'data/difficulty.ts').map((f) => readFileSync(`src/${f}`, 'utf8'));
    const code = files.join('\n');
    for (const name of Object.keys(SIGNAL_ROWS)) expect(code, name).toMatch(new RegExp(`(tells\\([^;\\n]*, '${name}'\\)|point\\('${name}',)`));
    // Two ways to a mark at the edge, and both ask the table.
    expect(code.match(/hud\.cue\(/g)).toHaveLength(2);
    const main = readFileSync('src/main.ts', 'utf8');
    expect(main).toMatch(/marks\(this\.sim\.state\.difficulty, name\).*this\.hud\.cue\(/);
    expect(main).toMatch(/if \(tells\(this\.sim\.state\.difficulty, what\)\) this\.hud\.cue\(/);
  });

  it('is asked before the phone buzzes', () => {
    for (const d of DIFFICULTIES) expect((Object.keys(FEEL) as Moment[]).filter((m) => !feels(d, m)), d).toEqual(d === 'hard' ? ['coming', 'raid'] : []);
    // The whole game goes through one place. The pages of the bag have only the answer to a tap that did nothing.
    const calls = readdirSync('src', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && f !== 'platform/screen.ts').flatMap((f) => [...readFileSync(`src/${f}`, 'utf8').matchAll(/(?<![\w.])vibrate\((.*?)\)/g)].map((m) => m[1]!));
    expect([...new Set(calls)].sort()).toEqual(["'refused'", 'moment']);
    expect(readFileSync('src/main.ts', 'utf8')).toMatch(/if \(feels\(this\.sim\.state\.difficulty, moment\)\) vibrate\(moment\)/);
  });

  it('has the player go by ear wherever the Kept are not marked', () => expect(DIFFICULTIES.map(byEar)).toEqual([false, true, true]));

  it('changes how often somebody comes on Easy alone', () => {
    expect([STAY_AWAY.normal, STAY_AWAY.hard]).toEqual([{ part: 0, brings: 0 }, { part: 0, brings: 0 }]);
    expect(STAY_AWAY.easy.part).toBeGreaterThanOrEqual(0.2);
    expect(STAY_AWAY.easy.part).toBeLessThanOrEqual(0.25);
  });
});

const shownOn = (row: Row) => DIFFICULTIES.filter((d) => SHOWN[row][d]);
const on = (what: SignalName) => DIFFICULTIES.filter((d) => tells(d, what));
const glow = (f: Figure | { mesh: { material: unknown } }) => Math.max(...((f.mesh.material as { emissive?: { toArray(): number[] } }).emissive?.toArray() ?? [0]));
const turns = (f: Figure) => f.bones.flatMap((b) => [b.rotation.x, b.rotation.y, b.rotation.z]);
/** The most that any limb has turned. */
const moved = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)));

/** One of the Kept beside the player who raises an arm, drawn for so long as the blow takes. What has changed about the body when this part of it is over, and how much it glows. */
function raised(difficulty: Difficulty, type: 'hollow' | 'watcher' | 'breaker', mode: KeptMode = 'strike', part = 0.5) {
  const sim = newGame({ seed: 1, peaceful: true, difficulty });
  const { x, y } = sim.state.player;
  const k = spawnKept(sim, type, x, y - 1.6);
  const v = new KeptView(type, new MeshBasicMaterial());
  for (let i = 0; i < 20; i++) v.sync(k, sim, sim.area, 1, 1 / 60);
  const rest = turns(v.figure);
  const takes = mode === 'sweep' ? KEPT.breaker.sweep!.windup : KEPT[type].windup;
  Object.assign(k, { mode, t: 0, until: takes } as Partial<Kept>);
  for (; k.t < takes * part; k.t += 1 / 60) v.sync(k, sim, sim.area, 1, 1 / 60);
  return { glow: glow(v.figure), moved: moved(rest, turns(v.figure)), pose: turns(v.figure), left: takes * (1 - part) };
}

describe('a blow', () => {
  it.each(['hollow', 'watcher', 'breaker'] as const)('of a %s is wound up the same on all of them, with time left to dodge, and glows only where the table says so', (type) => {
    const all = DIFFICULTIES.map((d) => raised(d, type));
    for (const o of all) {
      expect(o.pose).toEqual(all[0]!.pose);
      expect(o.moved).toBeGreaterThan(1);
      expect(o.left).toBeGreaterThan(0.2);
    }
    expect(DIFFICULTIES.filter((_, i) => all[i]!.glow > 0.1)).toEqual(shownOn('attack'));
  });

  it('that has to be dodged as well', () => {
    const all = DIFFICULTIES.map((d) => raised(d, 'breaker', 'sweep'));
    for (const o of all) expect([o.pose, o.moved > 1]).toEqual([all[0]!.pose, true]);
    expect(DIFFICULTIES.filter((_, i) => all[i]!.glow > 0.1)).toEqual(shownOn('attack'));
  });

  it('of a boar: it lowers its head on all of them, and glows only where the table says so', () => {
    const look = (difficulty: Difficulty) => {
      const sim = newGame({ seed: 1, peaceful: true, difficulty });
      const { x, y } = sim.state.player;
      const an = spawnAnimal(sim, 'boar', x + 2, y)!;
      const v = new AnimalView('boar', new MeshBasicMaterial());
      const draw = (mode: Animal['mode'], seconds: number) => {
        Object.assign(an, { mode, t: 0, way: null });
        for (; an.t < seconds; an.t += 1 / 60) v.sync(an, sim, sim.area, 1, 1 / 60);
        return (v.figure as Figure).bones.flatMap((b) => [b.rotation.x, b.position.y]);
      };
      const rest = draw('alert', 1);
      const low = draw('strike', ANIMALS.boar.fights!.windup / 2);
      return { low, moved: moved(rest, low), glow: glow(v.figure) };
    };
    const all = DIFFICULTIES.map(look);
    for (const o of all) expect([o.low, o.moved > 0.25]).toEqual([all[0]!.low, true]);
    expect(DIFFICULTIES.filter((_, i) => all[i]!.glow > 0.05)).toEqual(shownOn('attack'));
  });

  const MODES: Record<Blow, KeptMode> = { swing: 'swing', slam: 'slam', burst: 'burst', rush: 'brace' };
  it.each(Object.keys(BLOWS) as Blow[])('of the Warden, %s: he winds up on all of them, and the mark on the ground is only where the table says so', (blow) => {
    const look = (difficulty: Difficulty) => {
      const sim = inTheRoom({ stage: 2 });
      sim.state.difficulty = difficulty;
      sim.step({ move: { x: 0, y: 0 }, aim: null, action: false, dodge: false, commands: [] } as never);
      const k = him(sim);
      const v = new WardenView(new MeshBasicMaterial(), k.id);
      const room = new ChamberView(new MeshBasicMaterial(), new MeshBasicMaterial());
      const draw = () => {
        v.sync(k, sim, sim.area, 1, 1 / 60);
        room.update(sim, 1 / 60, undefined, 0.03);
      };
      Object.assign(k, { mode: 'stalk', t: 1, heard: null, quiet: 0 });
      for (let i = 0; i < 40; i++) draw();
      const rest = turns(v.figure);
      Object.assign(k, { mode: MODES[blow], t: 0, until: BLOWS[blow].windup, heard: { x: sim.state.player.x, y: sim.state.player.y } });
      for (; k.t < BLOWS[blow].windup / 2; k.t += 1 / 60) draw();
      return { pose: turns(v.figure), moved: moved(rest, turns(v.figure)), marked: room.marks.mesh.visible };
    };
    const all = DIFFICULTIES.map(look);
    for (const o of all) expect([o.pose, o.moved > 0.9]).toEqual([all[0]!.pose, true]);
    expect(DIFFICULTIES.filter((_, i) => all[i]!.marked)).toEqual(on('ground'));
  });
});

it('a decoy beats on all of them, and has its ring only where the table says so', () => {
  const look = (difficulty: Difficulty) => {
    const sim = newGame({ seed: 1, peaceful: true, difficulty });
    const { x, y } = sim.state.player;
    sim.state.decoys = [{ id: 1, area: sim.area.id, x: x + 1, y, from: { x, y }, air: 0, left: DECOY.rattles - 3.3, blows: 3, told: false }];
    const view = new DecoysView(new MeshBasicMaterial());
    view.update(sim, 0, false);
    return { tins: view.tins.mesh.count, ring: view.rings.mesh.visible };
  };
  const all = DIFFICULTIES.map(look);
  expect(all.map((o) => o.tins)).toEqual([1, 1, 1]);
  expect(DIFFICULTIES.filter((_, i) => all[i]!.ring)).toEqual(on('decoy'));
});
