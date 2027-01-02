import { expect, test, type Page } from '@playwright/test';
import type { AnimalKind } from '../../src/data/animals.ts';
import { MARKS, MOST_MARKS, OWN_EVENTS, SOUND_CUES } from '../../src/data/cues.ts';
import { DIFFICULTIES, SHOWN } from '../../src/data/difficulty.ts';
import { PLACES } from '../../src/data/places.ts';
import { REGIONS } from '../../src/data/regions.ts';
import type { StructureKind } from '../../src/data/structures.ts';
import type { Animal, Kept, SimEvent, Structure, Turn } from '../../src/sim/types.ts';
import type { PhoneSettings } from '../../src/platform/settings.ts';
import { holdFrames, ON_ISLAND, type TestWindow } from '../helpers/page.ts';
import { stage, type Stage } from '../helpers/screens.ts';

test.describe.configure({ timeout: 240_000 });

const NOON = 190;
const MIDNIGHT = 400;

/** Where the player stands, where the Kept, and the camera's quarter turns. */
type Place = readonly [px: number, py: number, kx: number, ky: number, turn: number];

/** Something built: what, the tile of its corner, and how it is turned. */
type Piece = readonly [kind: StructureKind, x: number, y: number, rot?: Turn];

interface Inside {
  shows(id: number): boolean;
  covered(x: number, y: number): boolean;
  swing: { jump(quarters: number): void };
  particles: { bits: object[] };
  props: { byTile: Map<number, { m: Float32Array }> };
  kept: Map<number, { drawn: boolean; group: { visible: boolean } }>;
  animals: Map<number, { drawn: boolean; group: { visible: boolean } }>;
}
declare const window: Window & TestWindow & {
  /** Stands the player on open ground at some second of the day, with these Kept at places on the screen (metres right and up). */
  scene(seconds: number, kept: { right: number; up: number; type?: Kept['type']; mode?: Kept['mode'] }[]): void;
  /** The same with one animal and nobody else. */
  beast(seconds: number, kind: AnimalKind, right: number, up: number, more?: Partial<Animal>): Animal;
  /** Stands the player at one place in the wood by day and a Kept at another, with the camera turned by so many quarters. */
  wood(place: Place): Kept;
  /** Takes away all that was built, and puts these finished pieces in its place. */
  build(pieces: readonly Piece[]): Structure[];
  /** How many pixels of the picture are this Kept. */
  pixelsOf(id: number): number;
  /** Takes away every mark. */
  clearMarks(): void;
  /** Draws until every fade is over. */
  settle(): void;
  /** The place on the map that lies so far to the right and up on the screen. */
  spot(right: number, up: number): { x: number; y: number };
  grab(): { data: Uint8ClampedArray; calls: number };
  /** Pixels that differ at all, and the largest difference of one of them. */
  differ(a: Uint8ClampedArray, b: Uint8ClampedArray): { n: number; most: number };
  /** What is played from now on. Only what has a direction has a `pan`. */
  __played: { name: string; pan?: number }[];
  react(e: object): void;
  __stage: Stage;
  __settings: PhoneSettings;
};
type Private = {
  react(e: object[]): void;
  playAt(name: string, x: number, y: number, gain?: number, rate?: number, own?: boolean): void;
  showFoe(dt: number): void;
  foe: { id: number; left: number };
  signs: { step(sim: object, brushed: object): { sound: string; x: number; y: number } | null };
  brush(b: { tile: number; tree: boolean; dx: number; dy: number }): void;
  controls: { onRotate(by: 1 | -1): void };
  sound: { play(name: string, o?: { pan?: number }): void };
};

/** Holds the game still. With `draw` off nothing is painted, for tests that ask only what would be. */
async function hold(page: Page, draw = true): Promise<void> {
  await holdFrames(page);
  await page.goto('/');
  await page.evaluate((draw) => {
    const g = window.__game;
    g.play();
    g.mode = 'held';
    const { sim, engine: e } = g;
    const inner = g as unknown as Private;
    if (!draw) {
      e.renderer.render = () => {};
      e.renderer.info.reset = () => {};
    }
    e.settings.quality = 1;
    e.applyQuality();
    // On the island nobody comes in the first minutes.
    if (!sim.state.kept.length) sim.state.tick = 300 * 30;
    for (let i = 0; i < 9 && !sim.state.kept.length; i++) {
      sim.state.visits!.lull = 1e6;
      sim.step({ move: { x: 0, y: 0 }, action: false, dodge: false, quick: false, commands: [] });
    }
    const model = structuredClone(sim.state.kept[0]!);
    const p = sim.state.player;
    sim.state.visits = null;
    const [x, y] = [30.5, 40.5];
    window.spot = (right, up) => {
      const [a, b] = [e.bearing(p.x + 1, p.y), e.bearing(p.x, p.y + 1)];
      const det = a.right * b.up - b.right * a.up;
      return { x: p.x + (right * b.up - b.right * up) / det, y: p.y + (a.right * up - right * a.up) / det };
    };
    window.clearMarks = () => (g.hud.marks as unknown as { live: { el: HTMLElement }[] }).live.splice(0).forEach((m) => m.el.remove());
    window.wood = ([px, py, kx, ky, turn]) => {
      (e as unknown as Inside).swing.jump(turn);
      window.scene(190, [{ right: 1, up: 0, mode: 'charge' }]);
      const k = sim.state.kept[0]!;
      Object.assign(p, { x: px, y: py, prevX: px, prevY: py });
      Object.assign(k, { x: kx, y: ky, prevX: kx, prevY: ky, facing: Math.atan2(py - ky, px - kx) });
      e.setSim(sim);
      window.settle();
      return k;
    };
    window.build = (pieces) => {
      sim.state.structures = pieces.map(([kind, x, y, rot = 0], i) => ({ id: 2000 + i, kind, area: sim.area.id, x, y, rot, put: {}, done: true, hp: 1e6, solid: true, ...(kind === 'campfire' && { burns: 1e9 }) }));
      sim.base.refresh();
      return sim.state.structures;
    };
    window.pixelsOf = (id) => {
      const { group } = (e as unknown as Inside).kept.get(id)!;
      const whole = window.grab();
      group.visible = false;
      const { n } = window.differ(whole.data, window.grab().data);
      group.visible = true;
      return n;
    };
    window.settle = () => {
      // Nobody looks at these frames, and painting one can take a second on a busy machine. `grab` paints the last.
      const paint = e.renderer.render;
      e.renderer.render = () => {};
      for (let i = 0; i < 4; i++) e.render(1, 1, null);
      e.renderer.render = paint;
    };
    window.scene = (seconds, kept) => {
      Object.assign(p, { x, y, prevX: x, prevY: y, hp: 100, defeated: false });
      sim.state.tick = (seconds - 40) * 30;
      sim.state.animals = [];
      sim.state.kept = kept.map(({ right, up, type = 'watcher', mode = 'watch' }, i) => {
        const at = window.spot(right, up);
        return { ...structuredClone(model), id: 900 + i, type, mode, t: 0.3, until: 999, ...at, prevX: at.x, prevY: at.y, facing: Math.atan2(y - at.y, x - at.x) };
      });
      e.setSim(sim);
      window.settle();
      window.clearMarks();
    };
    window.beast = (seconds, kind, right, up, more = {}) => {
      window.scene(seconds, []);
      const at = window.spot(right, up);
      const an: Animal = {
        id: 950, area: sim.area.id, ...at, prevX: at.x, prevY: at.y, facing: Math.atan2(y - at.y, x - at.x), vx: 0, vy: 0, kind, hp: 10, mode: 'feed', t: 0, until: 999, home: at,
        from: null, fright: 'player', way: null, steer: 0, stuck: 0, nerve: 0, angry: 0, spares: 0, struck: false, ...more,
      };
      sim.state.animals = [an];
      e.setSim(sim);
      window.settle();
      return an;
    };
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    window.grab = () => {
      e.render(1, 0, null);
      const src = e.renderer.domElement;
      canvas.width = src.width;
      canvas.height = src.height;
      ctx.drawImage(src, 0, 0);
      return { data: ctx.getImageData(0, 0, src.width, src.height).data, calls: e.stats.calls };
    };
    window.differ = (a, b) => {
      let n = 0;
      let most = 0;
      for (let i = 0; i < a.length; i += 4) {
        const d = Math.abs(a[i]! - b[i]!) + Math.abs(a[i + 1]! - b[i + 1]!) + Math.abs(a[i + 2]! - b[i + 2]!);
        if (d) n++;
        most = Math.max(most, d);
      }
      return { n, most };
    };
    window.__played = [];
    const play = inner.sound.play.bind(inner.sound);
    inner.sound.play = (name, o) => {
      window.__played.push({ name, ...(o?.pan !== undefined && { pan: o.pan }) });
      play(name, o);
    };
    window.react = (event) => inner.react([event]);
  }, draw);
}

test('a Kept in the dark or behind a trunk leaves no trace in the picture and costs no draw call', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate(([noon, midnight]) => {
    const { sim } = window.__game;
    const look = (seconds: number, right: number, up: number, mode: Kept['mode'], ready = () => {}) => {
      window.scene(seconds, [{ right, up, mode }]);
      ready();
      window.settle();
      const whole = window.grab();
      sim.state.kept = [];
      const without = window.grab();
      return { ...window.differ(whole.data, without.data), calls: whole.calls - without.calls };
    };
    const p = sim.state.player;
    const near = (seconds: number, right: number, up: number, mode: Kept['mode'] = 'watch') => look(seconds, right, up, mode);
    // The same places by day prove that nothing else would cover them.
    const places = [[-6.5, 0.5, 'watch'], [-8, 1, 'watch'], [0, 5, 'watch'], [-4.2, 0.5, 'strike']] as const;
    const night = places.map(([right, up, mode]) => near(midnight, right, up, mode));
    const day = places.map(([right, up, mode]) => near(noon, right, up, mode));
    const lit = near(midnight, 3, 0);
    // The player steps behind the nearest pine, with the Kept on its other side.
    const a = sim.area;
    const flat = (x: number, y: number) => a.height[Math.floor(y) * a.w + Math.floor(x)];
    const pine = a.nodes.find((n) => n.kind === 'pine' && [-1, 1, 2, 3, 4].every((d) => flat(n.x + d, n.y) === flat(n.x, n.y) && a.nodeAt[Math.floor(n.y) * a.w + Math.floor(n.x + d)]! < 0))!;
    const behind = look(noon, 1, 0, 'strike', () => {
      Object.assign(p, { x: pine.x - 1, y: pine.y, prevX: pine.x - 1, prevY: pine.y });
      const k = sim.state.kept[0]!;
      Object.assign(k, { x: pine.x + 3, y: pine.y, prevX: pine.x + 3, prevY: pine.y });
    });
    return { night, lit, day, behind };
  }, [NOON, MIDNIGHT] as const);
  console.log(JSON.stringify(seen));
  for (const s of [...seen.night, seen.behind]) expect(s).toEqual({ n: 0, most: 0, calls: 0 });
  for (const s of [seen.lit, ...seen.day]) {
    expect(s.n).toBeGreaterThan(200);
    expect(s.calls).toBeGreaterThanOrEqual(1);
  }
});

