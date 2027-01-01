import { describe, expect, it } from 'vitest';
import { MeshBasicMaterial } from 'three';
import { Signs, type Brushed } from '../../src/audio/signs.ts';
import { SOUNDS } from '../../src/audio/sound.ts';
import { BRUSHES, GLIMPSE, MARKS, SIGHT, SIGN, SIGNS, SOUND_CUES, SWAY } from '../../src/data/cues.ts';
import type { NodeKind } from '../../src/data/nodes.ts';
import { REGION_IDS } from '../../src/data/regions.ts';
import { KeptView } from '../../src/render/actors.ts';
import { PropsView } from '../../src/render/props.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { sees } from '../../src/sim/systems/light.ts';
import type { Kept } from '../../src/sim/types.ts';

it('every sound that comes from a place has a mark, and every other one says what is seen instead', () => {
  expect(Object.keys(SOUND_CUES).sort()).toEqual(Object.keys(SOUNDS).sort());
  for (const [name, cue] of Object.entries(SOUND_CUES)) {
    if ('mark' in cue) expect(Object.keys(MARKS), name).toContain(cue.mark);
    else expect(cue.told.length, name).toBeGreaterThan(5);
  }
  for (const name of Object.keys(SIGNS)) expect(SOUND_CUES[name as keyof typeof SIGNS]).toEqual({ mark: 'sign' });
});

/** Night, and nothing on the island but the plants near the start. */
function night(): Sim {
  const sim = newGame({ seed: 4, peaceful: true });
  sim.state.tick = 360 * 30;
  return sim;
}

/** Moves someone along by hand, for so many seconds, and collects what gives them away. */
function listen(sim: Sim, kept: Kept[], seconds: number, step: (k: Kept, t: number) => { x: number; y: number }) {
  const signs = new Signs();
  const heard: { sound: string; t: number; x: number; y: number }[] = [];
  const leaves: Brushed[] = [];
  for (let i = 0; i < seconds * 30; i++) {
    for (const k of kept) Object.assign(k, { prevX: k.x, prevY: k.y }, step(k, i / 30));
    const s = signs.step(sim, (b) => leaves.push(b));
    if (s) heard.push({ ...s, t: i / 30 });
  }
  return { heard, leaves };
}

