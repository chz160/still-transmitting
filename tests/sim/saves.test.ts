import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { ANIMAL_KINDS, ARRIVAL, LIVES } from '../../src/data/animals.ts';
import { FIRST_LOOK, FIRST_NAMES, LAST_NAMES } from '../../src/data/survivors.ts';
import { TIME } from '../../src/data/light.ts';
import { SIGNAL } from '../../src/data/signal.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { Rng } from '../../src/sim/rng.ts';
import { cloneState, hashState, isSaved, migrate, openSave, SAVE_VERSION, seal, sumOf, type Saved } from '../../src/sim/save.ts';
import { Sim } from '../../src/sim/sim.ts';
import { solidGround } from '../../src/sim/world/area.ts';
import { isFinal } from '../../src/sim/systems/capture.ts';
import { applyNow } from '../../src/sim/systems/commands.ts';
import { endingOf } from '../../src/sim/systems/survivors.ts';
import { stepWeather } from '../../src/sim/systems/weather.ts';
import { idleInput, type GameState, type Input } from '../../src/sim/types.ts';
import { getArea } from '../../src/sim/world/world.ts';
import { breakOut } from '../helpers/captive.ts';
import { bout, fighter } from '../helpers/fighter.ts';
import { run, scriptedInputs } from '../helpers/inputs.ts';
import { ACTS, MAPS, richGame } from '../helpers/richGame.ts';
import { changes, fieldsOf, misfits, readShape, type Shape } from '../helpers/shape.ts';

const DIR = 'tests/fixtures/saves';
const json = <T>(file: string) => JSON.parse(readFileSync(`${DIR}/${file}`, 'utf8')) as T;
/** What versions 3 to 6 have in common with this one, as far as these tests ask. */
type OldGame = GameState;
const VERSIONS = Array.from({ length: SAVE_VERSION }, (_, i) => i + 1);
/** The stored games by name. From version 3 on there is one on each map. */
const GAMES = VERSIONS.flatMap((v) => (v < 3 ? [`v${v}`] : MAPS.map((map) => (map === 'test' ? `v${v}` : `v${v}.${map}`))));
/** One more of version 7: somebody who was just breaking the door of the cell when the page was closed. Their guards are where they were, and their pack is a heap in the hall. */
const CELL = 'v7.cell';
const BUILD = '2026-12-01 10:00';

const opened = (saved: unknown, build = BUILD): GameState => {
  const o = openSave(saved, build);
  if (!('state' in o)) throw new Error(`did not open: ${o.problem}`);
  return o.state;
};
/** The same copy with something else in it, and a checksum that is right. */
const forge = (saved: Saved, change: (state: GameState) => void, build = BUILD): Saved => {
  const state = JSON.parse(saved.text) as GameState;
  change(state);
  return seal(state, saved.n, saved.by, build);
};

describe('the shape of the state', () => {
  const HELP = 'The shape of GameState has changed. Players have games in the old one. Raise SAVE_VERSION in src/sim/save.ts, add a migration, run `npm run save:fixture` and commit what it writes. "Saves" in docs/ARCHITECTURE.md has the steps';
  const now = readShape();

  it('is the one that is stored for this version', () => {
    expect(existsSync(`${DIR}/v${SAVE_VERSION}.shape.json`), `Run \`npm run save:fixture\` for version ${SAVE_VERSION}`).toBe(true);
    expect(changes(json<Shape>(`v${SAVE_VERSION}.shape.json`), now), HELP).toEqual([]);
  });

  it('is watched closely enough to notice a field that comes, goes or changes, but not a new item', () => {
    const edited = (change: (text: string) => string) => changes(now, JSON.parse(change(JSON.stringify(now))) as Shape);
    expect(edited((t) => t)).toEqual([]);
    expect(edited((t) => t.replace('"blowAt":"number"', '"blowAt":"number","fame":"number"'))).toEqual(['state.fame was undefined, is "number"']);
    expect(edited((t) => t.replace('"blowAt":"number",', ''))).toHaveLength(1);
    expect(edited((t) => t.replace('"wear?":"number"', '"wear":"number"'))).not.toEqual([]);
    expect(edited((t) => t.replace('"grudge":"number"', '"grudge":"string"'))).toHaveLength(1);
    expect(edited((t) => t.replaceAll('"berries"', '"apple","berries"'))).toEqual([]);
    expect(edited((t) => t.replaceAll('"berries",', ''))).not.toEqual([]);
  });

  it('has a game in every field in the stored save, so that a migration is tried on all of them', () => {
    const stored = json<Shape>(`v${SAVE_VERSION}.shape.json`);
    const seen = new Set<string>();
    for (const game of GAMES.filter((g) => g.startsWith(`v${SAVE_VERSION}`))) expect(misfits(stored, json(`${game}.json`), seen)).toEqual([]);
    for (const act of ACTS) expect(misfits(stored, cloneState(richGame(act).state), seen)).toEqual([]);
    expect([...new Set(fieldsOf(stored.state))].filter((f) => !seen.has(f)), 'give these a value in tests/helpers/richGame.ts').toEqual([]);
  });
});