for (const who of ['Kept', 'boar'] as const) {
  test(`the figure of a ${who}, its health bar, the call to dodge and the marks agree about whether it can be seen`, async ({ page }) => {
    await hold(page, false);
    const all = await page.evaluate(([noon, midnight, who]) => {
      const g = window.__game;
      const e = g.engine as unknown as Inside;
      const inner = g as unknown as Private;
      const bar = document.querySelector<HTMLElement>('.foe')!;
      const out: { where: string; drawn: boolean; bar: boolean; dodge: boolean; near: boolean; mark: boolean }[] = [];
      for (const seconds of [noon, midnight]) {
        for (let i = 0; i < 48; i++) {
          const [turn, d] = [(i * 0.77) % 6.283, 1.5 + (i % 8) * 0.6];
          const [right, up] = [Math.cos(turn) * d, Math.sin(turn) * d];
          if (who === 'Kept') window.scene(seconds, [{ right, up, mode: 'strike' }]);
          else window.beast(seconds, who, right, up, { mode: 'strike', t: 0.5 });
          const k = who === 'Kept' ? g.sim.state.kept[0]! : g.sim.state.animals[0]!;
          // Into the wood, where trunks get in the way.
          const p = g.sim.state.player;
          const shift = { x: -10 + (i % 5), y: -14 + (i % 7) };
          for (const b of [p, k]) Object.assign(b, { x: b.x + shift.x, y: b.y + shift.y, prevX: b.x + shift.x, prevY: b.y + shift.y });
          window.settle();
          inner.foe = { id: k.id, left: 4 };
          inner.showFoe(0);
          window.react({ type: who === 'Kept' ? 'keptCharge' : 'animalCharge', id: k.id, x: k.x, y: k.y });
          g.hud.update(g.sim, null, 0);
          const dodge = document.querySelector('[data-b=dodge]')!.classList.contains('now');
          out.push({ where: `${seconds} s, ${d.toFixed(1)} m, turn ${turn.toFixed(2)}`, drawn: (who === 'Kept' ? e.kept : e.animals).get(k.id)!.drawn, bar: !bar.hidden, dodge, near: d < 2.5, mark: document.querySelector('.cues i') !== null });
        }
      }
      return out;
    }, [NOON, MIDNIGHT, who] as const);
    for (const s of all) expect(s, s.where).toMatchObject({ bar: s.drawn, mark: !s.drawn, ...(s.near || !s.drawn ? { dodge: s.drawn } : {}) });
    const drawn = (part: typeof all) => part.filter((s) => s.drawn).length;
    // By day trunks hide a few of them, at night the dark a good many.
    console.log(`seen by day ${drawn(all.slice(0, 48))} of 48, at night ${drawn(all.slice(48))}`);
    expect(drawn(all.slice(0, 48))).toBeGreaterThan(30);
    expect(drawn(all.slice(0, 48))).toBeLessThan(48);
    expect(drawn(all.slice(48))).toBeLessThan(drawn(all.slice(0, 48)));
  });
}

/** One of every event there is. The type check fails when a new one is missing here. */
const EVENTS: { [T in SimEvent['type']]: Omit<Extract<SimEvent, { type: T }>, 'x' | 'y'> } = {
  step: { type: 'step', ground: 4, loud: 8 },
  cough: { type: 'cough', dx: 0, dy: 1, damage: 12 },
  tickle: { type: 'tickle' },
  holdsBreath: { type: 'holdsBreath' },
  swing: { type: 'swing' },
  board: { type: 'board', lever: 'pumpA', did: 'up' },
  ticks: { type: 'ticks' },
  springs: { type: 'springs', drops: true },
  water: { type: 'water', now: 'dry' },
  looksAt: { type: 'looksAt' },
  rummage: { type: 'rummage', node: -1, kind: 'bush', dx: 1, dy: 0 },
  nodeHit: { type: 'nodeHit', node: -1, kind: 'pine', dx: 1, dy: 0, weak: false },
  nodeGone: { type: 'nodeGone', node: -1, kind: 'pine', dx: 1, dy: 0 },
  pickup: { type: 'pickup', item: 'wood', n: 1 },
  refused: { type: 'refused', why: 'bagFull' },
  spilled: { type: 'spilled' },
  read: { type: 'read', nth: 1, first: true },
  ruin: { type: 'ruin', nth: 1, name: 'Tomas Farrow' },
  reclaimed: { type: 'reclaimed', id: 5, kind: 'wall' },
  placed: { type: 'placed', id: 5, kind: 'wall' },
  relocated: { type: 'relocated', id: 5, kind: 'storage' },
  worked: { type: 'worked', verb: 'build', id: 5, kind: 'wall', done: false },
  openBox: { type: 'openBox', id: 5 },
  openPack: { type: 'openPack', id: 5 },
  openCook: { type: 'openCook', id: 5, recipe: 'cookedMeat' },
  pieceHit: { type: 'pieceHit', id: 5, kind: 'wall', dx: 1, dy: 0, damage: 22 },
  pieceGives: { type: 'pieceGives', id: 5, kind: 'wall' },
  pieceGone: { type: 'pieceGone', id: 5, kind: 'wall', broken: true },
  sprung: { type: 'sprung', id: 5 },
  keptHit: { type: 'keptHit', id: 900, dx: 1, dy: 0, damage: 1, dead: false },
  keptSpot: { type: 'keptSpot', id: 900 },
  keptWindup: { type: 'keptWindup', id: 900, seconds: 1 },
  keptStrike: { type: 'keptStrike', id: 900, hit: false },
  keptFlee: { type: 'keptFlee', id: 900 },
  keptLeave: { type: 'keptLeave', id: 900, told: true },
  keptCharge: { type: 'keptCharge', id: 900 },
  keptCall: { type: 'keptCall', id: 900, seconds: 1 },
  wardenTurn: { type: 'wardenTurn', id: 900, to: 1 },
  wardenBack: { type: 'wardenBack', id: 900 },
  wardenStep: { type: 'wardenStep', id: 900 },
  wardenWindup: { type: 'wardenWindup', id: 900, blow: 'swing', seconds: 1 },
  wardenStrike: { type: 'wardenStrike', id: 900, blow: 'swing', hit: false },
  wardenCrash: { type: 'wardenCrash', id: 900, relay: 0 },
  relay: { type: 'relay', index: 0, on: true },
  solved: { type: 'solved', puzzle: 'tidewell', step: 'tideLever' },
  station: { type: 'station', station: 'tideBox', job: 'Flip' },
  rubs: { type: 'rubs', station: 'tidePanel1' },
  lever: { type: 'lever', station: 'tideBox', holds: true },
  hum: { type: 'hum', at: { x: 1, y: 1 } },
  thin: { type: 'thin', seconds: 20 },
  lampOn: { type: 'lampOn' },
  gate: { type: 'gate', puzzle: 'tidewell' },
  wrong: { type: 'wrong' },
  slides: { type: 'slides' },
  tap: { type: 'tap', id: 900, long: true },
  handed: { type: 'handed', id: 900, dx: 0, dy: 1 },
  through: { type: 'through', id: 900 },
  bell: { type: 'bell', rhythm: [true, false, false, true], right: true },
  seat: { type: 'seat', id: 900, up: false },
  salt: { type: 'salt', to: { x: 1, y: 1 } },
  part: { type: 'part', part: 'coat', to: 'held' },
  chosen: { type: 'chosen', choice: 'silence' },
  returned: { type: 'returned' },
  decided: { type: 'decided', choice: 'silence', by: 'Tomas Farrow' },
  warning: { type: 'warning', line: 0 },
  keptHear: { type: 'keptHear', id: 900 },
  keptDown: { type: 'keptDown', id: 900 },
  keptDrag: { type: 'keptDrag', id: 900 },
  animalHit: { type: 'animalHit', id: 950, kind: 'deer', dx: 1, dy: 0, damage: 1, dead: false },
  // Of all animals, only the boar says that it has seen somebody.
  animalAlert: { type: 'animalAlert', id: 950, kind: 'boar', why: 'player' },
  animalBolt: { type: 'animalBolt', id: 950, kind: 'deer', why: 'kept' },
  animalWindup: { type: 'animalWindup', id: 950, seconds: 1 },
  animalCharge: { type: 'animalCharge', id: 950 },
  animalStop: { type: 'animalStop', id: 950, at: 'wall' },
  keptBreak: { type: 'keptBreak' },
  keptNear: { type: 'keptNear', id: 900 },
  keptSignal: { type: 'keptSignal', id: 900, about: 'scout' },
  flagged: { type: 'flagged' },
  stolen: { type: 'stolen', id: 5 },
  raid: { type: 'raid' },
  playerHurt: { type: 'playerHurt', dx: 1, dy: 0, damage: 1 },
  dodge: { type: 'dodge' },
  dodged: { type: 'dodged' },
  shoot: { type: 'shoot', left: 3 },
  used: { type: 'used', item: 'berries' },
  thrown: { type: 'thrown' },
  rattle: { type: 'rattle', id: 6 },
  decoyHit: { type: 'decoyHit', id: 6, broken: false },
  keptLured: { type: 'keptLured', id: 900 },
  fooled: { type: 'fooled' },
  unmoved: { type: 'unmoved' },
  fill: { type: 'fill' },
  crafted: { type: 'crafted', item: 'rope', n: 1 },
  packBack: { type: 'packBack', left: 0 },
  burnedOut: { type: 'burnedOut', item: 'torch', next: null },
  doused: { type: 'doused', item: 'torch', next: null },
  need: { type: 'need', need: 'thirst', level: 1 },
  region: { type: 'region', region: 'coast' },
  found: { type: 'found', place: 'wreck' },
  defeat: { type: 'defeat' },
  entered: { type: 'entered', area: 'tidewell' },
  crack: { type: 'crack' },
  swell: { type: 'swell' },
  breath: { type: 'breath' },
  hazard: { type: 'hazard', what: 'roots' },
  masked: { type: 'masked' },
  landed: { type: 'landed' },
  signal: { type: 'signal', first: true },
  looked: { type: 'looked', clue: 'marks', first: true },
  met: { type: 'met', who: 'vale' },
  talk: { type: 'talk', talk: 'stranger' },
  // The last three, because each opens something that the world stands still for.
  captured: { type: 'captured', cause: 'kept' },
  woke: { type: 'woke', by: 'dawn', night: { fires: 0, water: 0, meat: 0, hares: 0 }, sky: 'clear' },
  root: { type: 'root' },
};
/**
 * These make no sound: a message, a page that opens, a miss, the name of a place, somebody who comes ashore, and a fall that the blow before it is heard for. That something had to stay on the ground
 * is only a word about what the player has just done, and that is heard in the same moment. That the Warden goes back is a message to somebody who has left the room.
 * The root opens a page, what was chosen is told by a scene, and what somebody before them has chosen by a message. A station is heard by what it does, a step that is done by the last thing that was
 * done for it, and what comes onto the ring by whatever it was taken out of. The thin note comes from the beacon, which
 * this map does not have: it is heard and marked in puzzles.spec.ts. The levers of the board are heard from its page (sump.spec.ts), and what the water does is told by a line and by the picture of it.
 */