describe('signs of someone who cannot be seen', () => {
  const around = (sim: Sim, r: number, speed: number) => (k: Kept, t: number) => {
    const a = k.id + (t * speed) / r;
    return { x: sim.state.player.x + Math.cos(a) * r, y: sim.state.player.y + Math.sin(a) * r };
  };

  it('come within a few seconds, whatever they do, and only from those who are hidden', () => {
    for (const speed of [0, 2, 5]) {
      const sim = night();
      const k = spawnKept(sim, 'watcher', 0, 0);
      const out = listen(sim, [k], 30, around(sim, 6.5, speed));
      expect(sees(sim, k)).toBe(false);
      expect(out.heard[0]!.t, `at ${speed} m/s`).toBeLessThan(1);
      const gaps = out.heard.slice(1).map((h, i) => h.t - out.heard[i]!.t);
      expect(Math.max(...gaps), `at ${speed} m/s`).toBeLessThan(9);
      expect(Math.min(...gaps), `at ${speed} m/s`).toBeGreaterThan(speed ? 2 : 5);
      if (!speed) expect(new Set(out.heard.map((h) => h.sound))).toEqual(new Set(['murmur']));
      else expect(out.heard.map((h) => h.sound)).not.toContain('murmur');
      expect(listen(sim, [k], 20, around(sim, 3, speed)).heard, `in the light at ${speed} m/s`).toEqual([]);
    }
  });

  it('are not for those who mean no harm, unless they become who they were', () => {
    for (const mode of ['bars', 'comes', 'sits', 'goes', 'guard'] as const) {
      const sim = night();
      const k = Object.assign(spawnKept(sim, 'watcher', 0, 0), { mode });
      const { heard, leaves } = listen(sim, [k], 15, around(sim, 6.5, 2));
      expect(sees(sim, k)).toBe(false);
      expect(heard.length > 0, mode).toBe(mode === 'guard');
      if (mode !== 'guard') expect(leaves, mode).toEqual([]);
    }
  });

  it('are the sound of leaves where there are any, and the plant moves', () => {
    const sim = night();
    const p = sim.state.player;
    const fern = sim.area.nodes.find((n) => n.kind === 'fern' && Math.hypot(n.x - p.x, n.y - p.y) > 5)!;
    Object.assign(p, { x: fern.x + 6, y: fern.y });
    const k = spawnKept(sim, 'watcher', fern.x, fern.y - 3);
    for (const n of sim.area.nodes) if (n !== fern) sim.nodeChange('test', n.tile).back = 1e9;
    const { heard, leaves } = listen(sim, [k], 4, (_, t) => ({ x: fern.x + 0.2, y: fern.y - 3 + t * 1.5 }));
    expect(leaves).toEqual([{ tile: fern.tile, tree: false, dx: expect.closeTo(0, 5), dy: expect.closeTo(1, 5) }]);
    expect(heard.map((h) => h.sound)).toContain('tread');
    // Picked, it does not move.
    sim.nodeChange('test', fern.tile).back = 1e9;
    k.y = fern.y - 3;
    expect(listen(sim, [k], 4, (_, t) => ({ x: fern.x + 0.2, y: fern.y - 3 + t * 1.5 })).leaves).toEqual([]);
  });

  it('do not come from one that only passes behind a trunk', () => {
    const sim = night();
    sim.state.tick = 150 * 30;
    const p = sim.state.player;
    const pine = sim.area.nodes.find((n) => n.kind === 'pine' && n.x > 12 && n.y > 12)!;
    for (const n of sim.area.nodes) if (n !== pine) sim.nodeChange('test', n.tile).back = 1e9;
    Object.assign(p, { x: pine.x - 4, y: pine.y });
    const k = spawnKept(sim, 'watcher', pine.x + 4, pine.y);
    let hidden = 0;
    const walk = (_: Kept, t: number) => {
      if (!sees(sim, k)) hidden++;
      return { x: pine.x + 4, y: pine.y - 3 + t * 3 };
    };
    expect(listen(sim, [k], 2, walk).heard).toEqual([]);
    expect(hidden).toBeGreaterThan(1);
  });

  it('take turns in a group, so that everyone is heard and the screen does not fill up', () => {
    const sim = night();
    const kept = Array.from({ length: 7 }, () => spawnKept(sim, 'watcher', 0, 0));
    const seen = new Map<number, number>();
    const move = around(sim, 7, 2);
    const { heard } = listen(sim, kept, 20, (k, t) => {
      const at = move(k, t);
      return at;
    });
    for (const h of heard) {
      const k = kept.reduce((a, b) => (Math.hypot(...xy(move(b, h.t), h)) < Math.hypot(...xy(move(a, h.t), h)) ? b : a));
      seen.set(k.id, (seen.get(k.id) ?? 0) + 1);
    }
    expect(seen.size).toBe(7);
    heard.slice(1).forEach((h, i) => expect(h.t - heard[i]!.t).toBeGreaterThan(SIGN.apart - 0.05));
  });
  const xy = (a: { x: number; y: number }, b: { x: number; y: number }) => [a.x - b.x, a.y - b.y] as const;
});

