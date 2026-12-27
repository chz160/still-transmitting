import { MeshBasicMaterial } from 'three';
import { describe, expect, it } from 'vitest';
import { KeptView, PlayerView, type ActorView } from '../../src/render/actors.ts';
import { newGame } from '../../src/sim/newGame.ts';
import { add } from '../../src/sim/pack.ts';
import type { Sim } from '../../src/sim/sim.ts';
import { spawnKept } from '../../src/sim/systems/kept.ts';
import { idleInput, type Input } from '../../src/sim/types.ts';

/** How one person stood in one frame, read from the bones, because those are what is drawn. */
interface Look {
  root: number;
  body: number;
  /** Turns of the body and head from side to side. */
  twist: number;
  head: number;
  /** How far the head tips to one side. */
  tip: number;
  armL: number;
  armR: number;
  /** How far the right arm swings across the body. */
  across: number;
  legL: number;
  legR: number;
  yaw: number;
  tool: boolean;
}

function look(v: ActorView): Look {
  const [root, body, head, armL, armR, legL, legR] = v.figure.bones.map((b) => b.rotation) as { x: number; y: number; z: number }[];
  return {
    root: root!.x, body: body!.x, twist: body!.y, head: head!.y, tip: head!.z, armL: armL!.x, armR: armR!.x, across: armR!.z, legL: legL!.x, legR: legR!.x,
    yaw: v.group.rotation.y, tool: v.figure.bones[4]!.children.length > 0,
  };
}

/** Plays the real game and draws it without a screen, two frames to a tick, as the engine does. */
function film(sim: Sim, seconds: number, input: Partial<Input> | (() => Partial<Input>) = {}) {
  const player = new PlayerView(new MeshBasicMaterial());
  const k = sim.state.kept[0];
  const kept = k ? new KeptView(k.type, new MeshBasicMaterial()) : null;
  const shots: { t: number; mode: string; open: number; player: Look; kept: Look | null }[] = [];
  for (let i = 0; i < Math.round(seconds * 30); i++) {
    sim.step({ ...idleInput(), ...(typeof input === 'function' ? input() : input) });
    for (const e of sim.events) {
      if (e.type === 'playerHurt') player.pose.hurt = 0;
      if (e.type === 'keptHit') kept!.pose.hurt = 0;
    }
    for (const alpha of [0.5, 1]) {
      player.sync(sim.state.player, sim.area, alpha, 1 / 60);
      if (k) kept!.sync(k, sim, sim.area, alpha, 1 / 60);
      shots.push({ t: (i + alpha) / 30, mode: k?.mode ?? '', open: kept?.open ?? 0, player: look(player), kept: kept && look(kept) });
    }
  }
  return shots;
}

const peaceful = () => newGame({ seed: 1, peaceful: true });
const spread = (n: number[]) => Math.max(...n) - Math.min(...n);

/** A Watcher running at a player who stands still. */
function duel(): Sim {
  const sim = peaceful();
  const p = sim.state.player;
  const k = spawnKept(sim, 'watcher', p.x + 1.2, p.y);
  k.mode = 'charge';
  k.until = 5;
  return sim;
}

/** Both legs swing, against each other, more than once. */
function strides(legs: Look[], least: number): void {
  expect(spread(legs.map((s) => s.legL))).toBeGreaterThan(least);
  expect(spread(legs.map((s) => s.legR))).toBeGreaterThan(least);
  const apart = legs.map((s) => s.legL - s.legR);
  expect(Math.max(...apart)).toBeGreaterThan(least * 0.8);
  expect(Math.min(...apart)).toBeLessThan(-least * 0.8);
}