const SILENT: SimEvent['type'][] = ['refused', 'spilled', 'openBox', 'openPack', 'openCook', 'keptDown', 'dodged', 'region', 'found', 'hazard', 'holdsBreath', 'landed', 'captured', 'woke', 'fooled', 'unmoved', 'read', 'ruin', 'reclaimed', 'met', 'talk', 'wardenBack', 'root', 'chosen', 'returned', 'decided', 'station', 'solved', 'part', 'thin', 'board', 'water', 'looksAt'];
/** These are heard in the player's own head, without a direction. */
const TOLD: SimEvent['type'][] = ['used', 'crafted', 'burnedOut', 'doused', 'need', 'defeat', 'entered', 'masked', 'cough', 'tickle', 'looked', 'wrong', 'bell'];
/** These only ever happen where the player has a hand on something, or right after it in the same room, and are told by what is seen of it (`told` in SOUND_CUES). A mark would say that somebody is there. */
const AT_HAND: SimEvent['type'][] = ['rubs', 'lever', 'gate', 'slides'];
/** What those do who mean nobody any harm. It is only heard while they are in the picture (puzzles.spec.ts), and never marked, or they would be taken for a danger. */
const HARMLESS: SimEvent['type'][] = ['tap', 'seat'];

test('every event that is heard from somewhere gets a mark there, every sound has its look, and there is no mark without a sound', async ({ page }) => {
  await hold(page, false);
  const result = await page.evaluate(([events, sounds, midnight]) => {
    const inner = window.__game as unknown as Private;
    const listen = (act: (at: { x: number; y: number }) => void, right: number, up: number, type: Kept['type'] = 'watcher') => {
      window.scene(midnight, [{ right, up, type }]);
      window.__played = [];
      act(window.spot(right, up));
      const marks = [...document.querySelectorAll<HTMLElement>('.cues i')].map((el) => {
        const turn = Number.parseFloat(el.style.getPropertyValue('--turn'));
        return { look: el.dataset.look, right: Math.cos(turn), up: -Math.sin(turn) };
      });
      return { played: window.__played, marks };
    };
    const one = (event: object, right: number, up: number, type?: Kept['type']) => listen((at) => window.react({ ...event, ...at, ...('at' in event && typeof event.at === 'object' && { at }) }), right, up, type);
    return {
      events: events.map((e) => ({ type: e.type, right: one(e, 9, 0), above: one(e, 0, 9), breaker: one(e, 9, 0, 'breaker'), hollow: one(e, 9, 0, 'hollow') })),
      sounds: sounds.map((name) => ({ name, ...listen((at) => inner.playAt(name, at.x, at.y), -9, 0) })),
      // Too far off to be heard, so there must be no mark either.
      far: listen((at) => inner.playAt('radio', at.x, at.y), 23.5, 0),
    };
  }, [Object.values(EVENTS), Object.keys(SOUND_CUES), MIDNIGHT] as const);

  for (const e of result.events) {
    // Lamps come on one after the other through a whole cave. Only those in the picture are heard, so none of them ever needs a mark.
    if (e.type === 'lampOn') {
      expect(e.right.played.length, 'a lamp in the picture is heard').toBe(1);
      expect([e.right, e.above, e.breaker, e.hollow].flatMap((o) => o.marks)).toEqual([]);
      continue;
    }
    // The lever of the mast says by itself what is heard of it, and only as long as the board is in the picture. Otherwise a line does.
    if (e.type === 'ticks' || e.type === 'springs') {
      expect(e.right.played.filter((s) => s.pan !== undefined), `${e.type} in the picture is heard`).toHaveLength(1);
      expect(e.above.played.filter((s) => s.pan !== undefined), `${e.type} outside of it is not`).toEqual([]);
      expect([e.right, e.above, e.breaker, e.hollow].flatMap((o) => o.marks), e.type).toEqual([]);
      continue;
    }
    if (HARMLESS.includes(e.type)) {
      expect([e.right, e.above, e.breaker, e.hollow].flatMap((o) => [...o.marks, ...o.played]), e.type).toEqual([]);
      continue;
    }
    for (const [name, way] of [['right', [1, 0]], ['above', [0, 1]], ['breaker', [1, 0]], ['hollow', [1, 0]]] as const) {
      const { played, marks } = e[name];
      const where = `${e.type} ${name}`;
      const placed = played.filter((s) => s.pan !== undefined);
      expect(played.length > 0, `${where} is heard`).toBe(!SILENT.includes(e.type));
      expect(placed.length > 0, `${where} has a direction`).toBe(!SILENT.includes(e.type) && !TOLD.includes(e.type));
      expect(marks.length, `${where}: marks`).toBe(placed.length && !AT_HAND.includes(e.type) ? 1 : 0);
      for (const m of marks) expect(m.right * way[0] + m.up * way[1], where).toBeGreaterThan(0.95);
    }
  }
  for (const s of result.sounds) {
    const cue = SOUND_CUES[s.name as keyof typeof SOUND_CUES];
    expect(s.played.map((x) => x.name)).toEqual([s.name]);
    expect(s.marks.map((m) => m.look), s.name).toEqual('mark' in cue ? [cue.mark] : []);
  }
  expect(result.far).toEqual({ played: [], marks: [] });
});

/** With "less flashing" a room comes out of the black more slowly. */
const COMES = { quick: 0.6, slow: 1.6 };
for (const [width, height] of [[915, 412], [568, 260]] as const) {
  for (const set of [{}, { lessShake: true }, { lessFlash: true }]) {
    test.describe('on the island', () => {
      test.use(ON_ISLAND);
      test(`somebody who has only come as far as the box sees every lamp that they hear coming on, at ${width}x${height}${Object.keys(set).map((k) => `, ${k}`).join('')}`, async ({ page }) => {
        await stage(page, width, height);
        const out = await page.evaluate(([set, comes, RIM]) => {
          const { __stage: s, __game: g, __settings: settings } = window;
          settings.set({ left: false, buttons: 'normal', lessFlash: false, lessShake: false, ...set });
          // Which lamps are broken goes by the seed.
          s.fresh().sim.state.seed = 1;
          s.cave('J');
          const { sim, engine } = g;
          const { cave, w } = sim.area;
          const known = sim.state.caves.tidewell!.rooms;
          const past = sim.state.tick - 900;
          sim.state.puzzles.tidewell = { steps: { tideWipe1: past, tideWipe2: past, tideWipe3: past, tideSun: past }, seen: [], idle: 0, day: 0, noted: 0, open: false, by: null };
          const heard: { x: number; y: number; at: number; black: number; bright: number }[] = [];
          const silent: { x: number; y: number; inside: boolean }[] = [];
          const canvas = document.createElement('canvas');
          const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
          /** The brightest that there is around a lamp in the picture, out of 765, or -1 outside of it. */
          const lightAt = ({ x, y }: { x: number; y: number }, rim = 0) => {
            const at = engine.onScreen(x, y, 1.9);
            if (at.x < rim || at.y < rim || at.x > innerWidth - rim || at.y > innerHeight - rim) return -1;
            s.draw(true);
            engine.render(1, 0, null);
            const src = engine.renderer.domElement;
            canvas.width = src.width;
            canvas.height = src.height;
            ctx.drawImage(src, 0, 0);
            s.draw(false);
            const scale = src.width / innerWidth;
            const r = Math.round(14 * scale);
            const { data } = ctx.getImageData(Math.round(at.x * scale) - r, Math.round(at.y * scale) - r, 2 * r, 2 * r);
            let most = 0;
            for (let i = 0; i < data.length; i += 4) most = Math.max(most, data[i]! + data[i + 1]! + data[i + 2]!);
            return most;
          };
          const inner = g as unknown as { playAt(name: string, x: number, y: number, ...more: unknown[]): void };
          const play = inner.playAt.bind(g);
          let calls: { x: number; y: number }[] = [];
          inner.playAt = (name, x, y, ...more) => {
            if (name === 'lampOn') calls.push({ x, y });
            play(name, x, y, ...more);
          };
          // As long as the lever takes, and then until the last one is on.
          const time = (i: number) => i / 30;
          for (let i = 0; i < 11 * 30; i++) {
            calls = [];
            s.play(1, i < 17);
            const events = sim.events.filter((e) => e.type === 'lampOn');
            engine.render(1, 1 / 30, null);
            for (const e of events) {
              if (calls.some((c) => c.x === e.x && c.y === e.y)) heard.push({ x: e.x, y: e.y, at: time(i), black: cave!.rooms[Math.floor(e.y) * w + Math.floor(e.x)]! & known ? -1 : lightAt(e), bright: -2 });
              else silent.push({ x: e.x, y: e.y, inside: lightAt(e, RIM) >= 0 });
            }
            for (const h of heard) if (h.bright === -2 && time(i) >= h.at + comes) h.bright = lightAt(h);
          }
          const marks = document.querySelectorAll('.cues i:not([data-look=thin])').length;
          return { heard, silent, marks, known, after: sim.state.caves.tidewell!.rooms, first: known.toString(2).split('1').length - 1 };
        }, [set, 'lessFlash' in set ? COMES.slow : COMES.quick, 40] as const);
        console.log(JSON.stringify(out));
        // The one at the mouth, and the passage in which the box stands.
        expect(out.first, 'they know two rooms').toBe(2);
        expect(out.after, 'and no more on the map afterwards').toBe(out.known);
        // With the picture drawn back there is more than that.
        expect(out.heard.length).toBeGreaterThanOrEqual('lessShake' in set ? 2 : 5);
        for (const h of out.heard) expect(h.bright, `the lamp at ${h.x}, ${h.y}`).toBeGreaterThan(300);
        // None that could be seen goes on without a sound, but for the very rim of the picture, and those outside have neither a sound nor a mark.
        expect(out.silent.filter((o) => o.inside)).toEqual([]);
        expect(out.marks).toBe(0);
      });
    });
  }
}

