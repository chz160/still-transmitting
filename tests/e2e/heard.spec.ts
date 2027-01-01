import { expect as strict, test, type Page } from '@playwright/test';
import { DUCK, ECHO, FEET_UNDER, GROUND_STEPS, QUIET, VOICES, type Bed } from '../../src/data/sounds.ts';
import { HEARING } from '../../src/data/cues.ts';
import { TIME } from '../../src/data/light.ts';
import { MOODS, RADIO, type Mood } from '../../src/data/music.ts';
import { PLAYER, TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { dayTime } from '../../src/sim/systems/time.ts';
import type { GameState } from '../../src/sim/types.ts';
import { G } from '../../src/sim/world/area.ts';
import { heard, openAndListen, playOn, type Heard, type HeardWindow } from '../helpers/heard.ts';
import { bare, standAt, tryRaise } from '../helpers/build.ts';
import { evening, untilThen } from '../helpers/night.ts';
import { beside } from '../helpers/place.ts';

/**
 * That the game joins the parts of its sound: what happens in it reaches the browser with the right clip, as loud as its distance says, and the hour, the place and the stage
 * reach the music. The parts by themselves are in listen.spec.ts, sound.spec.ts and the unit tests.
 */

declare const window: HeardWindow;
const expect = strict.configure({ timeout: 30_000 });
test.describe.configure({ timeout: 240_000 });

/** On Easy, where everything that is heard is seen and nothing is duller from behind. `difficulty.spec.ts` and `listen.spec.ts` are about the other two. */
const plain = (sim: Sim) => ({ ...JSON.parse(JSON.stringify(sim.state)), difficulty: 'easy' }) as GameState;
const names = (all: readonly Heard[], prefix = '') => [...new Set(all.map((h) => h.name))].filter((n) => n.startsWith(prefix)).sort();
const told = (page: Page) => page.evaluate(() => window.__told);
const bed = (page: Page, name: Bed) => page.evaluate((name) => window.__bed(name).gain, name);

test('what happens farther away reaches the speaker quieter, and nothing from out of earshot', async ({ page }) => {
  await openAndListen(page);
  // From far to near, or a loud one would not give up its voice to a quiet one.
  const away = [23.9, 18, 12, 6, 2];
  const got = await page.evaluate((away) => {
    const g = window.__game;
    const { x, y } = g.sim.state.player;
    return ([(d: number) => g.playAt('knock', x + d, y), (d: number) => g.react([{ type: 'keptHear', id: 1, x: x + d, y }])] as const).map((make) => away.map((d) => {
      window.__seen = window.__begun.length;
      make(d);
      return window.__heard();
    }));
  }, away);
  for (const [i, name] of ['knock', 'prick'].entries()) {
    const [none, ...rest] = got[i]!;
    expect(none, name).toEqual([]);
    expect(rest.map((h) => h.map((o) => o.name)), name).toEqual(rest.map(() => [name]));
    for (const [k, [h]] of rest.entries()) expect(h!.gain, `${name} at ${away[k + 1]} m`).toBeCloseTo((1 - away[k + 1]! / HEARING.earshot) ** 1.5, 2);
  }
  await heard(page);
  await page.evaluate(() => window.__game.playAt('knock', window.__game.sim.state.player.x + 2, window.__game.sim.state.player.y, 1, 0.5));
  expect(Math.abs((await heard(page))[0]!.rate / 0.5 - 1)).toBeLessThanOrEqual(VOICES.vary);
});

test('the sea, a fire, the beacon and a raid that comes are heard on the side where they are, and go over to the other when the camera turns', async ({ page }) => {
  // By the water, with a fire a few steps away.
  const sim = bare(newGame({ seed: 3, area: 'island', peaceful: true }));
  const { x, y } = sim.area.spawn;
  standAt(sim, x, y);
  const around = Array.from({ length: 121 }, (_, i) => ({ x: Math.floor(x) + (i % 11) - 5, y: Math.floor(y) + Math.floor(i / 11) - 5 })).filter((t) => Math.hypot(t.x + 0.5 - x, t.y + 0.5 - y) > 2.5);
  let fire: ReturnType<typeof tryRaise> = null;
  for (const t of around) fire ??= tryRaise(sim, 'campfire', t.x, t.y);
  if (!fire) throw new Error('no room for a fire');
  fire.burns = 1e9;
  await openAndListen(page, plain(sim));
  const froms = await page.evaluate((fire) => {
    const { area, state: { player: p } } = window.__game.sim;
    // The real one stands on the summit, far from any water.
    const mast = area.places.find((o) => o.id === 'mast')!;
    Object.assign(mast, { x: p.x + 6, y: p.y + 4 });
    let [sx, sy, n] = [0, 0, 0];
    for (let ty = 0; ty < area.h; ty++) {
      for (let tx = 0; tx < area.w; tx++) {
        const i = ty * area.w + tx;
        if (area.ground[i]! > 1 || area.fresh[i] || Math.hypot(tx + 0.5 - p.x, ty + 0.5 - p.y) > 12) continue;
        sx += tx + 0.5;
        sy += ty + 0.5;
        n++;
      }
    }
    return { sea: { x: sx / n, y: sy / n }, fire, mast: { x: mast.x, y: mast.y }, raid: { x: p.x - 60, y: p.y + 30 } };
  }, { x: fire.x + 0.5, y: fire.y + 0.5 });

  /** How far to the right of the player each place is in the picture, by the camera's own matrices. */
  const inPicture = () => page.evaluate((froms) => {
    const { engine, sim: { state: { player: p } } } = window.__game;
    const { camera } = engine;
    camera.updateMatrixWorld();
    const at = (o: { x: number; y: number }) => camera.position.clone().set(o.x, 0, o.y).project(camera).x;
    return Object.fromEntries(Object.entries(froms).map(([k, o]) => [k, at(o) - at(p)])) as Record<keyof typeof froms, number>;
  }, froms);
  // Twice halfway round, so each side is heard after the other one, and nothing passes that has stayed where it was.
  const seen: Awaited<ReturnType<typeof inPicture>>[] = [];
  const sides: Record<string, number>[] = [];
  for (const by of [0, 2, 1, 2]) {
    await page.evaluate((by) => {
      for (let i = 0; i < by; i++) window.__game.controls.onRotate(1);
    }, by);
    await playOn(page, 30);
    // Until nothing moves any longer.
    let was = '';
    let now: { gain: number; pan: number }[] = [];
    await expect.poll(async () => {
      const last = was;
      await page.waitForTimeout(300);
      await playOn(page, 5);
      now = await page.evaluate(() => (['sea', 'fire', 'mast'] as const).map((b) => window.__bed(b)));
      was = now.map((b) => b.pan.toFixed(2)).join();
      return was === last && now.every((b) => b.gain > 0.05);
    }).toBe(true);
    await heard(page);
    await playOn(page, 100);
    await page.evaluate((e) => window.__game.react([{ type: 'raid', ...e }]), froms.raid);
    const got = await heard(page);
    const of = (name: string) => got.find((h) => h.name === name)?.pan ?? NaN;
    seen.push(await inPicture());
    sides.push({ sea: now[0]!.pan, fire: now[1]!.pan, mast: now[2]!.pan, raid: of('surge'), ping: of('ping') });
  }
  for (const [name, from] of [['sea', 'sea'], ['fire', 'fire'], ['mast', 'mast'], ['ping', 'mast'], ['raid', 'raid']] as const) {
    const most = Math.max(...seen.map((s) => Math.abs(s[from])));
    // What is straight ahead or behind is on neither side.
    const clear = seen.flatMap((s, i) => (Math.abs(s[from]) > most / 2 ? [i] : []));
    expect(clear.length, name).toBeGreaterThanOrEqual(2);
    for (const i of clear) expect(sides[i]![name]! * Math.sign(seen[i]![from]), `${name}, camera position ${i + 1}: ${JSON.stringify([seen[i], sides[i]])}`).toBeGreaterThan(0.25);
  }
});

test('music and surroundings are quieter in the bag and silent on the pause page, the phone then rests, and the page with the volumes is heard', async ({ page }) => {
  await openAndListen(page, plain(newGame({ seed: 1, peaceful: true })));
  await page.evaluate(() => void (window.__game.scape.pretend.stage = 'raid'));
  const level = async () => (await told(page)).slice(-2);
  const audio = () => page.evaluate(() => window.__game.sound.ctx!.state);
  const traces = page.locator('.wire .trace');
  await playOn(page, 150);
  expect(names(await heard(page), 'figure')).toEqual(['figure/crowd']);
  await expect(traces).toHaveCount(1);

  await page.evaluate(() => window.__game.openBag());
  await playOn(page, 5);
  expect(await level()).toEqual([QUIET.bag, QUIET.bag]);
  await heard(page);
  // Longer than until the next figure, which waits while the bag is open.
  await playOn(page, (RADIO.soon + 5) * 30);
  const inBag = await heard(page);
  expect(names(inBag, 'play').length).toBeGreaterThan(0);
  expect(names(inBag, 'figure')).toEqual([]);

  await page.evaluate(() => window.__game.resume());
  await playOn(page, 100);
  expect(await level()).toEqual([1, 1]);
  // It goes on where it was, and does not begin anew because of a look into the bag.
  expect(names(await heard(page), 'figure')).toEqual([]);
  await playOn(page, (RADIO.soon - 5) * 30);
  expect((await heard(page)).filter((h) => h.name.startsWith('figure')).map((h) => h.name)).toEqual(['figure/crowd']);

  await page.evaluate(() => window.__game.pause());
  await playOn(page, 5);
  expect(await level()).toEqual([0, 0]);
  // What is drawn is what sounds.
  await expect(traces).toHaveCount(0);
  await heard(page);
  await playOn(page, 30 * 10);
  expect(names(await heard(page)).filter((n) => /^(play|figure)/.test(n))).toEqual([]);
  expect(await audio()).toBe('running');
  await playOn(page, QUIET.rest * 10, 100);
  await expect.poll(audio).toBe('suspended');

  await page.getByRole('button', { name: 'Settings', exact: true }).tap();
  await page.getByRole('button', { name: 'Sound', exact: true }).tap();
  await expect.poll(audio).toBe('running');
  await heard(page);
  await playOn(page, 30 * 10);
  expect(await level()).toEqual([1, 1]);
  const set = await heard(page);
  expect(names(set, 'play').length).toBeGreaterThan(0);
  expect(names(set, 'figure')).toEqual([]);
});

test('feet sound of the ground that they are on', async ({ page }) => {
  // Nobody whose signs everything steps back for.
  await openAndListen(page, plain(newGame({ seed: 1, peaceful: true })));
  const on: Record<string, string[]> = {};
  for (const ground of ['sand', 'rock', 'plank', 'grass'] as const) {
    await page.evaluate((ground) => {
      const { sim } = window.__game;
      sim.area.ground.fill(ground);
      for (const n of sim.area.nodes) sim.nodeChange('test', n.tile).back = 1e9;
      window.__input = { move: { x: Math.SQRT1_2, y: Math.SQRT1_2 } };
    }, G[ground]);
    await heard(page);
    await playOn(page, 24);
    on[ground] = names(await heard(page), 'step');
    // And back, so that no edge of the map stops the player.
    await page.evaluate(() => (window.__input = { move: { x: -Math.SQRT1_2, y: -Math.SQRT1_2 } }));
    await playOn(page, 24);
  }
  // Music and surroundings do not step back for them.
  expect(await told(page)).toEqual([]);
  expect(on).toEqual(Object.fromEntries(Object.keys(on).map((g) => [g, [GROUND_STEPS[g as keyof typeof G]]])));
});

test('a run, a walk and soft steps differ as much in a cave as outside, and each is quieter there by what its ground is given', async ({ page }) => {
  const sim = newGame({ seed: 1, peaceful: true });
  await openAndListen(page, plain(sim));
  const { quiet, walk, run } = PLAYER.noise;
  const steps = async (ground: number) => {
    // Only three of the same are played at once.
    await expect.poll(() => page.evaluate(() => window.__game.sound.mixer!.counts.effects)).toBe(0);
    await heard(page);
    await page.evaluate(([ground, loud]) => {
      const { x, y } = window.__game.sim.state.player;
      for (const l of loud) window.__game.react([{ type: 'step', x, y, ground, loud: l }]);
    }, [ground, [run, walk, quiet]] as const);
    return (await heard(page)).filter((h) => h.name.startsWith('step/'));
  };
  for (const ground of ['cave', 'roots', 'chill', 'plank', 'pores'] as const) {
    await page.evaluate(() => void (window.__game.scape.pretend.under = null));
    await playOn(page, 30);
    const outside = await steps(G[ground]);
    await page.evaluate(() => void (window.__game.scape.pretend.under = true));
    await playOn(page, 30);
    const under = await steps(G[ground]);
    const part = GROUND_STEPS[ground];
    expect([...outside, ...under].map((h) => h.name), ground).toEqual(Array(6).fill(part));
    for (const [h, gait] of outside.map((h, i) => [h, [1, 0.65, 0.25][i]!] as const)) expect(h.gain / outside[0]!.gain, ground).toBeCloseTo(gait, 2);
    under.forEach((h, i) => expect(h.gain / outside[i]!.gain, ground).toBeCloseTo(FEET_UNDER[part]!, 2));
  }
});

test('a stroke sounds of the tool and of what it meets', async ({ page }) => {
  const at = (kind: 'pine' | 'boulder') => {
    const sim = newGame({ seed: 1, peaceful: true });
    beside(sim, kind);
    return plain(sim);
  };
  await openAndListen(page);
  const strokes: Record<string, string[]> = {};
  for (const [kind, item] of [['pine', null], ['pine', 'stoneAxe'], ['boulder', 'stonePick'], ['boulder', 'steelPick']] as const) {
    const state = at(kind);
    state.player.pack = item ? [{ item, n: 1 }] as typeof state.player.pack : [];
    await page.evaluate((state) => {
      const g = window.__game;
      g.pause();
      g.show(new (g.sim.constructor as new (s: object) => Sim)(state));
      g.play();
      window.__input = { action: true };
    }, state);
    await heard(page);
    await playOn(page, 60);
    strokes[`${kind} with ${item ?? 'hands'}`] = names(await heard(page)).filter((n) => /^(with|on|chop|mine)/.test(n));
    await page.evaluate(() => (window.__input = {}));
    await playOn(page, 2);
  }
  expect(strokes).toEqual({
    'pine with hands': ['on/wood', 'with/hands'],
    'pine with stoneAxe': ['on/wood', 'with/stone'],
    'boulder with stonePick': ['on/rock', 'with/stone'],
    'boulder with steelPick': ['on/rock', 'with/steel'],
  });
  // The player's own work is no reason to step back.
  expect(await told(page)).toEqual([]);
});

test('music and surroundings stay as they are while the player makes something, moves things to a box and back, and compares the volumes', async ({ page }) => {
  const sim = bare(newGame({ seed: 1, peaceful: true }));
  const { x, y } = sim.state.player;
  let box: ReturnType<typeof tryRaise> = null;
  // In reach of the hand.
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) box ??= tryRaise(sim, 'storage', Math.floor(x) + dx, Math.floor(y) + dy);
  if (!box) throw new Error('no room for a box');
  sim.state.player.pack = [{ item: 'wood', n: 12 }, { item: 'fibre', n: 4 }] as typeof sim.state.player.pack;
  await openAndListen(page, plain(sim));
  /** What is heard, and where music and surroundings were told to go meanwhile. */
  const during = async (act: () => Promise<void>) => {
    await playOn(page, 5);
    await heard(page);
    const from = (await told(page)).length;
    await act();
    await playOn(page, 5);
    return { heard: names(await heard(page)).filter((n) => !/^(play|bed|figure|ui)/.test(n)), told: (await told(page)).slice(from) };
  };
  const button = (name: string) => page.getByRole('button', { name, exact: true });

  await page.evaluate(() => window.__game.openBag());
  await page.locator('[data-tab=craft]').tap();
  await page.locator('[data-recipe=rope]').tap();
  const made = await during(() => page.locator('.menu [data-do=make]').tap());
  expect(made.told).toEqual([]);
  expect(made.heard.length).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.__game.sim.state.player.pack.some((s) => s.item === 'rope'))).toBe(true);

  await page.evaluate((id) => {
    window.__game.resume();
    window.__game.react([{ type: 'openBox', id }]);
  }, box.id);
  const wood = () => page.locator('.tile[data-item=wood]').first();
  for (const way of ['into the box', 'out of it']) {
    const moved = await during(() => wood().tap());
    expect(moved.told, way).toEqual([]);
    expect(moved.heard.length, way).toBeGreaterThan(0);
  }

  await page.evaluate(() => (window.__game.resume(), window.__game.pause()));
  await button('Settings').tap();
  await button('Sound').tap();
  for (const name of ['Effects louder', 'Effects quieter']) {
    const set = await during(() => button(name).tap());
    expect(set, name).toEqual({ heard: ['pickup'], told: [] });
  }
});

