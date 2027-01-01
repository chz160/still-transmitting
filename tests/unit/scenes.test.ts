import { Group, Mesh, MeshBasicMaterial, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { gatheringScene, GATHERING } from '../../src/data/raidScene.ts';
import { TAKEN } from '../../src/data/captureScene.ts';
import { CAPTURE } from '../../src/data/caves.ts';
import { OPENING, SCENES, SETS, STANCES, WAKING, type Shot, type Track } from '../../src/data/scenes.ts';
import { FIRST_LOOK, type Look } from '../../src/data/survivors.ts';
import { Particles } from '../../src/render/effects.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { block } from '../../src/render/prepare.ts';
import { Stage } from '../../src/render/scenes/stage.ts';
import { whoGeometry } from '../../src/render/scenes/models.ts';
import { heading, keysOf, numberAt, spotAt, walked } from '../../src/render/scenes/track.ts';
import { getArea } from '../../src/sim/world/world.ts';

/** What GAME_DESIGN section 1 keeps for later. The opening may say none of it. */
const SECRETS = /choir|lichen|spore|kept|warden|tribe|cult|alive|dead\b|died|kill|warn|trap|lure|fungus|grow|age\b|aged|old|eleven|five|crew|expedition|signal|choice|destroy|save her|island wants/i;
/** Somebody who reads slowly needs a moment to look, and then so long for every word. */
const READING = { look: 1, word: 0.3 };

const shots = SCENES.flatMap((s) => s.shots.map((shot) => [`${s.id}, ${shot.name}`, shot] as const));
const long = (s: { shots: readonly Shot[] }) => s.shots.reduce((n, o) => n + o.seconds, 0);
const times = (t: Track<number>) => keysOf(t).map(([at]) => at);

describe('the scenes', () => {
  it('are short', () => {
    expect(long(OPENING) + long(WAKING)).toBeLessThanOrEqual(45);
    expect(long(WAKING)).toBeLessThanOrEqual(6);
  });

  it('tell nothing that is to be found out later', () => {
    const words = SCENES.flatMap((s) => s.shots.flatMap((o) => o.words ?? [])).map((w) => w.text);
    expect(words.length).toBeGreaterThan(4);
    for (const w of words) expect(w).not.toMatch(SECRETS);
    // Nobody meets the Kept before they are met.
    expect([OPENING, WAKING].flatMap((s) => s.shots.flatMap((o) => o.people ?? [])).filter((p) => typeof p.who === 'object' && 'kept' in p.who)).toEqual([]);
  });

  it.each(shots)('%s: words stay long enough to be read, one line at a time', (_, shot) => {
    let last = 0;
    for (const { from, to, text } of shot.words ?? []) {
      expect(from).toBeGreaterThanOrEqual(last);
      expect(to - from, text).toBeGreaterThanOrEqual(READING.look + READING.word * text.split(/\s+/).length);
      expect(to).toBeLessThanOrEqual(shot.seconds);
      last = to;
    }
  });

  it.each(shots)('%s: every moment is in its shot and in order', (_, shot) => {
    const tracks: Track<number>[] = [shot.camera.near, shot.camera.turn, shot.dark, shot.calm, shot.time, shot.bright, shot.rain, shot.clouds, shot.growth, shot.wash].filter((t) => t !== undefined);
    const all = [...tracks.map(times), ...(shot.people ?? []).map((p) => keysOf(p.path).map(([at]) => at)), ...(shot.things ?? []).map((p) => keysOf(p.at).map(([at]) => at))];
    for (const at of all) {
      expect(at).toEqual([...at].sort((a, b) => a - b));
      expect(at.at(-1)).toBeLessThanOrEqual(shot.seconds);
    }
    for (const h of [...(shot.heard ?? []), ...(shot.bursts ?? []), ...(shot.jolts ?? [])]) expect(h.at).toBeLessThan(shot.seconds);
    if (shot.set !== 'world') expect(SETS).toHaveProperty(shot.set);
    for (const p of shot.people ?? []) for (const [, pose] of keysOf(p.pose ?? 'free')) expect(STANCES).toHaveProperty(pose);
  });

  it('come out of the dark and go into it wherever the stage changes, so that nothing is seen to jump', () => {
    OPENING.shots.forEach((o) => {
      expect(numberAt(o.dark!, 0)).toBe(1);
      expect(numberAt(o.dark!, o.seconds)).toBe(1);
    });
    const [shore] = WAKING.shots;
    expect(numberAt(shore!.dark!, 0)).toBe(1);
    // And this one ends exactly in the picture of the game.
    expect(numberAt(shore!.dark!, shore!.seconds)).toBe(0);
    expect(numberAt(shore!.camera.near, shore!.seconds)).toBe(1);
    expect(spotAt(shore!.camera.at, shore!.seconds, [])).toEqual([0, 0, 0]);
    expect(keysOf(shore!.player!.pose).at(-1)![1]).toBe('free');
    expect(numberAt(shore!.player!.face!, shore!.seconds)).toBe(1);
  });
});

const material = new MeshBasicMaterial();
const lamp = () => new Mesh(block(), new MeshBasicMaterial());
const newStage = () => new Stage({ blocks: material, ground: material, water: material, bits: new Particles(material), lantern: () => ({ lamp: lamp(), glow: lamp() }) });

describe('the stage', () => {
  const stage = newStage();
  for (const s of SCENES) for (const make of stage.pieces(s, FIRST_LOOK)) make();
  /** As the engine sets it up, on the phone that the game is made for. */
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 140);
  const anchor = { x: 50, y: 60, sea: 1, floor: (_x: number, y: number) => (y > 66 ? 0 : 1.5) };
  const world = new Group();
  const look = (shot: Shot, t: number) => {
    const high = 10.5;
    Object.assign(camera, { top: high / 2, bottom: -high / 2, right: (high * 915) / 824, left: (-high * 915) / 824, zoom: numberAt(shot.camera.near, t) });
    const at = stage.aim(shot, t, new Vector3());
    if (shot.set === 'world') at.applyAxisAngle(new Vector3(0, 1, 0), anchor.sea).add(new Vector3(anchor.x, 2.2, anchor.y));
    const yaw = shot.set === 'world' ? Math.PI / 4 : numberAt(shot.camera.turn ?? Math.PI / 4, t);
    camera.position.set(at.x + Math.sin(yaw) * Math.cos(ELEVATION) * 60, at.y + Math.sin(ELEVATION) * 60, at.z + Math.cos(yaw) * Math.cos(ELEVATION) * 60);
    camera.lookAt(at);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
    stage.play(shot, t, t, camera, FIRST_LOOK, { group: world, anchor });
  };
  const inPicture = (id: string) => {
    const v = stage.spotOf(id, new Vector3());
    if (!v) return false;
    v.project(camera);
    return Math.abs(v.x) < 1 && Math.abs(v.y) < 1;
  };

  it.each(shots)('%s: whatever is heard is to be seen', (_, shot) => {
    expect(shot.beds && Object.keys(shot.beds).length).toBeGreaterThan(0);
    for (const h of shot.heard ?? []) {
      look(shot, h.at);
      if (h.by === 'sea') expect(shot.wash).toBeDefined();
      else if (h.by === 'player') expect(shot.player).toBeDefined();
      // It stands on the map, and the camera looks at it by then.
      else if (h.by === 'mast') {
        const [x, , z] = spotAt(shot.camera.at, h.at, []);
        expect(Math.hypot(x! - shot.there!.at[0], z! - shot.there!.at[1])).toBeLessThan(0.01);
      }
      else expect(inPicture(h.by), `${h.name} at ${h.at} by ${h.by}`).toBe(true);
    }
  });

  it('shows the beacon in each of the shots that are about it, and Vale and her boat in the first', () => {
    for (const shot of OPENING.shots.slice(1, 4)) {
      const seen = Array.from({ length: Math.ceil(shot.seconds * 4) }, (_, i) => (look(shot, i / 4), inPicture('beacon')));
      expect(seen.filter(Boolean).length / seen.length, shot.name).toBeGreaterThan(0.6);
    }
    look(OPENING.shots[0]!, 2);
    expect([inPicture('launch'), inPicture('vale aboard')]).toEqual([true, true]);
    look(OPENING.shots[0]!, 6);
    expect([inPicture('vale'), inPicture('surveyor'), inPicture('boatman')]).toEqual([true, true, true]);
  });

  it('looks the same whenever a moment is come to, from the beginning or straight away', () => {
    const [a, b] = [OPENING.shots[4]!, OPENING.shots[0]!];
    const where = () => ['bow', 'stern', 'third boat', 'first in the water'].map((id) => stage.spotOf(id, new Vector3())!.toArray());
    for (let t = 0; t <= 3.5; t += 0.05) look(a, t);
    look(a, 3.5);
    const played = where();
    look(b, 1);
    look(a, 3.5);
    expect(where()).toEqual(played);
  });

  it('lays what the sea left only on level ground, all round if need be, and otherwise nowhere', () => {
    const [shore] = WAKING.shots;
    const lies = (floor: (x: number, y: number) => number) => {
      const s = newStage();
      for (const make of s.pieces(WAKING, FIRST_LOOK)) make();
      s.play(shore!, 1, 1, camera, FIRST_LOOK, { group: new Group(), anchor: { x: 0, y: 0, sea: 0, floor } });
      return s.spotOf('flotsam', new Vector3());
    };
    expect(lies(() => 2)!.y).toBeCloseTo(2);
    // Only to the west is there room.
    const west = lies((x) => (x < -0.4 ? 2 : Math.floor(x * 2)))!;
    expect(west.x).toBeLessThan(-1);
    expect(lies((x, y) => Math.floor(x * 3 + y * 3))).toBeNull();
    // Nor in the sea.
    expect(lies(() => 0)).toBeNull();
  });
});