test('an animal in the dark or behind a trunk leaves no trace in the picture and costs no draw call, and by day it does', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate(([noon, midnight]) => {
    const { sim, engine } = window.__game;
    const compare = (an: Animal) => {
      window.settle();
      const whole = window.grab();
      const shown = engine.shows(an.id);
      sim.state.animals = [];
      const without = window.grab();
      return { kind: an.kind, shown, ...window.differ(whole.data, without.data), calls: whole.calls - without.calls };
    };
    const kinds = ['crab', 'hare', 'deer', 'boar'] as const;
    const places = [[-6.5, 0.5], [0, 4.7]] as const;
    const all = (seconds: number) => kinds.flatMap((kind) => places.map(([right, up]) => compare(window.beast(seconds, kind, right, up))));
    const a = sim.area;
    const flat = (x: number, y: number) => a.height[Math.floor(y) * a.w + Math.floor(x)];
    const pine = a.nodes.find((n) => n.kind === 'pine' && [-1, 1, 2, 3, 4].every((d) => flat(n.x + d, n.y) === flat(n.x, n.y) && a.nodeAt[Math.floor(n.y) * a.w + Math.floor(n.x + d)]! < 0))!;
    const behind = kinds.map((kind) => {
      const an = window.beast(noon, kind, 1, 0);
      Object.assign(sim.state.player, { x: pine.x - 1, y: pine.y, prevX: pine.x - 1, prevY: pine.y });
      Object.assign(an, { x: pine.x + 3, y: pine.y, prevX: pine.x + 3, prevY: pine.y });
      engine.setSim(sim);
      return compare(an);
    });
    return { night: all(midnight), day: all(noon), behind };
  }, [NOON, MIDNIGHT] as const);
  console.log(JSON.stringify(seen));
  for (const s of [...seen.night, ...seen.behind]) expect(s).toMatchObject({ shown: false, n: 0, most: 0, calls: 0 });
  for (const s of seen.day) {
    expect(s.shown, s.kind).toBe(true);
    expect(s.n, s.kind).toBeGreaterThan(60);
    expect(s.calls, s.kind).toBeGreaterThanOrEqual(1);
  }
});

test('animals at their food in the dark are heard now and then and marked with a paw, and no more than one at a time', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate(([noon, midnight]) => {
    const g = window.__game;
    let now = performance.now();
    performance.now = () => now;
    const live = (seconds: number, kinds: AnimalKind[], side = 1) => {
      const an = window.beast(seconds, kinds[0]!, 6.5, 0);
      // The whole game goes on by itself, with real animals in it.
      g.sim.state.animals = kinds.map((kind, i) => {
        const at = window.spot(side * Math.cos(i * 1.3) * 6.5, Math.sin(i * 1.3) * 5.5);
        return { ...structuredClone(an), id: 950 + i, kind, hp: 60, ...at, prevX: at.x, prevY: at.y, home: at };
      });
      window.__played = [];
      g.mode = 'playing';
      const looks: string[] = [];
      let most = 0;
      let drawn = 0;
      let was: Element | null = null;
      for (let i = 0; i < 20 * 30; i++) {
        now += 33;
        window.__frames(1);
        const marks = [...document.querySelectorAll<HTMLElement>('.cues i')];
        most = Math.max(most, marks.length);
        if (marks.length && marks.at(-1) !== was) looks.push((was = marks.at(-1)!) && marks.at(-1)!.dataset.look!);
        drawn += g.sim.state.animals.filter((o) => g.engine.shows(o.id)).length;
      }
      g.mode = 'held';
      return { looks, most, drawn, played: window.__played.map((s) => s.name) };
    };
    return { night: live(midnight, ['deer', 'hare', 'deer', 'crab']), boar: live(midnight, ['boar']), day: live(noon, ['deer'], -1) };
  }, [NOON, MIDNIGHT] as const);
  console.log(JSON.stringify(seen));
  expect(seen.night.drawn).toBe(0);
  expect(seen.night.looks.length).toBeGreaterThanOrEqual(3);
  expect(seen.night.looks.length).toBeLessThanOrEqual(7);
  expect(new Set(seen.night.looks)).toEqual(new Set(['beast']));
  expect(seen.night.most).toBe(1);
  expect(seen.night.played.filter((n) => n === 'forage')).toHaveLength(seen.night.looks.length);
  // One that hurts looks different before it has done anything.
  expect(seen.boar.looks.length).toBeGreaterThan(1);
  expect(new Set(seen.boar.looks)).toEqual(new Set(['alarm']));
  // Who can be seen needs no mark.
  expect(seen.day.drawn).toBeGreaterThan(500);
  expect(seen.day.looks).toEqual([]);
});

test('a boar warns by its posture, a sound, and a mark or the button to dodge, all in the same moment', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate(([noon, midnight]) => {
    const g = window.__game;
    let now = performance.now();
    performance.now = () => now;
    const meet = (seconds: number) => {
      const an = window.beast(seconds, 'boar', 4.9, 0, { hp: 60, mode: 'alert' });
      window.__played = [];
      g.mode = 'playing';
      const film: { mode: string; t: number; sound: boolean; mark: boolean; shown: boolean; lit: boolean }[] = [];
      for (let i = 0; i < 90 && an.mode !== 'charge'; i++) {
        now += 33;
        window.__frames(1);
        film.push({
          mode: an.mode, t: an.t, sound: window.__played.some((s) => s.name === 'snort'), mark: document.querySelector('.cues i[data-look=threat]') !== null, shown: g.engine.shows(an.id),
          lit: document.querySelector('[data-b=dodge]')!.classList.contains('now'),
        });
      }
      g.mode = 'held';
      return film.filter((f) => f.mode === 'strike');
    };
    return { day: meet(noon), night: meet(midnight) };
  }, [NOON, MIDNIGHT] as const);
  console.log(JSON.stringify([seen.day[0], seen.day.at(-1), seen.night[0], seen.night.at(-1)]));
  for (const film of [seen.day, seen.night]) {
    expect(film.length).toBeGreaterThan(20);
    expect(film.every((f) => f.sound)).toBe(true);
    // Before it runs the button calls for a dodge, whenever it can be seen.
    expect(film.at(-1)!.lit).toBe(film.at(-1)!.shown);
    expect(film[0]!.lit).toBe(false);
  }
  expect(seen.day.every((f) => f.shown && !f.mark)).toBe(true);
  expect(seen.night.every((f) => !f.shown && f.mark)).toBe(true);
});

test('an animal that has seen somebody says nothing, except a boar, and running from the player sounds different from running from a Kept', async ({ page }) => {
  await hold(page, false);
  const heard = await page.evaluate((midnight) => {
    const listen = (event: object) => {
      window.scene(midnight, []);
      window.__played = [];
      window.react({ id: 950, ...window.spot(7, 0), ...event });
      return `${window.__played.map((s) => s.name).join()} ${document.querySelector<HTMLElement>('.cues i')?.dataset.look ?? 'none'}`;
    };
    const kinds = ['crab', 'hare', 'deer', 'boar'] as const;
    return {
      alert: kinds.map((kind) => listen({ type: 'animalAlert', kind, why: 'player' })),
      bolt: (['player', 'noise', 'kept'] as const).map((why) => kinds.map((kind) => listen({ type: 'animalBolt', kind, why }))),
      stop: (['player', null, 'wall'] as const).map((at) => listen({ type: 'animalStop', at })),
    };
  }, MIDNIGHT);
  const four = (s: string) => [s, s, s, s];
  expect(heard).toEqual({ alert: [' none', ' none', ' none', 'grunt alarm'], bolt: [four('patter beast'), four('patter beast'), four('alarm alarm')], stop: [' none', ' none', 'thud call'] });
});

test('a Kept that is hidden close by is marked too, and one that is seen is not', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate((noon) => {
    const { sim } = window.__game;
    const a = sim.area;
    const p = sim.state.player;
    window.scene(noon, [{ right: 1, up: 0 }]);
    const flat = (x: number, y: number) => a.height[Math.floor(y) * a.w + Math.floor(x)];
    const pine = a.nodes.find((n) => n.kind === 'pine' && [-1, 1, 2].every((d) => flat(n.x + d, n.y) === flat(n.x, n.y) && a.nodeAt[Math.floor(n.y) * a.w + Math.floor(n.x + d)]! < 0))!;
    const k = sim.state.kept[0]!;
    // At 2.4 m to the side it touches the branches of another tree, and still stands in plain view.
    return [0, 2.4].map((aside) => {
      document.querySelectorAll('.cues i').forEach((el) => el.remove());
      Object.assign(p, { x: pine.x - 1, y: pine.y + aside, prevX: pine.x - 1, prevY: pine.y + aside });
      Object.assign(k, { x: pine.x + 1.6, y: pine.y + aside, prevX: pine.x + 1.6, prevY: pine.y + aside });
      window.settle();
      window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
      return document.querySelectorAll('.cues i').length;
    });
  }, NOON);
  expect(seen).toEqual([1, 0]);
});

/** Places in the wood by day where the player has a clear view of a Kept, but trees stand between it and the camera. */
const COVERED: Place[] = [
  [26.485, 26.449, 23.707, 27.433, 0], [39.114, 32.241, 34.553, 32.67, 0], [35.952, 26.745, 36.184, 23.66, 0], [40.622, 23.245, 41.885, 21.533, 0],
  [38.964, 21.837, 41.9, 23.056, 1], [16.064, 32.926, 16.278, 36.895, 1], [19.795, 46.641, 23.2, 45.727, 2], [38.217, 22.092, 40.207, 20.772, 2],
];
/** Here it is the ground itself, a step above the Kept. */
const BURIED: Place = [35, 8.98, 33.4, 7.564, 3];
/** And places where a tree takes away a part of it at most. */
const PLAIN: Place[] = [
  [20.969, 42.054, 18.206, 41.748, 0], [39.151, 33.008, 36.019, 36.86, 0], [44.315, 34.939, 44.815, 30.988, 1], [15.134, 31.649, 13.189, 31.23, 1],
  [33.75, 23.967, 36.959, 27.788, 2], [25.588, 9.297, 27.533, 10.616, 3],
];

test('a Kept close by that a tree or a slope covers from the camera is marked as if it were hidden', async ({ page }) => {
  await hold(page);
  const look = (places: Place[]) => page.evaluate((places) => places.map((place) => {
    const { engine } = window.__game;
    const k = window.wood(place);
    const e = engine as unknown as Inside;
    const pixels = window.pixelsOf(k.id);
    window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
    return { where: place.join(', '), dist: engine.bearing(k.x, k.y).dist, shown: e.shows(k.id), pixels, marks: document.querySelectorAll('.cues i').length };
  }), places);
  for (const s of await look([...COVERED, BURIED])) {
    // The player's own eyes are on it: this is only about the camera.
    expect(s.shown, s.where).toBe(true);
    expect(s.dist, s.where).toBeLessThan(5);
    expect(s.pixels, s.where).toBeLessThan(100);
    expect(s.marks, s.where).toBe(1);
  }
  for (const s of await look(PLAIN)) {
    expect(s.pixels, s.where).toBeGreaterThan(1000);
    expect(s.marks, s.where).toBe(0);
  }
});