for (const hz of [60, 90, 120, 144]) {
  test(`with the cap of 60 pictures and without, every sound comes once and at the same time on a screen of ${hz} Hz`, async ({ page }) => {
    // An evening whose hum goes over into a raid, with a player who runs about and jumps aside, and a Breaker at the wall.
    const state = evening('raid', { value: 92, fires: 2 });
    const come = untilThen(evening('raid', { value: 92, fires: 2 }), (s) => s.events.some((e) => e.type === 'raid')).state.tick;
    untilThen(state, (s) => s.state.tick >= come - 8 * TICK_RATE);
    // Both stop the game when the button meets them.
    state.state.structures = state.state.structures.filter((s) => s.kind !== 'storage' && s.kind !== 'shelter');
    await openAndListen(page, plain(state));
    const play = (capped: boolean) => page.evaluate(async ([capped, hz, state, ticks]) => {
      type New<T> = new (...a: unknown[]) => T;
      const g = window.__game as unknown as Record<string, { constructor: New<object> }> & { show(sim: object): void; pause(): void; play(): void; pace: { capped: boolean } };
      const { sound, wire } = g as unknown as Record<'sound' | 'wire', Record<string, (...a: unknown[]) => unknown>>;
      const ms = 1000 / hz;
      g.pause();
      g.show(new (g.sim!.constructor as New<Sim>)(structuredClone(state)));
      g.pace.capped = capped;
      // Both rounds begin with the same, and chance has no part in it.
      for (const part of ['scape', 'signs', 'omens', 'animalSigns'] as const) (g as Record<string, object>)[part] = new g[part]!.constructor();
      (g as Record<string, object>).score = new g.score!.constructor(() => 0.4);
      const omens = g.omens as unknown as { step(sim: Sim, random?: () => number): unknown };
      const birds = omens.step.bind(omens);
      omens.step = (sim) => birds(sim, () => 0.4);
      // The rate of the screen is known before it begins.
      window.__frames(48, ms);

      const out = { sounds: [] as { name: string; t: number; gain: number }[], music: [] as { name: string; t: number }[], traces: [] as { name: string; t: number }[], given: 0, steps: 0 };
      let t = 0;
      const { play, note, figure, step } = sound;
      const { show } = wire;
      sound.play = (name, o) => (out.sounds.push({ name: `${name as string} ${((o as { as?: string[] } | undefined)?.as ?? []).join()}`, t, gain: (o as { gain?: number } | undefined)?.gain ?? 1 }), play!.call(sound, name, o));
      sound.note = (...a) => (out.music.push({ name: `${a[0] as string} ${a[1] as number}`, t }), note!.apply(sound, a));
      sound.figure = (...a) => (out.music.push({ name: a[0] as string, t }), figure!.apply(sound, a));
      sound.step = (...a) => (out.steps++, (out.given += a[2] as number), step!.apply(sound, a));
      wire.show = (...a) => (out.traces.push({ name: a[0] as string, t }), show!.apply(wire, a));
      g.play();
      const { sim } = window.__game;
      const from = sim.state.tick;
      while (sim.state.tick - from < ticks) {
        const n = sim.state.tick - from;
        const way = (Math.floor(n / 25) * Math.PI) / 2;
        window.__input = { move: { x: Math.cos(way), y: Math.sin(way) }, action: n % 40 < 20, dodge: n % 110 === 60 };
        sim.state.player.hp = 100;
        if (window.__game.mode !== 'playing') throw new Error(`the game stopped after ${n} ticks`);
        t += ms / 1000;
        window.__frames(1, ms);
      }
      Object.assign(sound, { play, note, figure, step });
      wire.show = show!;
      return { ...out, seconds: t, state: JSON.stringify(sim.state) };
    }, [capped, hz, plain(state), 20 * TICK_RATE] as const);
    const [on, off] = [await play(true), await play(false)];
    expect(on.steps / on.seconds).toBeLessThan(61);
    expect(off.steps / off.seconds).toBeGreaterThan(hz - 1);
    expect(on.state).toBe(off.state);

    const picture = Math.max(1 / hz, on.seconds / on.steps) + 0.001;
    // The figure waits for the end of the hum, and is then counted from the picture that saw it. More than that never comes together.
    const twice = 2 * picture;
    for (const round of [on, off]) expect(Math.abs(round.given - 20)).toBeLessThan(2 * picture);
    // The last notes may be due just after the last picture of one of them.
    const early = (all: typeof on.music) => all.filter((o) => o.t < 19.9);
    for (const [what, a, b, most] of [['sounds', on.sounds, off.sounds, picture], ['music', early(on.music), early(off.music), twice], ['traces', early(on.traces), early(off.traces), twice]] as const) {
      expect(a.map((o) => o.name), what).toEqual(b.map((o) => o.name));
      a.forEach((o, i) => expect(Math.abs(o.t - b[i]!.t), `${what}: ${o.name}`).toBeLessThan(most));
    }
    on.sounds.forEach((o, i) => expect(o.gain, o.name).toBeCloseTo(off.sounds[i]!.gain, 1));
    // What is drawn is what is played, and there was something of everything.
    const figures = on.music.filter((o) => o.name === 'crowd');
    expect(on.traces).toEqual(figures);
    // The second one comes later than this goes on.
    expect(figures.length).toBe(1);
    expect(on.sounds.length).toBeGreaterThan(40);
    for (const name of ['hum', 'surge', 'step', 'dodge', 'tread', 'slam']) expect(on.sounds.some((o) => o.name.startsWith(name)), name).toBe(true);
  });
}