describe('the scene before the first raid', () => {
  const stage = newStage();
  for (const make of stage.pieces(GATHERING, FIRST_LOOK)) make();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 1, 140);
  const ids = GATHERING.shots[1]!.people!.map((p) => p.id);
  /** Looks at a point of the ground from the side `yaw`, on the widest and on the narrowest phone. */
  const aim = (at: Vector3, yaw: number, zoom: number, wide: number) => {
    Object.assign(camera, { top: 5.25, bottom: -5.25, right: 5.25 * wide, left: -5.25 * wide, zoom });
    camera.position.set(at.x + Math.sin(yaw) * Math.cos(ELEVATION) * 60, at.y + Math.sin(ELEVATION) * 60, at.z + Math.cos(yaw) * Math.cos(ELEVATION) * 60);
    camera.lookAt(at);
    camera.updateMatrixWorld();
    camera.updateProjectionMatrix();
  };
  /** Everybody in the wood at that moment, as they are on the screen, from -1 to 1. */
  const party = (scene: typeof GATHERING, t: number, wide = 915 / 412) => {
    const wood = scene.shots[1]!;
    aim(stage.aim(wood, t, new Vector3()), numberAt(wood.camera.turn!, t), numberAt(wood.camera.near, t), wide);
    stage.play(wood, t, t, camera, FIRST_LOOK, null);
    return ids.map((id) => stage.spotOf(id, new Vector3())!.project(camera));
  };
  const sides = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);

  it('takes six seconds at most, and goes from the picture of play and back into it', () => {
    expect(long(GATHERING)).toBeLessThanOrEqual(6);
    const [away, , back] = GATHERING.shots;
    for (const [shot, t] of [[away!, 0], [back!, back!.seconds]] as const) {
      expect(shot.set).toBe('world');
      expect(numberAt(shot.dark!, t)).toBe(0);
      expect(numberAt(shot.camera.near, t)).toBe(1);
      expect(spotAt(shot.camera.at, t, [])).toEqual([0, 0, 0]);
    }
    expect(keysOf(away!.player!.pose)[0]![1]).toBe('free');
    expect(keysOf(back!.player!.pose).at(-1)![1]).toBe('free');
    // Nothing is seen to jump where the stage changes.
    expect([numberAt(away!.dark!, away!.seconds), numberAt(GATHERING.shots[1]!.dark!, 0), numberAt(GATHERING.shots[1]!.dark!, GATHERING.shots[1]!.seconds), numberAt(back!.dark!, 0)]).toEqual([1, 1, 1, 1]);
  });

  it('shows the side that they come from as it is on the screen in play, whichever way the camera stands', () => {
    for (const yaw of [Math.PI / 4, Math.PI / 4 + 1.9, -2.6]) {
      for (const from of sides) {
        // Where somebody stands who is so far off in the world.
        aim(new Vector3(0, 0, 0), yaw, 1, 1);
        const real = new Vector3(Math.cos(from) * 5, 0, Math.sin(from) * 5).project(camera);
        const way = Math.atan2(Math.cos(from), Math.sin(from));
        const scene = gatheringScene(way - yaw, way);
        // The way that they walk is away from there, and at the end they all look the other way.
        const [then, now] = [party(scene, 1.7, 1), party(scene, 3.9, 1)];
        for (let i = 0; i < 2; i++) {
          const d = { x: then[i]!.x - now[i]!.x, y: then[i]!.y - now[i]!.y };
          const off = (d.x * real.x + d.y * real.y) / (Math.hypot(d.x, d.y) * real.length());
          if (Math.hypot(d.x, d.y) > 0.02) expect(off, `from ${from.toFixed(2)}, camera ${yaw.toFixed(2)}`).toBeGreaterThan(0.75);
        }
        // The camera goes to that side as well.
        expect(scene.shots[0]!.way).toBe(way);
        expect(spotAt(scene.shots[0]!.camera.at, 1, [])[2]).toBeGreaterThan(3);
      }
    }
  });

  it('has all of them in the picture once they stand there, from every side, on wide and on narrow phones', () => {
    for (const side of sides) {
      for (const wide of [915 / 412, 568 / 320]) {
        for (const [i, v] of party(gatheringScene(side, 0), 3.3, wide).entries()) {
          expect(Math.abs(v.x), `${ids[i]} from ${side.toFixed(2)}`).toBeLessThan(0.85);
          expect(Math.abs(v.y), `${ids[i]} from ${side.toFixed(2)}`).toBeLessThan(0.85);
        }
      }
    }
  });

  it('shows only Watchers, and always the same of them, so that nobody learns how many come or who', () => {
    const who = (s: typeof GATHERING) => s.shots.map((o) => (o.people ?? []).map((p) => p.who));
    for (const p of who(GATHERING).flat()) expect(p).toMatchObject({ kept: 'watcher' });
    for (const side of sides) for (const rain of [true, false]) for (const fire of [true, false]) expect(who(gatheringScene(side, 1, { rain, fire }))).toEqual(who(GATHERING));
    // Nor is there anything that the function could tell it from.
    expect(gatheringScene.length).toBe(2);
  });

  it('is made of the same whatever side it is about, so that it can be made before anybody knows', () => {
    const made = (s: typeof GATHERING) => s.shots.map((o) => [o.set, (o.people ?? []).map((p) => p.who), (o.things ?? []).map((t) => t.model)]);
    for (const side of sides) expect(made(gatheringScene(side, side, { rain: true, fire: false }))).toEqual(made(GATHERING));
    expect(gatheringScene(2, 1).id).toBe(GATHERING.id);
  });
});