test('walls, gates and roofs hide a Kept behind them, and cover one on lower ground from the camera', async ({ page }) => {
  await hold(page);
  /** Rows on a step in the ground, between a Kept at its foot and the camera. The player sees it from the side. */
  const steps: { place: Place; pieces: Piece[] }[] = [
    { place: [35.522, 14.884, 38.418, 18.429, 3], pieces: [['wall', 36, 18], ['wall', 36, 19], ['wall', 37, 19], ['wall', 37, 20]] },
    { place: [29.324, 17.55, 30.557, 20.234, 1], pieces: [['gate', 30, 18, 2], ['gate', 31, 18], ['gate', 31, 19, 3], ['gate', 32, 19, 2]] },
    { place: [23.041, 24.714, 25.015, 20.89, 2], pieces: [['stoneWall', 23, 19], ['stoneWall', 23, 20], ['stoneWall', 24, 18], ['stoneWall', 24, 19], ['stoneWall', 25, 19]] },
    { place: [20.609, 23.628, 23.296, 21.373, 1], pieces: [['shelter', 23, 19, 2]] },
  ];
  const seen = await page.evaluate((steps) => {
    const { sim, engine } = window.__game;
    const e = engine as unknown as Inside;
    for (const n of sim.area.nodes) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
    const look = (place: Place, pieces: readonly Piece[]) => {
      window.build(pieces);
      const k = window.wood(place);
      const pixels = window.pixelsOf(k.id);
      window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
      return { shown: e.shows(k.id), pixels, marks: document.querySelectorAll('.cues i').length };
    };
    return {
      steps: steps.map(({ place, pieces }) => ({ built: pieces[0]![0], with: look(place, pieces), low: look(place, pieces.map(([, x, y]) => ['campfire', x, y] as const)), without: look(place, []) })),
      // On level ground by day, about 2 m from the player. A workbench or a fire hides nobody.
      between: (['wall', 'stoneWall', 'gate', 'shelter', 'workbench', 'campfire', 'storage', 'collector'] as const).map((kind) => ({
        kind, ...look(kind === 'shelter' ? [20.6, 34, 23.4, 34, 0] : [20.3, 33.5, 22.4, 33.5, 0], [[kind, 21, 33]]),
      })),
    };
  }, steps);
  console.log(JSON.stringify(seen));
  for (const s of seen.steps) {
    // The player's own eyes are on it: this is only about the camera.
    expect(s.with, s.built).toMatchObject({ shown: true, marks: 1 });
    expect(s.with.pixels, s.built).toBeLessThan(100);
    for (const open of [s.low, s.without]) {
      expect(open, s.built).toMatchObject({ shown: true, marks: 0 });
      // The step itself takes away a part.
      expect(open.pixels, s.built).toBeGreaterThan(500);
    }
  }
  for (const s of seen.between) {
    const hidden = ['wall', 'stoneWall', 'gate', 'shelter'].includes(s.kind);
    expect(s, s.kind).toMatchObject({ shown: !hidden, marks: hidden ? 1 : 0 });
    if (hidden) expect(s.pixels, s.kind).toBe(0);
    else expect(s.pixels, s.kind).toBeGreaterThan(1000);
  }
});

test('a wall that is hit is heard and marked in the dark, and splinters fly and the picture shakes only if the wall can be seen', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate(([noon, midnight]) => {
    const { sim, engine } = window.__game;
    const { bits } = (engine as unknown as Inside).particles;
    const { bump } = engine as unknown as { bump: { x: number; y: number } };
    const wreck = (seconds: number, right: number, more: (x: number, y: number) => Piece[] = () => []) => {
      window.scene(seconds, []);
      for (const n of sim.area.nodes) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
      const at = window.spot(right, 0);
      const [x, y] = [Math.floor(at.x), Math.floor(at.y)];
      const [wall] = window.build([['wall', x, y], ...more(x, y)]);
      window.settle();
      return (['pieceHit', 'pieceGone', 'sprung'] as const).map((type) => {
        window.clearMarks();
        window.__played = [];
        bits.length = bump.x = bump.y = 0;
        const e = { type, id: wall!.id, kind: 'wall', x: x + 0.5, y: y + 0.5, dx: 1, dy: 0, damage: 22, broken: true } as SimEvent;
        engine.onEvents([e]);
        window.react(e);
        return { type, heard: window.__played.length, marks: document.querySelectorAll('.cues i').length, splinters: bits.length > 0, jolt: Math.hypot(bump.x, bump.y) > 0.01 };
      });
    };
    return {
      dark: wreck(midnight, 6),
      firelight: wreck(midnight, 6, (x, y) => [['campfire', x, y + 2], ['campfire', x + 2, y], ['campfire', x - 2, y]]),
      day: wreck(noon, 3.5),
      behind: wreck(noon, 5, (x, y) => [[-1, 1], [-1, 0], [0, 1], [-2, 0], [-2, 1], [0, 2], [-1, 2], [-2, -1], [1, 2]].map(([dx, dy]) => ['stoneWall', x + dx!, y + dy!] as const)),
    };
  }, [NOON, MIDNIGHT] as const);
  console.log(JSON.stringify(seen));
  for (const s of [...seen.dark, ...seen.behind]) expect(s).toMatchObject({ heard: 1, marks: 1, splinters: false, jolt: false });
  // Some way off it is marked even in plain view, because it matters.
  for (const s of seen.firelight) expect(s).toMatchObject({ heard: 1, marks: 1, splinters: true, jolt: s.type === 'pieceHit' });
  for (const s of seen.day) expect(s).toMatchObject({ heard: 1, marks: 0, splinters: true, jolt: s.type === 'pieceHit' });
});

test('in the running game a Breaker that goes for a wall in the dark is heard and marked, and nothing of it is drawn', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate((midnight) => {
    const g = window.__game;
    const { sim, engine } = g;
    let now = performance.now();
    performance.now = () => now;
    window.scene(midnight, [{ right: 7.5, up: 0, type: 'breaker', mode: 'wreck' }]);
    for (const n of sim.area.nodes) sim.nodeChange(sim.area.id, n.tile).back = 1e9;
    const k = sim.state.kept[0]!;
    const at = window.spot(6, 0);
    const [wall] = window.build([['wall', Math.floor(at.x), Math.floor(at.y)]]);
    Object.assign(wall!, { hp: 160 });
    k.prey = wall!.id;
    window.settle();
    window.__played = [];
    window.clearMarks();
    g.mode = 'playing';
    const looks = new Set<string>();
    let drawn = 0;
    let splinters = 0;
    for (let i = 0; i < 30 * 12 && wall!.hp > 110; i++) {
      now += 34;
      window.__frames(1, 34);
      document.querySelectorAll<HTMLElement>('.cues i').forEach((el) => looks.add(el.dataset.look!));
      if ((engine as unknown as Inside).kept.get(k.id)!.drawn) drawn++;
      splinters += (engine as unknown as Inside).particles.bits.length;
    }
    g.mode = 'held';
    return { hp: wall!.hp, heard: [...new Set(window.__played.map((s) => s.name))], looks: [...looks], drawn, splinters };
  }, MIDNIGHT);
  console.log(JSON.stringify(seen));
  expect(seen.hp).toBeLessThanOrEqual(110);
  expect(seen.heard).toEqual(expect.arrayContaining(['heave', 'thud', 'slam']));
  expect(seen.looks).toEqual(expect.arrayContaining(['threat']));
  expect(seen).toMatchObject({ drawn: 0, splinters: 0 });
});

test('whatever a covered Kept does is marked, and what the player does is not', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate(([places, events]) => places.flatMap((place) => {
    const k = window.wood(place);
    return events.map((e) => {
      window.clearMarks();
      window.__played = [];
      window.react({ ...e, x: k.x, y: k.y });
      return { type: e.type, placed: window.__played.some((s) => s.pan !== undefined), marks: document.querySelectorAll('.cues i').length };
    });
  }), [COVERED.slice(0, 2), Object.values(EVENTS)] as const);
  for (const s of seen) expect(s.marks, s.type).toBe(s.placed && !OWN_EVENTS.has(s.type) ? 1 : 0);
  expect(seen.filter((s) => s.marks).map((s) => s.type)).toEqual(expect.arrayContaining(['keptCharge', 'keptHit', 'keptStrike', 'keptDrag', 'keptWindup', 'keptSpot', 'keptBreak']));
});

test('trees open in front of a Kept that was hit, so that its health bar never hangs over a tree alone', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate((places) => places.map((place) => {
    const { engine } = window.__game;
    const k = window.wood(place);
    const pixels = () => window.pixelsOf(k.id);
    const hit = { type: 'keptHit' as const, id: k.id, x: k.x, y: k.y, dx: 0, dy: 0, damage: 1, dead: false };
    engine.onEvents([hit]);
    window.react(hit);
    for (let i = 0; i < 6; i++) engine.render(1, 0.1, null);
    const after = { pixels: pixels(), covered: (engine as unknown as Inside).covered(k.x, k.y) };
    (window.__game as unknown as Private).showFoe(0);
    const bar = !document.querySelector<HTMLElement>('.foe')!.hidden;
    window.settle();
    window.settle();
    return { after, bar, later: pixels() };
  }), COVERED.slice(0, 3));
  for (const s of seen) {
    expect(s.bar).toBe(true);
    expect(s.after.pixels).toBeGreaterThan(1000);
    expect(s.after.covered).toBe(false);
    expect(s.later).toBeLessThan(100);
  }
});

test.describe('on the island', () => {
  test.use(ON_ISLAND);

  /** Behind the gauge house, the wheelhouse of the wreck, the stone pipes, the roots of the fallen giant and the chimney of the cabin. */
  const BEHIND: Place[] = [[160, 120.5, 162.5, 123, 0], [120.5, 182.5, 120.5, 179, 2], [101.5, 43, 104, 45.5, 0], [51, 117.5, 53.5, 119.5, 0], [103, 122, 105.5, 124.5, 0]];

  test('a landmark that covers a Kept gives it a mark, and opens when it is hit', async ({ page }) => {
    await hold(page);
    const seen = await page.evaluate((places) => places.map((place) => {
      const { engine } = window.__game;
      const g = window.__game as unknown as Private;
      const inner = engine as unknown as Inside;
      const bar = () => {
        g.showFoe(0);
        return !document.querySelector<HTMLElement>('.foe')!.hidden;
      };
      const look = (place: Place) => {
        const k = window.wood(place);
        g.foe.left = 0;
        // The ground around it comes one piece a frame.
        for (let i = 0; i < 6; i++) window.settle();
        return { k, shown: inner.shows(k.id), pixels: window.pixelsOf(k.id), covered: inner.covered(k.x, k.y), bar: bar() };
      };
      const marks = () => document.querySelectorAll('.cues i').length;
      const { k, ...before } = look(place);
      window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
      const marked = marks();
      window.clearMarks();
      const hit = { type: 'keptHit' as const, id: k.id, x: k.x, y: k.y, dx: 0, dy: 0, damage: 1, dead: false };
      engine.onEvents([hit]);
      window.react(hit);
      for (let i = 0; i < 6; i++) engine.render(1, 0.1, null);
      const open = { pixels: window.pixelsOf(k.id), covered: inner.covered(k.x, k.y), bar: bar() };
      // From the other side of the map there is nothing in the way.
      const [px, py, kx, ky, turn] = place;
      const { k: other, ...across } = look([px, py, kx, ky, (turn + 2) % 4]);
      window.react({ type: 'keptCharge', id: other.id, x: other.x, y: other.y });
      return { where: place.join(', '), before, marked, open, across, acrossMarked: marks() };
    }), BEHIND);
    console.log(seen.map((s) => `${s.where}: ${s.before.pixels} pixels, ${s.open.pixels} when hit, ${s.across.pixels} from the other side`).join('\n'));
    for (const s of seen) {
      // The player's own eyes are on it, over or past the landmark.
      expect(s.before, s.where).toMatchObject({ shown: true, covered: true, bar: false });
      expect(s.marked, s.where).toBe(1);
      expect(s.open, s.where).toMatchObject({ covered: false, bar: true });
      expect(s.open.pixels, s.where).toBeGreaterThan(Math.max(1000, s.before.pixels * 2.5));
      expect(s.across, s.where).toMatchObject({ shown: true, covered: false });
      expect(s.across.pixels, s.where).toBeGreaterThan(1000);
      expect(s.acrossMarked, s.where).toBe(0);
    }
  });

  test('a landmark hides a Kept from the player, whatever the camera sees, and its openings do not', async ({ page }) => {
    await hold(page);
    const seen = await page.evaluate((places) => places.map((place) => {
      const k = window.wood(place);
      window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
      return { shown: (window.__game.engine as unknown as Inside).shows(k.id), marks: document.querySelectorAll('.cues i').length };
      // Behind the chimney, through the door and over the wall of the cabin, across the glasshouse, and between the halves of the wreck
    }), [[106.5, 123.5, 106.5, 127, 2], [106.5, 132.5, 106.5, 128.5, 0], [106.5, 128, 101.5, 128, 0], [50, 34.5, 50, 40.8, 2], [123.5, 174.5, 123.5, 178.5, 0]] as Place[]);
    expect(seen).toEqual([{ shown: false, marks: 1 }, { shown: true, marks: 0 }, { shown: true, marks: 0 }, { shown: false, marks: 1 }, { shown: true, marks: 0 }]);
  });
});