test('sea, wind and music play by the hour, and in a cave there are drops, an echo and nothing of the rest', async ({ page }) => {
  const sim = newGame({ seed: 3, area: 'island', peaceful: true });
  await openAndListen(page, plain(sim));
  const plays = (mood: Mood) => [...new Set(MOODS[mood].map((p) => `play/${p.plays}`))].sort();
  /** Lets the notes from before go by, and then plays long enough for every voice to have had its turn. */
  const music = async () => {
    await playOn(page, 5);
    await heard(page);
    await playOn(page, 30 * 15);
    return names(await heard(page), 'play');
  };
  const to = (seconds: number) => page.evaluate((tick) => void (window.__game.sim.state.tick = tick), Math.round((TIME.day + seconds - TIME.start) * TICK_RATE));
  const echo = () => page.evaluate(() => window.__game.sound.mixer!.echo.gain.value);

  await to(150);
  expect(await music()).toEqual(plays('day'));
  // Beds are made when they are first wanted.
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'sea'))).toBeGreaterThan(0.2);
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'breeze'))).toBeGreaterThan(0.1);
  expect(await bed(page, 'dark')).toBe(0);
  expect(await echo()).toBe(0);
  expect(await page.evaluate(() => window.__game.sound.mixer!.counts.beds)).toBeGreaterThanOrEqual(2);

  await to(TIME.duskStarts + 100);
  expect(await music()).toEqual(plays('night'));
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'dark'))).toBeGreaterThan(0.1);
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'breeze'))).toBeLessThan(0.05);

  await page.evaluate(() => void (window.__game.scape.pretend.under = true));
  expect(await music()).toEqual(plays('cave'));
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'cave'))).toBeGreaterThan(0.5);
  await expect.poll(async () => (await playOn(page, 5), bed(page, 'sea'))).toBeLessThan(0.05);
  await expect.poll(echo).toBeGreaterThan(ECHO.send * 0.9);
  await page.evaluate(() => void (window.__game.scape.pretend.under = null));
  await playOn(page, 5);
  await expect.poll(echo).toBeLessThan(0.05);
});