describe('being taken alive', () => {
  const [dragged, thrown] = TAKEN.shots as [Shot, Shot];
  const inCell = newStage();
  for (const make of inCell.pieces(TAKEN, FIRST_LOOK)) make();
  const camera = new OrthographicCamera();
  const at = (shot: Shot, id: string, t: number) => (inCell.play(shot, t, t, camera, FIRST_LOOK, null), inCell.spotOf(id, new Vector3()));

  it('takes at most twelve seconds together with the fall, all of it in the dark at both ends', () => {
    expect(CAPTURE.fall + long(TAKEN)).toBeLessThanOrEqual(12);
    for (const o of TAKEN.shots) expect([numberAt(o.dark!, 0), numberAt(o.dark!, o.seconds)], o.name).toEqual([1, 1]);
  });

  it('says nothing, and shows one of those whom the island has kept and the survivor, on stages of its own', () => {
    for (const o of TAKEN.shots) {
      expect(o.words).toBeUndefined();
      expect(o.set).not.toBe('world');
      expect(o.player).toBeUndefined();
      expect(o.people!.map((p) => p.who), o.name).toEqual([{ kept: 'watcher' }, 'player']);
      // Not awake in any moment of it: they get up later.
      expect(o.people![1]!.asleep).toBe(true);
    }
  });

  it('drags them toward the mouth of the cave, close behind the one who drags', () => {
    const mouth = at(dragged, 'mouth', 0)!;
    let far = Infinity;
    for (let t = 0; t <= dragged.seconds; t += 0.4) {
      const [kept, survivor] = [at(dragged, 'kept', t)!, at(dragged, 'survivor', t)!];
      expect(kept.distanceTo(survivor)).toBeGreaterThan(0.8);
      expect(kept.distanceTo(survivor)).toBeLessThan(1.9);
      expect(survivor.distanceTo(mouth)).toBeLessThan(far);
      far = survivor.distanceTo(mouth);
      expect(kept.distanceTo(mouth)).toBeLessThan(far);
    }
  });

  it('throws them into the very cell where they wake up, and shuts its door behind them', () => {
    const area = getArea('tidewell');
    const { cave } = SETS.cell;
    /** From this stage to the map of the cave. */
    const [dx, dz] = cave.from;
    const door = area.nodes.find((n) => n.kind === 'cellDoor')!;
    const lamp = area.cave!.lamps.map((l) => [l.x - dx, l.y - dz]);
    const end = thrown.seconds;
    const shut = at(thrown, 'door', end)!;
    expect([shut.x + dx, shut.z + dz].map((n) => Math.floor(n))).toEqual([Math.floor(door.x), Math.floor(door.y)]);
    const here = at(thrown, 'lamp', end)!;
    expect(lamp.some(([x, z]) => Math.hypot(here.x - x!, here.z - z!) < 0.6)).toBe(true);
    const lies = at(thrown, 'survivor', end)!;
    const room = (x: number, z: number) => area.cave!.rooms[Math.floor(z + dz) * area.w + Math.floor(x + dx)];
    const { wake } = area.cave!;
    expect(room(lies.x, lies.z)).toBeGreaterThan(0);
    expect(room(lies.x, lies.z)).toBe(area.cave!.rooms[Math.floor(wake!.y) * area.w + Math.floor(wake!.x)]);
    // The other one stays outside, and it is only shut once there is nobody in the way.
    const kept = at(thrown, 'kept', end)!;
    expect(kept.x).toBeGreaterThan(shut.x + 0.5);
    const swings = keysOf(thrown.things!.find((o) => o.id === 'door')!.turn!);
    expect(numberAt(thrown.dark!, swings.at(-1)![0])).toBeLessThan(0.1);
    for (const [t] of swings) expect(at(thrown, 'survivor', t)!.x).toBeLessThan(shut.x - 1);
  });

  it('is made anew for whoever looks different, and only for them', () => {
    const other: Look = { ...FIRST_LOOK, hair: 'straw', clothes: 'wine', orange: 'bib' };
    expect(inCell.has(TAKEN, FIRST_LOOK)).toBe(true);
    expect(inCell.has(TAKEN, other)).toBe(false);
    for (const make of inCell.pieces(TAKEN, other)) make();
    expect(inCell.has(TAKEN, other)).toBe(true);
    expect(whoGeometry(other, true)).not.toBe(whoGeometry(FIRST_LOOK, true));
    // Nobody but the survivor has eyes that are shut.
    expect(whoGeometry(FIRST_LOOK, true)).not.toBe(whoGeometry(FIRST_LOOK));
    // The opening looks the same for all of them.
    expect(inCell.keyOf(OPENING, other)).toBe(inCell.keyOf(OPENING, FIRST_LOOK));
  });
});

describe('a track', () => {
  it('goes evenly or softly from one moment to the next, and stays before and after', () => {
    const t: Track<number> = [[1, 0], [3, 10], [5, 20, 'soft']];
    expect([0, 1, 2, 3, 4, 5, 9].map((at) => numberAt(t, at))).toEqual([0, 0, 5, 10, 15, 20, 20]);
    expect(numberAt(t, 3.5)).toBeLessThan(12.5);
    expect(numberAt(7, 100)).toBe(7);
  });

  it('knows how far somebody has walked, and which way they look', () => {
    const path: Track<readonly [number, number]> = [[0, [0, 0]], [2, [0, 4]], [3, [0, 4]], [5, [6, 4]]];
    expect([1, 2.5, 4, 9].map((t) => walked(path, t))).toEqual([2, 4, 7, 10]);
    expect(heading(path, 1)).toBeCloseTo(0);
    expect(heading(path, 2.5)).toBeCloseTo(0);
    expect(heading(path, 4)).toBeCloseTo(Math.PI / 2);
    expect(heading([3, 3], 1)).toBeNull();
  });
});