test('a Kept that is hit behind a cliff gets a mark, and no health bar over the bare rock', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate((places) => places.map((place) => {
    const g = window.__game;
    const k = window.wood(place);
    const hit = { type: 'keptHit' as const, id: k.id, x: k.x, y: k.y, dx: 0, dy: 0, damage: 1, dead: false };
    g.engine.onEvents([hit]);
    window.react(hit);
    for (let i = 0; i < 6; i++) g.engine.render(1, 0.1, null);
    (g as unknown as Private).showFoe(0);
    return { shown: g.engine.shows(k.id), marks: document.querySelectorAll('.cues i').length, bar: !document.querySelector<HTMLElement>('.foe')!.hidden };
  }), [BURIED, PLAIN[0]!]);
  expect(seen).toEqual([{ shown: true, marks: 1, bar: false }, { shown: true, marks: 0, bar: true }]);
});

test('in the running game a hidden Kept is heard and marked and stirs the leaves, and one in the light only stirs them', async ({ page }) => {
  await hold(page, false);
  const [hidden, lit] = await page.evaluate((midnight) => {
    const g = window.__game;
    const { sim, engine } = g;
    let now = performance.now();
    performance.now = () => now;
    const fern = sim.area.nodes.find((n) => n.kind === 'fern' && n.x > 12 && n.y > 12 && n.x < sim.area.w - 12 && n.y < sim.area.h - 12)!;
    return [6.5, 2].map((away) => {
      window.scene(midnight, [{ right: 1, up: 0 }]);
      const k = sim.state.kept[0]!;
      const stand = (b: object, x: number, y: number) => Object.assign(b, { x, y, prevX: x, prevY: y });
      stand(k, fern.x + 0.3, fern.y - 1.5);
      engine.setSim(sim);
      // Only the way that it goes is given, or it might go round the plant. The loop, the signs, the sounds and the marks are the game's own.
      sim.step = (input) => {
        sim.state.kept = [];
        Object.getPrototypeOf(sim).step.call(sim, input);
        stand(sim.state.player, fern.x - away, fern.y);
        sim.state.kept = [Object.assign(k, { prevX: k.x, prevY: k.y, y: k.y + 0.05 })];
      };
      window.settle();
      window.__played = [];
      window.clearMarks();
      const lean = () => (engine as unknown as Inside).props.byTile.get(fern.tile)!.m[6]!;
      const rest = lean();
      let sway = 0;
      let marks = 0;
      g.mode = 'playing';
      for (let i = 0; i < 60; i++) {
        now += 34;
        window.__frames(1, 34);
        sway = Math.max(sway, Math.abs(lean() - rest));
        marks = Math.max(marks, document.querySelectorAll('.cues i[data-look=sign]').length);
      }
      g.mode = 'held';
      delete (sim as { step?: unknown }).step;
      return { sounds: window.__played.filter((s) => ['tread', 'brush', 'murmur'].includes(s.name)), marks, sway };
    });
  }, MIDNIGHT);
  console.log(JSON.stringify([hidden, lit]));
  expect(hidden!.sounds.length).toBeGreaterThan(0);
  expect(hidden!.sounds.every((s) => s.pan !== undefined)).toBe(true);
  expect(hidden!.marks).toBe(1);
  expect(lit!).toMatchObject({ sounds: [], marks: 0 });
  for (const s of [hidden!, lit!]) expect(s.sway).toBeGreaterThan(0.05);
});

test('no dust, sparks or splinters fly where something happens that cannot be seen', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate(([midnight, events]) => [6.5, 3].map((right) => events.map((e) => {
    const { engine } = window.__game;
    const { bits } = (engine as unknown as Inside).particles;
    // Only the Breaker hits the ground.
    window.scene(midnight, [{ right, up: 0, type: 'breaker' }]);
    bits.length = 0;
    engine.onEvents([{ ...e, ...window.spot(right, 0) } as SimEvent]);
    return { type: e.type, bits: bits.length };
  })), [MIDNIGHT, Object.values(EVENTS).filter((e) => 'id' in e && !OWN_EVENTS.has(e.type))] as const);
  const [hidden, lit] = seen;
  for (const e of hidden!) expect(e.bits, e.type).toBe(0);
  expect(lit!.filter((e) => e.bits).map((e) => e.type)).toEqual(['pieceHit', 'pieceGives', 'pieceGone', 'sprung', 'keptHit', 'keptStrike', 'keptCall', 'wardenStep', 'wardenStrike', 'wardenCrash', 'keptDrag', 'stolen']);
});

test('a mark keeps pointing at the same place when the camera turns', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate((midnight) => {
    const g = window.__game;
    return [1, -1].flatMap((by) => [[9, 0], [3, 8]].map(([right, up]) => {
      window.scene(midnight, [{ right: right!, up: up! }]);
      const k = g.sim.state.kept[0]!;
      window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
      (g as unknown as Private).controls.onRotate(by as 1 | -1);
      g.hud.update(g.sim, null, 0);
      const b = g.engine.bearing(k.x, k.y);
      const turn = Number.parseFloat(document.querySelector<HTMLElement>('.cues i')!.style.getPropertyValue('--turn'));
      return { turn, wanted: Math.atan2(-b.up * 0.62, b.right) };
    }));
  }, MIDNIGHT);
  for (const s of seen) expect(Math.cos(s.turn - s.wanted)).toBeGreaterThan(0.999);
});