test('with the effects turned off there is no hum, so the radio does not wait for it to be over', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('still-transmitting/volumes', '{"effects":0,"music":7,"ambience":7}'));
  await openAndListen(page, plain(evening('raid', { value: 92, fires: 2 })));
  await playOn(page, 200);
  const all = await heard(page);
  expect(names(all, 'figure')).toEqual(['figure/crowd']);
  expect(names(all)).not.toContain('hum');
  await expect(page.locator('.wire .trace')).toHaveCount(1);
  expect(await told(page)).toEqual([]);
});

test('while a raid is on its way the hum is alone: music and surroundings step back, and the radio waits until they are there', async ({ page }) => {
  const sim = untilThen(evening('raid', { value: 92, fires: 2 }), (s) => dayTime(s) > 325);
  await openAndListen(page, plain(sim));
  const left = () => page.evaluate(() => (['music', 'ambience'] as const).map((b) => window.__game.sound.mixer!.stepped[b].gain.value));
  await heard(page);
  await playOn(page, 180);
  const before = await heard(page);
  const hums = before.filter((h) => h.name === 'hum');
  expect(hums.length).toBeGreaterThanOrEqual(1);
  // Loud enough by what listen.spec.ts says, at the least that it ever is.
  for (const h of hums) expect(h.gain).toBeGreaterThan(0.3);
  expect(names(before, 'figure')).toEqual([]);
  await page.evaluate(() => window.__game.sound.play('hum'));
  await expect.poll(async () => Math.max(...(await left()))).toBeLessThan(Math.max(DUCK.music, DUCK.ambience) * 1.2);

  let after: Heard[] = [];
  for (let i = 0; i < 60 && !names(after).includes('surge'); i++) {
    await playOn(page, 30);
    after = after.concat(await heard(page));
    if (!names(after).includes('surge')) expect(names(after, 'figure')).toEqual([]);
  }
  expect(names(after)).toContain('surge');
  await playOn(page, 150);
  expect(names(await heard(page), 'figure')).toEqual(['figure/crowd']);
});