describe('what the game does reaches the figures', () => {
  it('walking and running move the legs, and standing still stops them', () => {
    const walk = film(peaceful(), 1.2, { move: { x: 0, y: 0.8 } }).slice(20).map((s) => s.player);
    const sim = peaceful();
    const run = film(sim, 1.2, { move: { x: 0, y: 1 } }).slice(20).map((s) => s.player);
    strides(walk, 0.8);
    strides(run, 1.2);
    expect(Math.max(...run.map((s) => s.body))).toBeGreaterThan(Math.max(...walk.map((s) => s.body)) + 0.1);
    const rest = film(sim, 1).slice(-20).map((s) => s.player);
    expect(spread(rest.map((s) => s.legL))).toBeLessThan(0.02);
    // Breathing: still, but not a statue.
    expect(spread(rest.map((s) => s.body))).toBeGreaterThan(0.001);
  });

  it('an attack swings the held weapon across the body', () => {
    const sim = duel();
    Object.assign(sim.state.kept[0]!, { mode: 'recover', until: 9 });
    add(sim.state.player.pack, 14, 'club', 1);
    sim.state.player.weapon = 'club';
    let first = true;
    const shots = film(sim, 0.8, () => ({ action: first, ...((first = false), {}) }));
    expect(shots.every((s) => s.player.tool)).toBe(true);
    expect(spread(shots.map((s) => s.player.twist))).toBeGreaterThan(1);
    expect(Math.min(...shots.map((s) => s.player.armR))).toBeLessThan(-1.2);
    // The one that was hit rocks back.
    expect(Math.min(...shots.map((s) => s.kept!.body))).toBeLessThan(-0.05);
  });

  it('a spear is thrust forward, and a club is swung sideways', () => {
    const blow = (weapon: 'spear' | 'club') => {
      const sim = duel();
      Object.assign(sim.state.kept[0]!, { mode: 'recover', until: 9 });
      add(sim.state.player.pack, 14, weapon, 1);
      sim.state.player.weapon = weapon;
      return film(sim, 0.8, { action: true }).map((s) => s.player);
    };
    const thrust = blow('spear');
    expect(spread(thrust.map((s) => s.across))).toBeLessThan(0.1);
    expect(Math.min(...thrust.map((s) => s.armR))).toBeLessThan(-1.4);
    expect(spread(blow('club').map((s) => s.across))).toBeGreaterThan(1);
  });

  it('a Kept that stands still tips its head slowly and snaps it back', () => {
    const sim = duel();
    Object.assign(sim.state.kept[0]!, { mode: 'recover', until: 99 });
    const shots = film(sim, 8.5).slice(30).map((s) => s.kept!);
    const steps = shots.slice(1).map((s, i) => s.tip - shots[i]!.tip);
    expect(spread(shots.map((s) => s.tip))).toBeGreaterThan(0.3);
    // The way back takes a small part of the time.
    expect(steps.filter((d) => d > 0).length).toBeGreaterThan(steps.filter((d) => d < 0).length * 6);
    expect(spread(shots.map((s) => s.body))).toBeLessThan(0.001);
  });

  it('chopping raises both hands over the head and brings them down', () => {
    const sim = peaceful();
    const a = sim.area;
    const tree = a.nodes.find((n) => n.kind === 'pine' && a.nodeAt[(Math.floor(n.y) + 1) * a.w + Math.floor(n.x)]! < 0 && a.height[(Math.floor(n.y) + 1) * a.w + Math.floor(n.x)] === a.height[Math.floor(n.y) * a.w + Math.floor(n.x)])!;
    const p = sim.state.player;
    p.x = p.prevX = tree.x;
    p.y = p.prevY = tree.y + 0.95;
    add(p.pack, 14, 'stoneAxe', 1);
    const shots = film(sim, 0.5, { action: true }).map((s) => s.player);
    expect(sim.state.player.act?.kind).toBe('chop');
    const top = shots.findIndex((s) => s.armR < -2.4 && s.armL < -2.2);
    expect(top).toBeGreaterThan(0);
    expect(shots.slice(top).some((s) => s.armR > -1.5 && s.armR < -1.2 && s.armL > -1.35 && s.armL < -1)).toBe(true);
    expect(shots[top]!.tool).toBe(true);
  });

  it('a dodge rolls all the way round, toward where it goes', () => {
    let first = true;
    const shots = film(peaceful(), 0.5, () => ({ move: { x: 1, y: 0 }, dodge: first, ...((first = false), {}) })).map((s) => s.player);
    const roll = shots.map((s) => s.root).filter((x) => x !== 0);
    expect(roll.length).toBeGreaterThan(8);
    expect(roll[0]).toBeLessThan(1);
    expect(Math.max(...roll)).toBeGreaterThan(5.5);
    expect(shots[4]!.yaw).toBeCloseTo(Math.PI / 2);
    expect(shots.at(-1)!.root).toBe(0);
  });

  it('a Kept runs in, raises both arms before it strikes, and looks at the player', () => {
    const sim = duel();
    sim.state.kept[0]!.x += 5;
    const shots = film(sim, 2.5);
    strides(shots.filter((s) => s.mode === 'charge').slice(10).map((s) => s.kept!), 0.8);
    const up = shots.filter((s) => s.mode === 'strike');
    expect(up.length).toBeGreaterThan(20);
    // Half of the wind-up is left to react to the raised arms.
    expect(up.slice(up.length / 2).every((s) => s.kept!.armR < -2.4 && s.kept!.armL < -2)).toBe(true);
    // Trees in front of it are cleared by then too, and grow back after.
    expect(up[Math.floor(up.length / 3)]!.open).toBeGreaterThan(1);
    expect(shots[0]!.open).toBe(0);
    const after = shots.slice(shots.indexOf(up.at(-1)!) + 1);
    expect(spread(after.slice(0, 26).map((s) => s.kept!.twist))).toBeGreaterThan(0.5);
    // The player is hit, and rocks back.
    expect(sim.state.player.hp).toBeLessThan(100);
    expect(Math.min(...shots.map((s) => s.player.body))).toBeLessThan(-0.3);

    const aside = peaceful();
    const p = aside.state.player;
    spawnKept(aside, 'watcher', p.x + 12, p.y).facing = Math.PI / 2;
    const { yaw, head } = film(aside, 0.1)[0]!.kept!;
    // Its body still faces nearly +z. The player is toward -x, and its eyes are there first.
    expect(Math.sin(yaw)).toBeGreaterThan(-0.3);
    expect(Math.sin(yaw + head)).toBeLessThan(-0.6);
  });

  it('the defeated fall over and stay down', () => {
    const sim = duel();
    sim.state.player.hp = 5;
    sim.state.player.weapon = 'club';
    const shots = film(sim, 2.5);
    expect(sim.state.player.defeated).toBe(true);
    expect(shots[0]!.player.root).toBe(0);
    expect(shots.at(-1)!.player.root).toBeCloseTo(-1.5);
    expect(shots.at(-1)!.player.tool).toBe(false);

    const won = duel();
    Object.assign(won.state.kept[0]!, { mode: 'recover', until: 9, hp: 1 });
    const fall = film(won, 1.5, { action: true });
    expect(fall.at(-1)!.mode).toBe('down');
    expect(fall.at(-1)!.kept!.root).toBeCloseTo(-1.5);
  });
});