for (const lefty of [false, true]) {
  test(`marks keep clear of the controls, messages and notch of a small phone, ${lefty ? 'left' : 'right'}-handed`, async ({ page }) => {
    const inset = { left: 47, right: 47, top: 0, bottom: 21 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await page.setViewportSize({ width: 740, height: 360 });
    await hold(page, false);
    const found = await page.evaluate(([lefty, looks, inset]) => {
      const g = window.__game;
      const { hud, sim } = g;
      hud.root.classList.toggle('lefty', lefty);
      sim.state.player.pack.push({ item: 'berries', n: 9 });
      const problems: string[] = [];
      let least = 999;
      let n = 0;
      // The longest that a player gets to read, of which three do not fit.
      const tell = ['Thirsty: stamina returns slowly', 'Your torch burned out. Next one lit', 'Cold: you are slower. A torch or fire helps'];
      for (const [needs, messages, wide] of [[100, 0, false], [0, 0, false], [100, 2, false], [0, 3, false], [100, 1, true], [100, 2, true], [0, 3, true]] as const) {
        // Some phones have a wider font than this machine, and so has the machine that runs CI.
        document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
        sim.state.player.needs = { thirst: needs, warmth: needs, hunger: needs };
        hud.update(sim, null, 0);
        for (const look of looks) {
          for (let i = 0; i < 48; i++) {
            const turn = (i / 48) * Math.PI * 2;
            document.querySelector('.toasts')!.replaceChildren();
            window.clearMarks();
            // Half of the messages come after the mark, which then has to make room.
            if (i % 2) for (let k = 0; k < messages; k++) hud.toast(tell[k]!);
            hud.cue(Math.cos(turn), Math.sin(turn), look);
            if (!(i % 2)) for (let k = 0; k < messages; k++) hud.toast(tell[k]!);
            // The mark finds its place in the first frame, while the message still slides in. It has to be right for the time after that.
            const seek = (ms: number) => document.getAnimations().forEach((a) => {
              a.pause();
              a.currentTime = ms;
            });
            seek(0);
            hud.update(sim, null, 0);
            seek(500);
            const mark = document.querySelector('.cues i')!;
            const box = mark.getBoundingClientRect();
            // The drop that is drawn: a circle, and a point in the direction of the sound.
            const [cx, cy, half] = [box.left + box.width / 2, box.top + box.height / 2, (mark as HTMLElement).offsetWidth / 2];
            const angle = Number.parseFloat((mark as HTMLElement).style.getPropertyValue('--turn'));
            const [px, py] = [cx + Math.cos(angle) * half * Math.SQRT2, cy + Math.sin(angle) * half * Math.SQRT2];
            const r = { left: Math.min(cx - half, px), right: Math.max(cx + half, px), top: Math.min(cy - half, py), bottom: Math.max(cy + half, py) };
            const where = `${look} at ${Math.round((turn * 180) / Math.PI)} degrees, needs ${needs}, ${messages} messages${wide ? ' in a wide font' : ''}`;
            n++;
            if (r.left < inset.left || r.top < inset.top || r.right > innerWidth - inset.right || r.bottom > innerHeight - inset.bottom) problems.push(`${where} leaves the safe area`);
            const right = Math.atan2(-Math.sin(turn) * 0.62, Math.cos(turn));
            if (Math.abs(Math.sin(angle - right)) > 0.01 || Math.cos(angle - right) < 0) problems.push(`${where} is turned the wrong way`);
            // The player's own figure.
            if (r.left < innerWidth / 2 + 14 && r.right > innerWidth / 2 - 14 && r.top < innerHeight / 2 + 20 && r.bottom > innerHeight / 2 - 46) problems.push(`${where} covers the player`);
            for (const el of document.querySelectorAll('.bar, .clock, .need, .toast, .btn, .btn b, .stick.hint')) {
              const b = el.getBoundingClientRect();
              if (b.width && r.left < b.right && b.left < r.right && r.top < b.bottom && b.top < r.bottom) problems.push(`${where} covers ${el.className || el.outerHTML}`);
            }
            const [dx, dy] = [cx - innerWidth / 2, cy - innerHeight / 2];
            least = Math.min(least, Math.hypot(dx, dy));
            const off = Math.abs(Math.atan2(dx * -Math.sin(turn) * 0.62 - dy * Math.cos(turn), dx * Math.cos(turn) + dy * -Math.sin(turn) * 0.62));
            // Long messages can reach down to the player's head, so that no mark fits in between. Then it goes past them, and still points the right way.
            const low = Math.max(0, ...[...document.querySelectorAll('.toast')].map((el) => el.getBoundingClientRect().bottom));
            const fits = low + half * (1 + Math.SQRT2) + 6 < innerHeight / 2 - 46;
            if (off > (fits ? 0.05 : 1.15)) problems.push(`${where} points ${off.toFixed(2)} radians off`);
          }
        }
      }
      return { problems, least, n };
    }, [lefty, Object.keys(MARKS) as (keyof typeof MARKS)[], inset] as const);
    expect(found.n).toBe(7 * Object.keys(MARKS).length * 48);
    expect(found.problems).toEqual([]);
    console.log(`nearest mark ${found.least.toFixed(0)} px from the middle`);
  });
}

for (const lefty of [false, true]) {
  test(`the name of a place, the marks and the beacon's glow do not get in each other's way, ${lefty ? 'left' : 'right'}-handed`, async ({ page }) => {
    const inset = { left: 47, right: 47, top: 0, bottom: 21 };
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
    await page.setViewportSize({ width: 740, height: 360 });
    await hold(page, false);
    const names = [...Object.values(PLACES).map((p) => ['Found', p.name] as const), ...Object.values(REGIONS).map((r) => ['', r.name] as const)];
    const found = await page.evaluate(([lefty, looks, inset, names]) => {
      const g = window.__game;
      const { hud, sim } = g;
      const { banner } = g as unknown as { banner: { root: HTMLElement; next: object[]; update(s: object, dt: number): boolean; clear(): void } };
      hud.root.classList.toggle('lefty', lefty);
      sim.state.player.pack.push({ item: 'berries', n: 9 });
      const problems: string[] = [];
      const meets = (a: { left: number; right: number; top: number; bottom: number }, b: DOMRect) => b.width > 0 && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
      const say = (note: string, name: string) => {
        banner.clear();
        banner.next = [{ note, name, here: () => true }];
        return banner.update(sim, 0);
      };
      let most = 0;
      for (const wide of [false, true]) {
        document.body.style.cssText = wide ? 'letter-spacing: 0.12em; font-family: "DejaVu Sans"' : '';
        let tallest: readonly [string, string] = names[0]!;
        let height = 0;
        for (const [note, name] of names) {
          say(note, name);
          const box = banner.root.getBoundingClientRect();
          if (box.height > height) [height, tallest] = [box.height, [note, name]];
          if (box.bottom > innerHeight - inset.bottom || box.top < innerHeight / 2 + 24) problems.push(`${name} is from ${box.top} to ${box.bottom}`);
          for (const el of document.querySelectorAll('.bar, .clock, .need, .btn, .stick.hint')) if (meets(box, el.getBoundingClientRect())) problems.push(`${name} covers ${el.className}`);
        }
        for (const look of looks) for (let i = 0; i < 48; i++) {
          const turn = (i / 48) * Math.PI * 2;
          banner.clear();
          window.clearMarks();
          const point = () => hud.cue(Math.cos(turn), Math.sin(turn), look);
          // Half of the names come up after the mark, which then has to make room.
          if (i % 2) point();
          // As the game does it in every frame.
          if (say(tallest[0], tallest[1])) hud.marks.stale = true;
          if (!(i % 2)) point();
          hud.update(sim, null, 0);
          const mark = document.querySelector<HTMLElement>('.cues i')!;
          for (const a of mark.getAnimations()) {
            a.pause();
            a.currentTime = 500;
          }
          const box = mark.getBoundingClientRect();
          const [cx, cy, half] = [box.left + box.width / 2, box.top + box.height / 2, mark.offsetWidth / 2];
          const angle = Number.parseFloat(mark.style.getPropertyValue('--turn'));
          const [px, py] = [cx + Math.cos(angle) * half * Math.SQRT2, cy + Math.sin(angle) * half * Math.SQRT2];
          const drop = { left: Math.min(cx - half, px), right: Math.max(cx + half, px), top: Math.min(cy - half, py), bottom: Math.max(cy + half, py) };
          for (const el of document.querySelectorAll('.bar, .clock, .need, .banner, .btn, .stick.hint')) if (meets(drop, el.getBoundingClientRect())) problems.push(`${look} at ${Math.round((turn * 180) / Math.PI)} degrees covers ${el.className}`);
          if (drop.left < inset.left || drop.top < inset.top || drop.right > innerWidth - inset.right || drop.bottom > innerHeight - inset.bottom) problems.push(`${look} at ${Math.round((turn * 180) / Math.PI)} degrees leaves the safe area`);
          const [dx, dy] = [cx - innerWidth / 2, cy - innerHeight / 2];
          most = Math.max(most, Math.abs(Math.atan2(dx * Math.sin(angle) - dy * Math.cos(angle), dx * Math.cos(angle) + dy * Math.sin(angle))));
        }
      }
      // The glow is behind all of it.
      const glow = document.querySelector('.beacon')!;
      const behind = ['.cues', '.banner', '.bar', '.btn', '.toasts'].every((q) => glow.compareDocumentPosition(document.querySelector(q)!) & Node.DOCUMENT_POSITION_FOLLOWING);
      return { problems, most, behind };
    }, [lefty, Object.keys(MARKS) as (keyof typeof MARKS)[], inset, names] as const);
    expect(found.problems).toEqual([]);
    expect(found.behind).toBe(true);
    // One that points down goes beside the name.
    expect(found.most).toBeLessThan(1.31);
    console.log(`farthest aside ${found.most.toFixed(2)} radians`);
  });
}

test('marks make room for the name of a place in the very frame in which it appears, and none ends up on top of another', async ({ page }) => {
  const inset = { left: 47, right: 47, top: 0, bottom: 21 };
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: inset });
  await page.setViewportSize({ width: 740, height: 360 });
  await hold(page, false);
  const longest = [...Object.values(PLACES).map((p) => p.name), ...Object.values(REGIONS).map((r) => r.name)].reduce((a, b) => (b.length > a.length ? b : a));
  const found = await page.evaluate(([name, looks]) => {
    const g = window.__game;
    const { hud, sim } = g;
    const { banner } = g as unknown as { banner: { root: HTMLElement; next: object[]; clear(): void } };
    const now = performance.now();
    performance.now = () => now;
    // Nothing else may move while the game goes through its frames.
    sim.step = () => {};
    sim.events = [];
    g.mode = 'playing';
    const circles = () => [...document.querySelectorAll<HTMLElement>('.cues i')].map((el) => {
      for (const a of el.getAnimations()) {
        a.pause();
        a.currentTime = 500;
      }
      const b = el.getBoundingClientRect();
      return { look: el.dataset.look!, x: b.left + b.width / 2, y: b.top + b.height / 2, r: el.offsetWidth / 2 };
    });
    const meets = (c: { x: number; y: number; r: number }, b: DOMRect) => c.x + c.r > b.left && c.x - c.r < b.right && c.y + c.r > b.top && c.y - c.r < b.bottom;
    const problems: string[] = [];
    let moved = 0;
    let joined = 0;
    let n = 0;
    for (const lefty of [false, true]) {
      hud.root.classList.toggle('lefty', lefty);
      for (let i = 0; i < looks.length * 60; i++) {
        banner.clear();
        window.clearMarks();
        window.__frames(1);
        // Three at a time, somewhere at the bottom of the screen, where the name goes. The first of them is the oldest.
        const marks = [0, 1, 2].map((k) => ({ turn: -Math.PI / 2 + Math.sin(i * 12.9 + k * 78.2) * 1.1, look: looks[(i + k * (1 + (i % 4))) % looks.length]! }));
        for (const m of marks) hud.cue(Math.cos(m.turn), Math.sin(m.turn), m.look);
        const before = circles();
        banner.next = [{ note: 'Found', name, here: () => true }];
        window.__frames(1);
        const box = banner.root.getBoundingClientRect();
        const after = circles();
        const where = `${lefty ? 'left' : 'right'}-handed, ${marks.map((m) => `${m.look} at ${Math.round((m.turn * 180) / Math.PI)}`).join(', ')}`;
        n++;
        if (!box.height) problems.push(`${where}: no name`);
        if (before.some((c) => meets(c, box))) moved++;
        if (after.length < before.length) joined++;
        if (after.some((c) => meets(c, box))) problems.push(`${where}: under the name`);
        if (after.some((a, k) => after.some((b, j) => j > k && Math.hypot(a.x - b.x, a.y - b.y) < a.r + b.r - 0.5))) problems.push(`${where}: on top of each other`);
        // The most urgent of them is never the one that goes.
        const most = (all: { look: string }[]) => Math.max(...all.map((c) => ['bird', 'beast', 'beacon voice thin', 'sign', 'alarm', 'call', 'threat'].findIndex((l) => l.split(' ').includes(c.look))));
        if (most(after) < most(before)) problems.push(`${where}: lost the most urgent one`);
      }
    }
    return { problems, moved, joined, n };
  }, [longest, Object.keys(MARKS) as (keyof typeof MARKS)[]] as const);
  console.log(`${found.n} names, of which ${found.moved} came down on a mark and ${found.joined} brought two of them together`);
  expect(found.problems).toEqual([]);
  expect(found.moved).toBeGreaterThan(100);
  expect(found.joined).toBeGreaterThan(20);
});

