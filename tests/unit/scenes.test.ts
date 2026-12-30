import { Group, Mesh, MeshBasicMaterial, OrthographicCamera, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { OPENING, SCENES, SETS, STANCES, WAKING, type Shot, type Track } from '../../src/data/scenes.ts';
import { FIRST_LOOK } from '../../src/data/survivors.ts';
import { Particles } from '../../src/render/effects.ts';
import { ELEVATION } from '../../src/render/direction.ts';
import { block } from '../../src/render/prepare.ts';
import { Stage } from '../../src/render/scenes/stage.ts';
import { heading, keysOf, numberAt, spotAt, walked } from '../../src/render/scenes/track.ts';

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
    expect(SCENES.flatMap((s) => s.shots.flatMap((o) => o.people ?? [])).filter((p) => typeof p.who === 'object' && 'kept' in p.who)).toEqual([]);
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