describe('older versions', () => {
  it('have a stored game and its shape each, and nothing is stored for one that does not exist', () => {
    expect(readdirSync(DIR).sort()).toEqual([...[...GAMES, CELL].map((g) => `${g}.json`), ...VERSIONS.map((v) => `v${v}.shape.json`)].sort());
  });

  it.each(GAMES)('%s loads, is brought up to date and can be played on', (game) => {
    const old = json<GameState>(`${game}.json`);
    const v = Number(/\d+/.exec(game)![0]);
    expect(old.v).toBe(v);
    expect(misfits(json<Shape>(`v${v}.shape.json`), old), 'the stored save fits its own shape').toEqual([]);
    const state = opened(seal(old, 1, 'a', BUILD));
    expect(state.v).toBe(SAVE_VERSION);
    expect(misfits(json<Shape>(`v${SAVE_VERSION}.shape.json`), state), 'the result of the migrations fits the present shape').toEqual([]);
    // What the player has is all there.
    for (const what of ['pack', 'needs', 'hp', 'weapon', 'x', 'y'] as const) expect(state.player[what]).toEqual(old.player[what]);
    expect(state.structures).toEqual(old.structures);
    expect(state.nodes).toEqual(old.nodes);
    expect(state.known).toEqual({ ...(v < 3 ? { region: null, seen: '', found: [] } : old.known), clues: v < 9 ? [] : old.known.clues });
    expect(state.caves).toEqual(v < 9 ? {} : old.caves);
    expect([state.attention, state.traces]).toEqual(v < 6 ? [{ value: 0, stage: 'watch', turned: 0, loud: null, raid: null, came: false }, []] : [old.attention, old.traces]);
    if (v >= 8) expect([state.weather, state.player.soaked]).toEqual([old.weather, old.player.soaked]);
    expect(state.kept.map((k) => k.type)).toEqual(old.kept.map((k) => k.type));
    const sim = new Sim(state);
    const next = scriptedInputs(3);
    for (let i = 0; i < 900; i++) sim.step(next());
    expect(misfits(json<Shape>(`v${SAVE_VERSION}.shape.json`), cloneState(sim.state))).toEqual([]);
  });

  it.each(GAMES.filter((g) => Number(/\d+/.exec(g)![0]) < 14))('%s, from before the signal, hears it half a minute later with its explanation, and finds what it has read as new in the journal', (game) => {
    const old = json<GameState>(`${game}.json`);
    const { tick, story, known } = opened(seal(old, 1, 'a', BUILD));
    // The notes have words of their own now, which nobody has read.
    expect(story).toEqual({ next: tick + SIGNAL.ashore * TICK_RATE, heard: false, noted: 0 });
    expect(known.clues).toEqual(old.known?.clues ?? []);
    expect(old.known?.clues ?? []).toHaveLength(Number(/\d+/.exec(game)![0]) >= 9 ? 1 : 0);
  });

  it('from before the animals get as many as a new game, one by one and out of sight, but none on the test map', () => {
    expect(opened(seal(json<GameState>('v3.json'), 1, 'a', BUILD))).toMatchObject({ animals: [], gone: [] });
    const sim = new Sim(opened(seal(json<GameState>('v3.island.json'), 1, 'a', BUILD)));
    expect(sim.state.animals).toEqual([]);
    for (let i = 0; sim.state.gone.length && i < 90 * 30; i++) {
      const before = new Set(sim.state.animals.map((an) => an.id));
      sim.state.player.hp = 100;
      sim.step(idleInput());
      const come = sim.state.animals.filter((an) => !before.has(an.id));
      expect(come.length).toBeLessThan(2);
      for (const an of come) expect(Math.hypot(an.x - sim.state.player.x, an.y - sim.state.player.y)).toBeGreaterThan(ARRIVAL.player - 1);
    }
    for (const kind of ANIMAL_KINDS) expect(sim.state.animals.filter((an) => an.kind === kind), kind).toHaveLength(LIVES[kind].n);
  });

  it.each(GAMES.filter((g) => Number(/\d+/.exec(g)![0]) < 8))('%s, from before the weather, is dry and stays clear for two minutes; after that weather comes, but not to the test map', (game) => {
    const old = json<OldGame>(`${game}.json`);
    const sim = new Sim(opened(seal(old, 1, 'a', BUILD)));
    const { state } = sim;
    expect(state.player.soaked).toBe(0);
    expect(state.weather).toMatchObject({ now: 'clear', since: old.tick, next: null });
    const seen = new Set<string>();
    for (let s = 0; s < 6000; s += 10) {
      if (s <= 120) expect(state.weather.now).toBe('clear');
      seen.add(state.weather.now);
      state.tick += 300;
      stepWeather(sim);
    }
    expect([...seen].sort()).toEqual(game.endsWith('.island') ? ['clear', 'fog', 'rain'] : ['clear']);
  });

  it('from before the weather and in a cave comes out under a sky that changes', () => {
    const sim = new Sim(opened(forge(seal(json<OldGame>('v7.island.json'), 1, 'a', BUILD), (s) => Object.assign(s.player, { area: 'tidewell' }))));
    expect(sim.state.weather.until).toBe(sim.state.tick + 3600);
  });

  it.each(['v3', 'v3.island', 'v4', 'v4.island', 'v5', 'v5.island'])('%s, from before attention, goes on at every hour of its day, also in the middle of a night, lying down, and with raiders about', (game) => {
    const old = json<OldGame>(`${game}.json`);
    const { nightStarts, day, duskStarts, start } = TIME;
    for (const n of [1, 4]) {
      for (const at of [1, 150, duskStarts - 0.05, duskStarts + 10, nightStarts + 5, 420, day - 0.05]) {
        for (const doing of ['stands', 'lies down'] as const) {
          const past = structuredClone(old);
          const then = Math.round(((n - 1) * day + at - start) * 30);
          if (then < 0) continue;
          const shift = then - past.tick;
          past.tick = then;
          for (const s of past.structures) for (const key of ['burns', 'since', 'next', 'ready'] as const) if (s[key] !== undefined) s[key] = Math.max(0, s[key] + shift);
          const bed = past.structures.find((s) => s.kind === 'shelter')!;
          Object.assign(past.player, { act: doing === 'lies down' ? { kind: 'work', verb: 'sleep', piece: bed.id, t: 1.1, dur: 1.2, done: false } : null, aim: null, pressed: null, dodge: null, wants: null });
          if (doing === 'lies down') {
            // In front of the shelter, with nobody near who would keep them awake.
            Object.assign(past.player, { x: bed.x + 0.5, y: bed.y + 2.5, prevX: bed.x + 0.5, prevY: bed.y + 2.5 });
            past.kept = [];
            past.animals = [];
          }
          const where = `${game}, day ${n}, ${at} s, ${doing}`;
          const { raid } = Object.values(past.groups)[0]!;
          expect(raid, 'the stored game has raiders in it').toBe(true);
          const state = opened(seal(past, 1, 'a', BUILD));
          expect(state.attention, where).toEqual({ value: 0, stage: 'watch', turned: 0, loud: null, raid: null, came: false });
          const sim = new Sim(state);
          const { x, y } = state.player;
          let woke = 0;
          // Past the next dusk and dawn.
          for (let i = 0; i < 18 * 30; i++) {
            Object.assign(sim.state.player, { x, y, hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
            // What nothing happens in is skipped, but every turn is played.
            if (i % 60 === 0 && i) sim.state.tick += 100 * 30;
            sim.step(idleInput());
            woke += sim.events.filter((e) => e.type === 'woke').length;
            expect(sim.events.filter((e) => e.type === 'raid'), where).toEqual([]);
          }
          if (doing === 'lies down' && at > duskStarts && at < day - 2) expect(woke, where).toBe(1);
          expect(sim.state.attention, where).toMatchObject({ stage: 'watch', raid: null });
          // Nobody was there in a night of which the old game knew nothing.
          expect(sim.state.traces, where).toEqual([]);
          for (const s of sim.state.structures) expect(s.taken, where).toBeUndefined();
          expect(misfits(json<Shape>(`v${SAVE_VERSION}.shape.json`), cloneState(sim.state)), where).toEqual([]);
        }
      }
    }
  });

  it.each(['v6', 'v6.island'])('%s, from before anybody was taken alive, goes on at every hour of its day with a raid that is coming, there or beaten, also if the player had just been beaten', (game) => {
    const old = json<OldGame>(`${game}.json`);
    const { nightStarts, day, duskStarts, start } = TIME;
    const shape = json<Shape>(`v${SAVE_VERSION}.shape.json`);
    for (const at of [1, 100, 200, duskStarts - 0.05, duskStarts + 10, nightStarts + 5, nightStarts + 40, 420, day - 0.05]) {
      for (const raid of ['none', 'coming', 'there', 'over'] as const) {
        if (raid !== 'none' && at < duskStarts) continue;
        for (const fallen of [false, true]) {
          const past = structuredClone(old);
          const then = Math.round((3 * day + at - start) * 30);
          const shift = then - past.tick;
          past.tick = then;
          for (const s of past.structures) for (const key of ['burns', 'since', 'next', 'ready'] as const) if (s[key] !== undefined) s[key] = Math.max(0, s[key] + shift);
          for (const t of past.traces) t.until += shift;
          const [group] = Object.keys(past.groups).map(Number);
          expect(past.groups[group!]!.raid, 'the stored game has raiders in it').toBe(true);
          if (raid === 'none' || raid === 'coming') Object.assign(past, { kept: [], groups: {} });
          past.attention = {
            ...past.attention, turned: 4 * 2 + (at >= duskStarts ? 1 : 0), stage: raid === 'none' ? 'probe' : 'raid', value: 81.5, came: raid === 'there' || raid === 'over',
            raid: raid === 'none' ? null : { since: then - 900, at: raid === 'coming' ? then + 300 : then - 30, from: 0.5, group: raid === 'coming' ? 0 : group!, over: raid === 'over' },
          };
          Object.assign(past.player, { act: null, pressed: null, dodge: null, wants: null }, fallen && { hp: 0, defeated: true, cause: 'kept', sinceHurt: 0.4 });
          const pack = structuredClone(past.player.pack);
          const where = `${game}, ${at.toFixed(0)} s, raid ${raid}, ${fallen ? 'fallen' : 'standing'}`;
          const state = opened(seal(past, 1, 'a', BUILD));
          expect(state.attention, where).toEqual(past.attention);
          expect(state.player, where).toMatchObject({ captured: false, waking: null, pack });
          expect([state.packs, state.quiet], where).toEqual([[], 0]);
          const sim = new Sim(state);
          let raids = 0;
          let taken = 0;
          const pieces = sim.state.structures.length;
          for (let i = 0; i < 20 * 30; i++) {
            if (!sim.state.player.defeated) Object.assign(sim.state.player, { hp: 100, needs: { hunger: 100, thirst: 100, warmth: 100 } });
            sim.step(idleInput());
            raids += sim.events.filter((e) => e.type === 'raid').length;
            taken += sim.events.filter((e) => e.type === 'captured').length;
          }
          expect(taken, where).toBe(fallen ? 1 : 0);
          // On the test map it is the clock that brings them.
          if (sim.state.player.area === 'island' && raid === 'coming' && at < 420) expect(raids, where).toBe(1);
          if (raid !== 'coming' && at !== duskStarts - 0.05) expect(raids, where).toBe(0);
          if (fallen) {
            expect(sim.state.player.area, where).toBe('tidewell');
            expect(sim.state.packs[0]!.pack, where).toEqual(pack);
            expect(sim.state.kept.every((k) => k.area === 'tidewell'), where).toBe(true);
            if (raid !== 'none') expect(sim.state.attention.raid, where).toBeNull();
            expect(sim.state.structures.length, where).toBe(pieces);
          }
          expect(misfits(shape, cloneState(sim.state)), where).toEqual([]);
        }
      }
    }
  });

  it('has somebody in the middle of an escape go on from there: the same door with the same blows, the same guards, and now with the rest of the cave around them', () => {
    const past = json<GameState>(`${CELL}.json`);
    const state = opened(seal(past, 1, 'a', BUILD));
    const cave = getArea('tidewell');
    const door = cave.nodes.find((n) => n.kind === 'cellDoor')!;
    expect(state).toMatchObject({
      nodes: { tidewell: { [door.tile]: { hp: 3 } } }, packs: past.packs, caves: {},
      player: { held: true, x: past.player.x, y: past.player.y, act: { node: door.tile }, aim: { on: 'node', id: door.tile }, pressed: { verb: 'force', id: door.tile } },
    });
    // The guards may stand where they stood, and so may the pack.
    expect(state.kept.map(({ id, x, y, post }) => [id, x, y, post])).toEqual(past.kept.map(({ id, x, y, post }) => [id, x, y, post]));
    expect(state.kept.map((k) => k.post)).toEqual(cave.cave!.guards);
    expect(past.packs.map(({ x, y }) => ({ x, y }))).toEqual([cave.cave!.heap]);
    // In a game that is not a peaceful one the others of the Hollow come to their posts.
    for (const peaceful of [true, false]) {
      const sim = new Sim(structuredClone({ ...state, visits: peaceful ? null : { next: 9e9, lull: 0 } }) as GameState);
      const events = [];
      for (let i = 0; i < 90 && sim.nodeOn(cave, door.tile); i++) {
        sim.step({ ...idleInput(), action: true });
        events.push(...sim.events);
      }
      // It had three blows left to take.
      expect(events.filter((e) => e.type === 'nodeHit')).toHaveLength(3);
      expect(events.at(-1)).toMatchObject({ type: 'nodeGone', node: door.tile });
      expect(sim.state.caves.tidewell).toMatchObject({ laid: ['machete', 'lantern'] });
      expect(sim.state.kept).toHaveLength(cave.cave!.guards.length + (peaceful ? 0 : cave.cave!.posts.length));
      const { seconds } = breakOut(sim, 3, { max: 120 });
      expect(seconds).toBeGreaterThan(0);
      expect(sim.state.player).toMatchObject({ area: 'island', held: false });
      // Whoever comes past the machete or the lantern takes them along.
      // Of the four drinks in this pack three can be carried without a waterskin. The fourth stays where it was.
      const three = past.packs[0]!.pack.map((s) => (s.item === 'cleanWater' ? { ...s, n: 3 } : s));
      expect(sim.state.player.pack.filter((s) => s.item !== 'machete' && s.item !== 'lantern')).toEqual(three);
      expect(sim.state.packs).toMatchObject([{ ...cave.cave!.heap, pack: [{ item: 'cleanWater', n: 1 }] }]);
    }
  });

  it('from before the survivors make the player the first of them, with what the state tells of what they did', () => {
    for (const map of ['v10', 'v10.island', 'v11', 'v11.island']) {
      const before = json<GameState>(`${map}.json`);
      const old = seal(before, 1, 'a', BUILD);
      const state = opened(old);
      const { player: p } = state;
      expect(p).toMatchObject({ nth: 1, look: FIRST_LOOK, ashore: { tick: 0 }, pack: before.player.pack, hp: before.player.hp });
      expect(FIRST_NAMES).toContain(p.name.split(' ')[0]);
      // They came ashore where a game begins on that map.
      expect({ x: p.ashore.x, y: p.ashore.y }).toEqual(getArea(p.area).spawn);
      expect(p.deeds).toMatchObject({ since: state.tick, read: ['logbook'], caves: expect.arrayContaining(['tidewell', 'rootcellar']), opened: expect.arrayContaining(['island rootcellar']), beaten: 0 });
      expect(p.deeds.built).toBeGreaterThan(20);
      expect(state.fallen).toEqual([]);
      // Tins that rattled go on doing so. Before version 11 there were none.
      expect(state.decoys).toEqual(before.v < 11 ? [] : before.decoys);
      expect(state.decoys).toHaveLength(before.v < 11 ? 0 : 2);
      // They have been to the cell, and what lies there is what they have not fetched.
      expect(p.lost).toEqual({ pack: before.packs[0]!.id, carried: before.packs[0]!.pack });

      // Whoever had died for good in it finds the page about that, and somebody else goes on.
      const over = structuredClone(before);
      Object.assign(over.player, { defeated: true, captured: true, held: false, hp: 0, cause: 'thirst' });
      const sim = new Sim(opened(seal(over, 1, 'a', BUILD)));
      const own = sim.state.structures.filter((o) => o.ruin === undefined).map((o) => o.id);
      expect(isFinal(sim)).toBe(true);
      expect(endingOf(sim)).toMatchObject({ name: p.name, cause: 'thirst' });
      applyNow(sim, [{ type: 'next' }]);
      expect(sim.state.player).toMatchObject({ nth: 2, defeated: false, hp: 100 });
      expect(sim.state.fallen).toMatchObject([{ name: p.name, cause: 'thirst', bags: [{ carried: before.player.pack }, { pack: before.packs[0]!.id, carried: before.packs[0]!.pack }] }]);
      // Their camp is a ruin now, with their number.
      expect(own.length).toBeGreaterThan(20);
      expect(sim.state.structures.length).toBeLessThan(own.length);
      expect(sim.state.structures.every((o) => own.includes(o.id) && o.ruin === 1)).toBe(true);
    }
  });

  it('are not guessed at if there is no way from them', () => {
    expect(() => migrate({ ...newGame({ seed: 1 }).state, v: 0 })).toThrow();
    expect(openSave(seal({ ...newGame({ seed: 1 }).state, v: 0 }, 1, 'a', BUILD), BUILD)).toEqual({ problem: 'damaged' });
  });
});

describe('a stored copy', () => {
  const state = richGame().state;
  const saved = seal(state, 5, 'a', BUILD);

  it('comes back as it was', () => {
    expect(isSaved(saved)).toBe(true);
    expect(opened(saved)).toEqual(state);
    expect(hashState(opened(JSON.parse(JSON.stringify(saved))))).toBe(hashState(state));
  });

  it('is refused if any part of it is damaged', () => {
    const r = Rng.seeded(1);
    for (let i = 0; i < 300; i++) {
      const at = r.int(0, saved.text.length - 1);
      const other = String.fromCharCode(saved.text.charCodeAt(at) ^ (1 << r.int(0, 4)));
      expect(openSave({ ...saved, text: saved.text.slice(0, at) + other + saved.text.slice(at + 1) }, BUILD), `character ${at}`).toEqual({ problem: 'damaged' });
    }
    // Cut off, doubled, a wrong number, a wrong version, or not a save at all.
    for (const bad of [{ ...saved, text: saved.text.slice(0, 3000) }, { ...saved, text: saved.text + saved.text }, { ...saved, n: 6 }, { ...saved, v: 1 }, { ...saved, v: 99 }, { ...saved, sum: undefined }, {}, null, 7, 'damaged', []]) {
      expect(openSave(bad, BUILD)).toEqual({ problem: 'damaged' });
    }
  });

  it('from a newer version is known as such, and not called damaged', () => {
    expect(openSave(seal({ ...state, v: SAVE_VERSION + 1 }, 5, 'a', '2027-01-01 10:00'), BUILD)).toEqual({ problem: 'newer' });
    // The same version, but with an item that only the newer build knows.
    const strange = (build: string) => forge(saved, (s) => (s.player.pack[0]!.item = 'telescope' as never), build);
    expect(openSave(strange('2027-01-01 10:00'), BUILD)).toEqual({ problem: 'newer' });
    expect(openSave(strange(BUILD), BUILD)).toEqual({ problem: 'damaged' });
  });

  it('is asked about every item in it, wherever that is: in the bag, on the ground, in a box, gone from a box or in the hands of a thief', () => {
    const places: Record<string, (s: GameState) => { item: string } | undefined> = {
      bag: (s) => s.player.pack[1],
      ground: (s) => s.drops[0],
      box: (s) => s.structures.find((o) => o.box)?.box![0],
      taken: (s) => s.structures.find((o) => o.taken)?.taken,
      thief: (s) => s.kept.find((o) => o.loot)?.loot,
    };
    for (const [where, find] of Object.entries(places)) {
      const put = (item: string) => forge(saved, (s) => (find(s)!.item = item), '2027-01-01 10:00');
      expect(openSave(put('stone'), BUILD), where).toHaveProperty('state');
      // `toString` is something that every object has.
      for (const item of ['telescope', 'toString']) expect(openSave(put(item), BUILD), where).toEqual({ problem: 'newer' });
    }
  });

  it('is asked about every kind of Kept in it: those who are there, and those who wait outside a cave', () => {
    const places: Record<string, (s: GameState, type: string) => void> = {
      there: (s, type) => (s.kept[0]!.type = type as never),
      waiting: (s, type) => (s.attention.raid!.left![1] = type as never),
    };
    for (const [where, put] of Object.entries(places)) {
      expect(openSave(forge(saved, (s) => put(s, 'watcher')), BUILD), where).toHaveProperty('state');
      for (const type of ['giant', 'toString']) {
        expect(openSave(forge(saved, (s) => put(s, type)), BUILD), where).toEqual({ problem: 'damaged' });
        expect(openSave(forge(saved, (s) => put(s, type), '2027-01-01 10:00'), BUILD), where).toEqual({ problem: 'newer' });
      }
    }
    // Nobody waits, or there is no raid at all.
    expect(openSave(forge(saved, (s) => delete s.attention.raid!.left), BUILD)).toHaveProperty('state');
    expect(openSave(forge(saved, (s) => (s.attention.raid = null)), BUILD)).toHaveProperty('state');
  });

  it('that the game could not go on from is refused before it is played', () => {
    expect(openSave(forge(saved, (s) => (s.player.act = { kind: 'attack' } as never)), BUILD)).toHaveProperty('state');
    expect(openSave(forge(saved, (s) => delete (s as Partial<GameState>).kept), BUILD)).toEqual({ problem: 'damaged' });
    expect(openSave(forge(saved, (s) => (s.player.x = null as never)), BUILD)).toEqual({ problem: 'damaged' });
  });

  it('has no time of day, no address and no name of anyone in it', () => {
    expect(Object.keys(saved).sort()).toEqual(['build', 'by', 'land', 'n', 'sum', 'text', 'v']);
    // The only names in it are those of the survivors, who are made up here.
    const [first, last] = state.player.name.split(' ');
    expect(FIRST_NAMES).toContain(first);
    expect(LAST_NAMES).toContain(last);
  });
});

describe('a map that has changed since', () => {
  const other = (s: Saved): Saved => {
    const changed = { ...s, land: { test: 'another' } };
    return { ...changed, sum: sumOf(changed) };
  };

  it('keeps what the player has, and puts nobody inside a rock or into the sea', () => {
    const sim = richGame();
    const { player: p, structures, drops } = sim.state;
    const a = sim.area;
    const boulder = a.nodes.find((n) => n.kind === 'boulder' && sim.nodeOn(a, n.tile))!;
    for (const at of [{ x: 1.5, y: 1.5 }, { x: boulder.x, y: boulder.y }]) {
      Object.assign(p, at, { act: null });
      Object.assign(drops[0]!, at);
      const state = opened(other(seal(sim.state, 5, 'a', BUILD)));
      expect(Math.hypot(state.player.x - at.x, state.player.y - at.y)).toBeGreaterThan(0.3);
      expect(state.player.pack).toEqual(p.pack);
      expect(state.structures.map((s) => s.id)).toEqual(structures.map((s) => s.id));
      expect(state.drops).toHaveLength(drops.length);
      // Only somebody at a post on another map is left.
      expect(state.kept.map((k) => k.id)).toEqual(sim.state.kept.filter((k) => k.area !== p.area).map((k) => k.id));
      expect(state.kept.every((k) => k.post)).toBe(true);
      // Out of there, and free to walk.
      const next = new Sim(state);
      const from = { x: state.player.x, y: state.player.y };
      let far = 0;
      for (const move of [{ x: 1, y: 0 }, { x: 0, y: 1 }, { x: -1, y: 0 }, { x: 0, y: -1 }]) {
        run(next, 1, { move });
        far = Math.max(far, Math.hypot(next.state.player.x - from.x, next.state.player.y - from.y));
      }
      expect(far).toBeGreaterThan(1);
    }
  });

  it('leaves nobody in a hollow or on a rock with no way out, as if the land had moved under them', () => {
    const { state } = richGame('work', 'island');
    const sim = new Sim(state);
    const a = sim.area;
    // From the shore with everything felled and cleared. What is left is ground that nobody gets on to, and so not off it either.
    const walks = new Uint8Array(a.w * a.h);
    const todo = [Math.floor(a.spawn.y) * a.w + Math.floor(a.spawn.x)];
    for (let t = todo.pop(); t !== undefined; t = todo.pop()) {
      if (walks[t]) continue;
      walks[t] = 1;
      for (const o of [t - 1, t + 1, t - a.w, t + a.w]) if (!walks[o] && Math.abs(a.height[o]! - a.height[t]!) <= 1 && !solidGround(a, o % a.w, Math.floor(o / a.w))) todo.push(o);
    }
    const pockets = [...walks.keys()].filter((t) => !walks[t] && !solidGround(a, t % a.w, Math.floor(t / a.w)) && !sim.nodeOn(a, t));
    expect(pockets.length).toBeGreaterThan(50);
    for (const t of pockets.filter((_, i) => i % 12 === 0)) {
      Object.assign(state.player, { x: (t % a.w) + 0.5, y: Math.floor(t / a.w) + 0.5, act: null });
      const { player } = opened({ ...other(seal(state, 5, 'a', BUILD)) });
      expect(walks[Math.floor(player.y) * a.w + Math.floor(player.x)], `from ${t % a.w}, ${Math.floor(t / a.w)}`).toBe(1);
      expect(Math.hypot(player.x - state.player.x, player.y - state.player.y)).toBeLessThan(12);
    }
  });

  it('begins the map page anew if the island has another size, because the same squares would lie elsewhere', () => {
    const { state } = richGame('work', 'island');
    const seen = (known: string, land: string) => {
      const saved = seal({ ...state, known: { ...state.known, seen: known } }, 5, 'a', BUILD);
      const changed = { ...saved, land: { island: land } };
      return opened({ ...changed, sum: sumOf(changed) }).known;
    };
    expect(seen(state.known.seen, 'another')).toEqual(state.known);
    expect(state.known.seen).toHaveLength(676);
    expect(seen('f'.repeat(700), 'another')).toEqual({ ...state.known, seen: '' });
  });

  it('sends the animals off to come again elsewhere, or they could stand in a rock, and none of them is lost or doubled', () => {
    const { state } = richGame('work', 'island');
    const dead = state.animals.filter((an) => an.mode === 'down').length;
    expect(dead).toBe(1);
    const next = opened({ ...other(seal(state, 5, 'a', BUILD)) });
    expect(next.animals).toEqual([]);
    expect(next.gone).toHaveLength(state.gone.length + state.animals.length - dead);
  });

  it('takes away decoys and arrows, which could lie in a rock, but only on the map that has changed', () => {
    const { state } = richGame('work', 'island');
    state.decoys[1]!.area = 'tidewell';
    expect([state.decoys.length, state.arrows.length]).toEqual([2, 1]);
    const saved = seal(state, 5, 'a', BUILD);
    const changed = { ...saved, land: { ...saved.land, island: 'another' } };
    const next = opened({ ...changed, sum: sumOf(changed) });
    expect([next.decoys, next.arrows]).toEqual([[state.decoys[1]], []]);
  });

  it('changes nothing at all if the map is the same', () => {
    const sim = richGame();
    sim.state.player.x = 1.5;
    expect(opened(seal(sim.state, 5, 'a', BUILD))).toEqual(sim.state);
  });
});

describe('a loaded game goes on exactly like the one that was never closed', () => {
  /** Closes the game and opens it again after some of its ticks, next to one that goes on. */
  function twin(sim: Sim, next: (sim: Sim) => Input, ticks: number, closeAt: (i: number, sim: Sim) => boolean, least = 0): number {
    let other = new Sim(cloneState(sim.state));
    let closed = 0;
    for (let i = 0; i < ticks; i++) {
      if (closeAt(i, sim)) {
        other = new Sim(opened(seal(other.state, i + 1, 'a', BUILD)));
        closed++;
      }
      // Nobody may be beaten, or there is nothing left to compare.
      for (const { state } of [sim, other]) state.player.hp = Math.max(state.player.hp, least);
      const input = next(sim);
      sim.step(input);
      other.step(JSON.parse(JSON.stringify(input)) as Input);
      if (JSON.stringify(other.events) !== JSON.stringify(sim.events)) throw new Error(`other events ${i} ticks in`);
      if (i % 10 === 0 && hashState(other.state) !== hashState(sim.state)) throw new Error(`other state ${i} ticks in, closed ${closed} times`);
    }
    expect(hashState(other.state)).toBe(hashState(sim.state));
    return closed;
  }

  it('over many random games, closed at random moments', () => {
    let closed = 0;
    for (let seed = 1; seed <= 24; seed++) {
      const r = Rng.seeded(seed);
      const area = MAPS[seed % MAPS.length]!;
      const sim = seed % 3 ? newGame({ seed, area }) : richGame(ACTS[(seed / 3) % ACTS.length], area);
      // Any time of the day.
      sim.state.tick += r.int(0, 14_000);
      const next = scriptedInputs(seed);
      closed += twin(sim, next, 1200, () => r.chance(0.02), 20);
    }
    expect(closed).toBeGreaterThan(300);
  });

  it('in the middle of a fight, with every blow, call, fall and dodge', () => {
    const seen = new Set<string>();
    for (let seed = 1; seed <= 8; seed++) {
      const sim = bout(seed, ['breaker', 'caller', 'watcher', 'watcher'], () => ({}), { max: 0.2 }).sim;
      const play = fighter(seed);
      twin(sim, (s) => ({ ...idleInput(), ...play(s) }), 1500, (i, s) => {
        for (const k of s.state.kept) seen.add(k.mode);
        if (s.state.player.dodge) seen.add('dodge');
        if (s.state.player.act) seen.add('blow');
        return i % 7 === 0;
      }, 50);
    }
    for (const what of ['strike', 'call', 'down', 'dodge', 'blow', 'charge', 'stagger', 'recover']) expect([...seen]).toContain(what);
  });

  it('in the middle of every kind of act, on every tick of it', () => {
    for (const area of MAPS) for (const act of ACTS) {
      const sim = richGame(act, area);
      sim.state.kept = [];
      expect(sim.state.player.act?.kind).toBe(act);
      twin(sim, () => ({ ...idleInput(), action: true }), 60, () => true);
    }
  });
});