test('marks make room at once for a joystick, a health bar or a low need that comes after them', async ({ page }) => {
  await page.setViewportSize({ width: 740, height: 360 });
  await hold(page, false);
  const found = await page.evaluate(() => {
    const { hud, sim } = window.__game;
    const { needs } = sim.state.player;
    const full = { ...needs, thirst: 100, warmth: 100, hunger: 100 };
    const after: Record<string, (x: number, y: number) => void> = {
      '.stick': (x, y) => {
        Object.assign(hud.stick.style, { left: `${x}px`, top: `${y}px` });
        hud.stick.classList.add('on');
      },
      '.foe': (x, y) => hud.showFoe({ x, y }, 1),
      '.need': () => (sim.state.player.needs = { ...needs, thirst: 0, warmth: 0, hunger: 0 }),
    };
    return Object.entries(after).map(([thing, come]) => {
      let under = 0;
      let moved = 0;
      for (let i = 0; i < 48; i++) {
        const turn = (i / 48) * Math.PI * 2;
        window.clearMarks();
        hud.stick.classList.remove('on', 'hint');
        hud.showFoe(null, 0);
        sim.state.player.needs = full;
        hud.update(sim, null, 0);
        hud.cue(Math.cos(turn), Math.sin(turn), 'threat');
        const mark = document.querySelector<HTMLElement>('.cues i')!;
        for (const a of mark.getAnimations()) {
          a.pause();
          a.currentTime = 500;
        }
        const middle = () => {
          const b = mark.getBoundingClientRect();
          return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
        };
        const before = middle();
        come(before.x, before.y);
        hud.update(sim, null, 0);
        const m = middle();
        const r = mark.offsetWidth / 2;
        if (Math.hypot(m.x - before.x, m.y - before.y) > 1) moved++;
        if ([...document.querySelectorAll(thing)].some((el) => {
          const b = el.getBoundingClientRect();
          return b.width && m.x + r > b.left && m.x - r < b.right && m.y + r > b.top && m.y - r < b.bottom;
        })) under++;
      }
      return { thing, under, moved };
    });
  });
  for (const f of found) {
    expect(f.moved, f.thing).toBeGreaterThan(f.thing === '.need' ? 0 : 40);
    expect(f.under, f.thing).toBe(0);
  }
});

test('with a whole raid in the dark the screen stays clear enough, and everyone is still heard', async ({ page }) => {
  await hold(page, false);
  const seen = await page.evaluate((midnight) => {
    const g = window.__game;
    const inner = g as unknown as Private;
    let now = performance.now();
    performance.now = () => now;
    window.scene(midnight, Array.from({ length: 7 }, (_, i) => ({ right: Math.cos(i) * 6.5, up: Math.sin(i) * 6.5, mode: 'circle' as const })));
    window.__played = [];
    const counts: number[] = [];
    let overlaps = 0;
    for (let tick = 0; tick < 20 * 30; tick++) {
      now += 1000 / 30;
      g.sim.state.kept.forEach((k, i) => {
        const at = window.spot(Math.cos(i * 0.9 + tick / 90) * 6.5, Math.sin(i * 0.9 + tick / 90) * 6.5);
        Object.assign(k, { prevX: k.x, prevY: k.y, ...at });
        // Each of them charges now and then.
        if ((tick + i * 40) % 280 === 0) window.react({ type: 'keptCharge', id: k.id, x: k.x, y: k.y });
      });
      const s = inner.signs.step(g.sim, inner.brush);
      if (s) inner.playAt(s.sound, s.x, s.y);
      g.hud.update(g.sim, null, 1 / 30);
      const marks = [...document.querySelectorAll<HTMLElement>('.cues i')].map((el) => ({ x: Number.parseFloat(el.style.left), y: Number.parseFloat(el.style.top), r: el.offsetWidth / 2 }));
      counts.push(marks.length);
      marks.forEach((a, i) => marks.slice(i + 1).forEach((b) => Math.hypot(a.x - b.x, a.y - b.y) < (a.r + b.r) * 0.9 && overlaps++));
    }
    return { most: Math.max(...counts), mean: counts.reduce((a, b) => a + b, 0) / counts.length, overlaps, played: window.__played.length };
  }, MIDNIGHT);
  console.log(JSON.stringify(seen));
  expect(seen.played).toBeGreaterThan(30);
  expect(seen.mean).toBeGreaterThan(1);
  expect(seen.mean).toBeLessThan(3);
  expect(seen.most).toBeLessThanOrEqual(MOST_MARKS);
  expect(seen.overlaps).toBe(0);
});

test('one that comes for the player out of the dark shows as a shape for a moment, but not through a tree', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate((midnight) => {
    const { sim, engine } = window.__game;
    window.scene(midnight, [{ right: -6.5, up: 0.5 }]);
    const k = sim.state.kept[0]!;
    /** What of the picture is this Kept, at this very moment. */
    const traces = () => {
      const whole = window.grab();
      const { group } = (engine as unknown as Inside).kept.get(k.id)!;
      group.visible = false;
      const without = window.grab();
      group.visible = true;
      return window.differ(whole.data, without.data);
    };
    const tell = (type: 'keptSpot' | 'keptCharge') => engine.onEvents([{ type, id: k.id, x: k.x, y: k.y }]);
    tell('keptSpot');
    const film = Array.from({ length: 24 }, (_, i) => {
      engine.render(1, 1 / 30, null);
      return { t: (i + 1) / 30, ...traces() };
    });
    // A charge has a sound and a mark, but no shape.
    tell('keptCharge');
    engine.render(1, 0.2, null);
    const charge = traces();
    // Now with a trunk in the way.
    const p = sim.state.player;
    const [x, y] = [(k.x + p.x) / 2, (k.y + p.y) / 2];
    const tile = Math.floor(y) * sim.area.w + Math.floor(x);
    const nodeOn = sim.nodeOn.bind(sim);
    sim.nodeOn = (area, t) => (t === tile ? { tile, kind: 'pine', x, y, vary: 0.5 } : nodeOn(area, t));
    tell('keptSpot');
    engine.render(1, 0.2, null);
    return { film, charge, covered: traces() };
  }, MIDNIGHT);
  const shown = seen.film.filter((f) => f.n > 0);
  console.log(`a shape for ${shown.at(-1)!.t.toFixed(2)} s, ${Math.max(...shown.map((f) => f.n))} pixels, ${Math.max(...shown.map((f) => f.most))} apart from the dark`);
  expect(shown.at(-1)!.t).toBeGreaterThan(0.5);
  expect(shown.at(-1)!.t).toBeLessThan(0.7);
  expect(Math.max(...shown.map((f) => f.n))).toBeGreaterThan(300);
  // Enough to notice on a dark screen, far from as bright as someone in the light.
  expect(Math.max(...shown.map((f) => f.most))).toBeGreaterThan(50);
  expect(Math.max(...shown.map((f) => f.most))).toBeLessThan(200);
  for (const s of [seen.charge, seen.covered]) expect(s.n).toBe(0);
});

test('without the marks for the Kept there is no shape either of one that comes out of the dark', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate(([midnight, all]) => all.map((d) => {
    const { sim, engine } = window.__game;
    window.scene(midnight, [{ right: -6.5, up: 0.5 }]);
    sim.state.difficulty = d;
    const k = sim.state.kept[0]!;
    engine.onEvents([{ type: 'keptSpot', id: k.id, x: k.x, y: k.y }]);
    engine.render(1, 0.2, null);
    const whole = window.grab();
    const { group } = (engine as unknown as Inside).kept.get(k.id)!;
    group.visible = false;
    const { n } = window.differ(whole.data, window.grab().data);
    group.visible = true;
    return n;
  }), [MIDNIGHT, DIFFICULTIES] as const);
  expect(DIFFICULTIES.filter((_, i) => seen[i]! > 0)).toEqual(DIFFICULTIES.filter((d) => SHOWN.kept[d]));
});

test('the earth that a boar throws up in the dark is seen on every difficulty before it is there', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate(([midnight, all]) => all.map((d) => {
    const { sim, engine } = window.__game;
    const bits = (engine as unknown as Inside).particles;
    const run = (mode: Animal['mode'], seconds: number) => {
      window.beast(midnight, 'boar', -7, 0.5, { mode, t: 0.1, until: 9 });
      sim.state.difficulty = d;
      let most = 0;
      for (let i = 0; i < seconds * 30; i++) {
        engine.render(1, 1 / 30, null);
        most = Math.max(most, bits.bits.length);
      }
      return most;
    };
    return { calm: run('feed', 1.5), dark: run('strike', 0.3) };
  }), [MIDNIGHT, DIFFICULTIES] as const);
  for (const [i, d] of DIFFICULTIES.entries()) {
    expect(seen[i]!.calm, d).toBe(0);
    expect(seen[i]!.dark, d).toBeGreaterThan(3);
  }
});

test('fog closes in the day without costing more: stand-in for the weather of #27', async ({ page }) => {
  await hold(page);
  const seen = await page.evaluate((noon) => {
    const { sim, engine } = window.__game;
    window.scene(noon, [{ right: 10, up: 0 }, { right: -10, up: 0 }]);
    const clear = window.grab();
    const shown = () => sim.state.kept.map((k) => (engine as unknown as Inside).shows(k.id));
    const before = shown();
    sim.clearFor = 11;
    window.settle();
    const thin = shown();
    sim.clearFor = 7;
    window.settle();
    const fog = window.grab();
    const thick = shown();
    // The corner of the picture is nothing but fog.
    const grey = [...fog.data.slice(0, 3)];
    sim.clearFor = 26;
    return { before, thin, thick, calls: fog.calls - clear.calls, changed: window.differ(fog.data, clear.data).n / (fog.data.length / 4), spread: Math.max(...grey) - Math.min(...grey) };
  }, NOON);
  expect(seen.before).toEqual([true, true]);
  expect(seen.thin).toEqual([true, true]);
  expect(seen.thick).toEqual([false, false]);
  expect(seen.calls).toBeLessThan(0);
  expect(seen.changed).toBeGreaterThan(0.3);
  expect(seen.spread).toBeLessThan(30);
});

for (const calm of [false, true]) {
  test(`leaves move where somebody goes through them, and come to rest${calm ? ', only once with reduced motion' : ''}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: calm ? 'reduce' : 'no-preference' });
    await hold(page);
    const seen = await page.evaluate((noon) => {
      const { sim, engine } = window.__game;
      const inner = window.__game as unknown as Private;
      const fern = sim.area.nodes.find((n) => n.kind === 'fern' && n.x > 12 && n.y > 12 && n.x < sim.area.w - 12 && n.y < sim.area.h - 12)!;
      window.scene(noon, [{ right: 1, up: 0 }]);
      Object.assign(sim.state.player, { x: fern.x - 2, y: fern.y, prevX: fern.x - 2, prevY: fern.y });
      const k = sim.state.kept[0]!;
      const put = (y: number) => Object.assign(k, { prevX: k.x, prevY: k.y, x: fern.x + 0.3, y });
      put(fern.y - 2);
      put(fern.y - 2);
      window.settle();
      // How far the top of it is pushed along the way that the Kept goes.
      const bent = () => (engine as unknown as Inside).props.byTile.get(fern.tile)!.m[6]!;
      const lean: number[] = [];
      for (let i = 1; i <= 90; i++) {
        put(fern.y - 2 + i / 15);
        inner.signs.step(sim, inner.brush);
        engine.render(1, 1 / 30, null);
        lean.push(bent());
      }
      return lean;
    }, NOON);
    const rest = seen[0]!;
    const off = seen.map((v) => v - rest);
    const turns = off.filter((v) => Math.abs(v) > 0.005).filter((v, i, a) => i > 0 && v * a[i - 1]! < 0).length;
    expect(Math.max(...off.map(Math.abs))).toBeGreaterThan(0.05);
    expect(off.at(-1)).toBeCloseTo(0, 5);
    if (calm) expect(turns).toBe(0);
    else expect(turns).toBeGreaterThan(1);
  });
}