describe('a figure that goes out of sight', () => {
  const FRAME = 1 / 60;
  const view = () => new KeptView('watcher', new MeshBasicMaterial());
  /** How much of it is drawn. */
  const there = (v: KeptView) => (v.drawn ? (v as unknown as { presence: number }).presence : 0);
  const play = (v: KeptView, seen: (t: number) => boolean, seconds: number) =>
    Array.from({ length: Math.round(seconds / FRAME) }, (_, i) => {
      v.show(seen(i * FRAME), FRAME, SIGHT.linger);
      return { t: i * FRAME, there: there(v), shown: v.shown };
    });

  it('stays for a moment, then fades without a jump, and is gone for good', () => {
    const v = view();
    const film = play(v, (t) => t < 0.5, 2);
    expect(film[0]!.there).toBe(1);
    const steps = film.slice(1).map((f, i) => Math.abs(f.there - film[i]!.there));
    expect(Math.max(...steps)).toBeLessThan(0.1);
    expect(film.find((f) => f.t > 0.5 + SIGHT.linger - 0.05)!.there).toBe(1);
    expect(film.find((f) => f.t > 0.5 + SIGHT.linger + SIGHT.fadeOut + 0.05)!.there).toBe(0);
    expect(v.drawn).toBe(false);
    // Back in sight, it is wanted at once, and still no jump.
    const back = play(v, () => true, 0.4);
    expect(back[0]!.shown).toBe(true);
    expect(back[0]!.there).toBeGreaterThan(0);
    expect(back[0]!.there).toBeLessThan(0.2);
    expect(back.find((f) => f.t > SIGHT.fadeIn + 0.02)!.there).toBe(1);
  });

  it('does not flicker while its view of the player comes and goes at the edge of a trunk', () => {
    const film = play(view(), (t) => Math.floor(t * 9) % 2 === 0, 3);
    expect(Math.min(...film.map((f) => f.there))).toBe(1);
  });

  it('is not there at all when it was never seen, but can loom up as a dark shape for a moment', () => {
    const v = view();
    expect(play(v, () => false, 1).every((f) => f.there === 0)).toBe(true);
    v.loom();
    const film = play(v, () => false, 1);
    const drawn = film.filter((f) => f.there > 0);
    expect(drawn.at(-1)!.t).toBeCloseTo(GLIMPSE.time, 1);
    expect(Math.max(...film.map((f) => f.there))).toBe(1);
    expect(film.some((f) => f.shown)).toBe(false);
    expect(film.at(-1)!.there).toBe(0);
  });
});

it.each(REGION_IDS)('gives away a Kept that walks unseen in every region of the island, by its leaves where there are any: %s', (region) => {
  const sim = newGame({ seed: 4, peaceful: true, area: 'island' });
  sim.state.tick = 360 * 30;
  const { area } = sim;
  const here = area.nodes.filter((n) => area.region[n.tile] === REGION_IDS.indexOf(region));
  // One of each kind that grows here. Bare branches and driftwood have nothing that could sway.
  const leafy = (Object.keys(BRUSHES) as NodeKind[]).flatMap((kind) => here.find((n) => n.kind === kind) ?? []);
  expect(leafy.length).toBeGreaterThan(1);
  const k = spawnKept(sim, 'watcher', 0, 0);
  for (const n of leafy) {
    Object.assign(sim.state.player, { x: n.x + 6, y: n.y });
    const { heard, leaves } = listen(sim, [k], 6, (_, t) => ({ x: n.x - 0.4, y: n.y - 3 + t }));
    expect(leaves.map((b) => b.tile), n.kind).toContain(n.tile);
    expect(heard.map((s) => s.sound), n.kind).toContain('brush');
  }
  // On bare ground its steps are heard, with a mark just the same.
  const bare = here.find((n) => !(n.kind in BRUSHES) && !here.some((o) => o.kind in BRUSHES && Math.abs(o.x - n.x) < 1.3 && Math.abs(o.y - n.y) < 4.3))!;
  Object.assign(sim.state.player, { x: bare.x + 6, y: bare.y });
  const { heard, leaves } = listen(sim, [k], 6, (_, t) => ({ x: bare.x, y: bare.y - 3 + t }));
  expect(leaves).toEqual([]);
  expect(heard.map((s) => s.sound)).toContain('tread');
});

describe('a Kept that is drawn as the game goes on', () => {
  const FRAME = 1 / 60;
  /** Draws it for so many seconds at the place that `at` gives, and tells how much of it is there. */
  function play(sim: Sim, k: Kept, seconds: number, at: (t: number) => { x: number; y: number }) {
    const v = new KeptView(k.type, new MeshBasicMaterial(), k.id);
    return Array.from({ length: Math.round(seconds / FRAME) }, (_, i) => {
      const { x, y } = at(i * FRAME);
      Object.assign(k, { x, y, prevX: x, prevY: y });
      v.sync(k, sim, sim.area, 1, FRAME);
      return { t: i * FRAME, shown: v.shown, drawn: v.drawn, there: v.drawn ? (v as unknown as { presence: number }).presence : 0 };
    });
  }
  const from = (film: ReturnType<typeof play>, t: number) => film.find((f) => f.t > t)!;

  it('is out of sight in the very frame in which it leaves the light, and gone when it has faded', () => {
    const sim = night();
    const { x, y } = sim.state.player;
    const film = play(sim, spawnKept(sim, 'watcher', x, y), 1.5, (t) => ({ x: x + (t < 0.5 ? 3 : 5), y }));
    expect(from(film, 0.4)).toMatchObject({ shown: true, there: 1 });
    expect(from(film, 0.5).shown).toBe(false);
    expect(film.filter((f) => f.t > 0.5 + SIGHT.fadeOut + FRAME).some((f) => f.drawn)).toBe(false);
  });

  it('stays when a trunk covers it for a moment, and goes when it stays behind it', () => {
    const sim = night();
    sim.state.tick = 150 * 30;
    const pine = sim.area.nodes.find((n) => n.kind === 'pine' && n.x > 12 && n.y > 12)!;
    for (const n of sim.area.nodes) if (n !== pine) sim.nodeChange('test', n.tile).back = 1e9;
    Object.assign(sim.state.player, { x: pine.x - 2, y: pine.y });
    const k = spawnKept(sim, 'watcher', pine.x + 4, pine.y);
    const [clear, behind] = [{ x: pine.x + 4, y: pine.y + 3 }, { x: pine.x + 4, y: pine.y }];
    expect([clear, behind].map((at) => sees(sim, at))).toEqual([true, false]);
    // In and out of sight, as it is on the way through a wood.
    const passing = play(sim, k, 2, (t) => (t % 0.4 < SIGHT.linger - 0.1 ? clear : behind));
    expect(passing.every((f) => f.shown && f.there === 1)).toBe(true);
    const film = play(sim, k, 2, (t) => (t < 0.5 ? clear : behind));
    expect(from(film, 0.5 + SIGHT.linger - 0.05).shown).toBe(true);
    expect(from(film, 0.5 + SIGHT.linger + 0.05).shown).toBe(false);
    expect(film.filter((f) => f.t > 0.5 + SIGHT.linger + SIGHT.fadeOut + 0.05).some((f) => f.drawn)).toBe(false);
  });
});

describe('leaves that somebody goes through', () => {
  /** How far a plant leans to the side that it was pushed to, frame by frame. */
  function lean(kind: 'pine' | 'fern', beats?: number) {
    const sim = night();
    const n = sim.area.nodes.find((o) => o.kind === kind)!;
    const props = new PropsView(new MeshBasicMaterial());
    props.refill(sim, sim.area, n.x, n.y, 12);
    const how = SWAY[kind === 'pine' ? 'tree' : 'plant'];
    props.brush(n.tile, 1, 0, { ...how, beats: beats ?? how.beats });
    const film: number[] = [];
    for (let i = 0; i < 90; i++) {
      props.animate(1 / 60, () => {});
      const m = (props as unknown as { byTile: Map<number, { m: Float32Array }> }).byTile.get(n.tile)!.m;
      film.push(m[4]! / Math.hypot(m[4]!, m[5]!, m[6]!));
    }
    return film;
  }
  const turns = (film: number[]) => film.slice(1).filter((v, i) => v * film[i]! < 0).length;

  it('swing to and fro and come to rest, a tree less than a fern', () => {
    const [fern, pine] = [lean('fern'), lean('pine')];
    for (const film of [fern, pine]) {
      expect(turns(film)).toBeGreaterThanOrEqual(4);
      expect(film.at(-1)).toBeCloseTo(0, 6);
    }
    expect(Math.max(...fern)).toBeGreaterThan(0.15);
    expect(Math.max(...pine)).toBeGreaterThan(0.03);
    expect(Math.max(...pine)).toBeLessThan(Math.max(...fern) / 2);
  });

  it('bend only once for those who asked for less motion', () => {
    const film = lean('fern', 0.5);
    expect(turns(film)).toBe(0);
    expect(Math.max(...film)).toBeGreaterThan(0.1);
    expect(film.at(-1)).toBeCloseTo(0, 6);
  });
});
