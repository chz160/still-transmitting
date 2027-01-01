import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Bank, CLIP_NAMES, secondsOf } from '../../src/audio/clips.ts';
import { loudness, Mixer, silence } from '../../src/audio/mixer.ts';
import { Sound } from '../../src/audio/sound.ts';
import { lengthOf } from '../../src/audio/voice.ts';
import { STAGES, type Stage } from '../../src/data/attention.ts';
import { SOUND_CUES, type SoundName } from '../../src/data/cues.ts';
import { FIGURE_SECONDS, type Figure } from '../../src/data/music.ts';
import { BEDS, BED_NAMES, BEDS_KEPT, DUCK, DULLED, ECHO, FEET_UNDER, FOLLOW, VOICES, VOLUME, type Bed } from '../../src/data/sounds.ts';
import { keepVolumes, readVolumes } from '../../src/platform/volumes.ts';
import { FakeContext, fullBank } from '../helpers/fakeAudio.ts';

const FRAME = 1 / 30;
const all = { effects: 10, music: 10, ambience: 10 };
const none = { effects: 0, music: 0, ambience: 0 };

/** A mixer on a device that runs. */
function mixer() {
  const ctx = new FakeContext();
  ctx.become('running');
  const mix = new Mixer(ctx as unknown as BaseAudioContext, fullBank() as unknown as Bank, undefined, () => 0.5);
  return { ctx, mix, fixed: ctx.nodes.size };
}

describe('the sounds of surroundings that are kept', () => {
  beforeEach(() => {
    class Offline extends FakeContext {
      constructor(_channels: number, private length: number, rate: number) {
        super();
        this.sampleRate = rate;
      }
      startRendering = async () => this.createBuffer(1, this.length, this.sampleRate);
    }
    vi.stubGlobal('OfflineAudioContext', Offline);
    vi.stubGlobal('AudioBuffer', class {
      numberOfChannels = 1;
      constructor(readonly o: { length: number }) {}
      get length() {
        return this.o.length;
      }
      copyToChannel() {}
    });
  });
  afterEach(() => void vi.unstubAllGlobals());

  const kept = (bank: Bank) => [...bank.beds.keys()].reduce((n, name) => n + BEDS[name].seconds, 0);
  /** Asks for one as the mixer does, and waits until it is there. */
  const hear = async (bank: Bank, name: Bed): Promise<void> => {
    bank.heard.add(name);
    for (let i = 0; i < 100 && !bank.bed(name); i++) await new Promise((done) => setTimeout(done));
    expect([...bank.beds.keys()], name).toContain(name);
  };

  it('are never more than there is room for, and those go first that have not been heard for the longest', async () => {
    expect(BED_NAMES.reduce((n, name) => n + BEDS[name].seconds, 0), 'all of them would be too many').toBeGreaterThan(BEDS_KEPT);
    const bank = new Bank();
    for (let round = 0; round < 2; round++) for (const name of BED_NAMES) {
      await hear(bank, name);
      bank.rest(name);
      expect(kept(bank), name).toBeLessThanOrEqual(BEDS_KEPT);
      expect([...bank.beds.keys()].at(-1)).toBe(name);
    }
    // The last ones that were heard are those that are still there.
    const left = [...bank.beds.keys()];
    expect(left).toEqual(BED_NAMES.slice(-left.length));
  });

  it('do not break off while they are heard, whatever else is asked for', async () => {
    const bank = new Bank();
    await hear(bank, 'sea');
    for (const name of BED_NAMES.filter((n) => n !== 'sea')) {
      await hear(bank, name);
      bank.rest(name);
      expect([...bank.beds.keys()], name).toContain('sea');
      expect(kept(bank), name).toBeLessThanOrEqual(BEDS_KEPT);
    }
  });
});

describe('the mixer', () => {
  it('has as many nodes after a raid as before it, and never more than a phone can carry', () => {
    const { ctx, mix, fixed } = mixer();
    const beds = silence();
    const names = Object.keys(SOUND_CUES) as SoundName[];
    beds.sea.gain = beds.fire.gain = beds.breeze.gain = 1;
    let most = 0;
    for (let i = 0; i < 30 * 60; i++) {
      beds.sea.pan = Math.sin(i / 40);
      for (let k = 0; k < 3; k++) mix.play(names[(i * 3 + k) % names.length]!, { gain: 0.1 + ((i * 7 + k) % 10) / 11, as: k ? ['with/steel', 'on/gear'] : undefined, dull: k === 2 });
      if (i % 20 === 0) mix.note('warm', i % 12, 0.5, 0);
      mix.step(beds, FRAME);
      ctx.pass(FRAME);
      most = Math.max(most, ctx.nodes.size - fixed);
      expect(mix.counts.effects).toBeLessThanOrEqual(VOICES.effects);
      expect(mix.counts.music).toBeLessThanOrEqual(VOICES.music);
    }
    expect(mix.counts.beds).toBe(3);
    // Two sources, a gain and a panner for each, for some a filter, those that are just being faded out, and three beds.
    expect(most).toBeLessThan((VOICES.effects + VOICES.music) * 4 * 2);
    for (let i = 0; i < 30 * 10; i++) {
      mix.step(silence(), FRAME);
      ctx.pass(FRAME);
    }
    expect(mix.counts).toEqual({ effects: 0, music: 0, beds: 0 });
    expect(ctx.sources.size).toBe(0);
    expect(ctx.nodes.size).toBe(fixed);
  });

  it('plays what comes out of the fog dull, softer and from the middle, whatever it is told about the side, and lets the rest step back for it', () => {
    const heard = (o: object) => {
      const { ctx, mix, fixed } = mixer();
      mix.play('forage', { gain: 0.8, pan: 0.7, ...o });
      const [gain, ...rest] = [...ctx.nodes].slice(fixed).filter((n) => ['gain', 'filter', 'panner'].includes(n.kind));
      return { gain: gain!.gain.value, kinds: rest.map((n) => n.kind).sort(), pan: rest.find((n) => n.kind === 'panner')!.pan.value };
    };
    expect(heard({})).toMatchObject({ gain: 0.8, kinds: ['panner'], pan: 0.7 });
    expect(heard({ dull: true })).toMatchObject({ gain: 0.8 * DULLED.gain, kinds: ['filter', 'panner'], pan: 0 });
    const stepsBack = (o: object) => {
      const { ctx, mix } = mixer();
      mix.play('forage', o);
      return [...ctx.nodes].some((n) => n.kind === 'gain' && n.gain.value === DUCK.ambience);
    };
    expect([stepsBack({}), stepsBack({ dull: true }), stepsBack({ dull: true, own: true })]).toEqual([false, true, false]);
  });

  it('lets a blow that is coming through when there is no room, and none of the small ones', () => {
    const { ctx, mix } = mixer();
    const names = (Object.keys(SOUND_CUES) as SoundName[]).filter((n) => ((c) => 'mark' in c && c.mark === 'call')(SOUND_CUES[n])).slice(0, VOICES.effects);
    for (const n of names) mix.play(n);
    expect(mix.counts.effects).toBe(VOICES.effects);
    const before = ctx.begun;
    mix.play('chirp');
    mix.play('step', { own: true });
    expect(ctx.begun).toBe(before);
    mix.play('windup', { gain: 0.3 });
    expect(ctx.begun).toBe(before + 1);
    expect(mix.counts.effects).toBe(VOICES.effects);
  });

  it('keeps a bed going while it moves, and makes no nodes for that', () => {
    const { ctx, mix } = mixer();
    const beds = silence();
    beds.fire.gain = 1;
    for (let i = 0; i < 10; i++) mix.step(beds, FOLLOW.every);
    const [began, nodes] = [ctx.begun, ctx.nodes.size];
    for (let i = 0; i < 600; i++) {
      beds.fire.pan = Math.sin(i / 9);
      beds.fire.gain = 0.5 + 0.4 * Math.cos(i / 11);
      mix.step(beds, FRAME);
      ctx.pass(FRAME);
    }
    expect([ctx.begun, ctx.nodes.size]).toEqual([began, nodes]);
  });

  it('lets music and surroundings step back for a cue of others, but not for what the player does or for a bird', () => {
    const { ctx, mix } = mixer();
    const levels = () => [...ctx.nodes].filter((n) => n.kind === 'gain' && n.gain.targets).map((n) => n.gain.value);
    mix.play('chop', { own: true });
    mix.play('chirp');
    expect(levels()).toEqual([]);
    // Nor for one that the player has turned off.
    mix.setVolumes({ ...all, effects: 0 });
    mix.play('tread');
    expect(levels()).not.toContain(DUCK.music);
    mix.setVolumes(all);
    for (const n of ctx.nodes) n.gain.targets = 0;
    mix.play('tread');
    expect(levels()).toEqual([DUCK.music, DUCK.ambience]);
    // It comes back once the cue is over, and not before.
    const wait = secondsOf('tread') + DUCK.after;
    ctx.pass(wait - 0.1);
    mix.step(silence(), FRAME);
    expect(levels()).toEqual([DUCK.music, DUCK.ambience]);
    ctx.pass(0.2);
    mix.step(silence(), FRAME);
    expect(levels()).toEqual([1, 1]);
  });
});

it.each(['hum', 'warn'] as const)('music and surroundings step back for the %s as well, which has no mark, and no work of the player cuts it off', (name) => {
  const { ctx, mix } = mixer();
  mix.play(name, { gain: 0.3 });
  expect([...ctx.nodes].filter((n) => n.kind === 'gain' && n.gain.targets).map((n) => n.gain.value)).toEqual([DUCK.music, DUCK.ambience]);
  const own = (Object.keys(SOUND_CUES) as SoundName[]).filter((n) => n !== name).slice(0, VOICES.effects + 5);
  const [first] = [...ctx.sources];
  for (const n of own) mix.play(n, { own: true });
  expect(mix.counts.effects).toBe(VOICES.effects);
  expect(first!.end).toBe(0.5);
});

it('plays what is struck with what in the place of the plain sound', () => {
  const ctx = new FakeContext();
  const asked: string[] = [];
  const bank = fullBank();
  bank.clips.get = ((n: string) => (asked.push(n), { buffer: { duration: 4 }, from: 0, seconds: 0.5 })) as typeof bank.clips.get;
  const mix = new Mixer(ctx as unknown as BaseAudioContext, bank as unknown as Bank);
  mix.play('chop');
  mix.play('chop', { as: ['with/steel', 'on/rock'] });
  expect(asked).toEqual(['chop', 'with/steel', 'on/rock']);
});

it('lets the steps of the player go by the volume of the effects, and only under ground makes them quieter', () => {
  const { ctx, mix } = mixer();
  /** How loud it is played, and the volume that it goes through. */
  const last = (play: () => void) => {
    // What came before is over, so nothing has to give way.
    ctx.pass(5);
    play();
    const out = [...ctx.sources].at(-1)!.to[0]!;
    return { gain: out.gain.value, volume: out.to[0]!.to[0]! };
  };
  const step = () => last(() => mix.play('step', { as: ['step/cave'], own: true }));
  const other = () => last(() => mix.play('mine', { as: ['with/stone'], own: true }));
  expect(step().volume.gain.value).toBe(loudness(VOLUME.first.effects));
  mix.setVolumes({ ...all, effects: 5 });
  expect(step().volume).not.toBe(other().volume);
  expect(step().volume.gain.value).toBe(loudness(5));
  expect(other().volume.gain.value).toBe(loudness(5));
  expect([step().gain, other().gain]).toEqual([1, 1]);
  mix.setUnder(true);
  expect([step().gain, other().gain]).toEqual([FEET_UNDER['step/cave'], 1]);
  mix.setUnder(false);
  expect(step().gain).toBe(1);
});

it('lets no walk push out a run that sounds in the same water under ground, though both are played quieter there', () => {
  const { ctx, mix } = mixer();
  const splash = (gain: number) => mix.play('splash', { as: ['step/water'], own: true, gain });
  mix.setUnder(true);
  for (let i = 0; i < VOICES.alike; i++) splash(1);
  const before = ctx.begun;
  splash(0.65);
  expect(ctx.begun).toBe(before);
  splash(1);
  expect(ctx.begun).toBe(before + 1);
});

describe('sound on a phone', () => {
  beforeEach(() => {
    FakeContext.made.length = 0;
    FakeContext.refuse = false;
    vi.stubGlobal('AudioContext', FakeContext);
  });
  afterEach(() => vi.unstubAllGlobals());

  function start() {
    const sound = new Sound();
    Object.assign(sound, { bank: fullBank() });
    const ctx = () => FakeContext.made.at(-1)!;
    /** Frames of the game, with the sound's own clock beside them. */
    const pass = (seconds: number, quiet = 1) => {
      for (let t = 0; t < seconds; t += FRAME) {
        FakeContext.made.at(-1)?.pass(FRAME);
        sound.step(silence(), quiet, FRAME);
      }
    };
    return { sound, ctx, pass };
  }

  it('is not there before a tap, and nothing waits for one', () => {
    const { sound, ctx, pass } = start();
    for (let i = 0; i < 50; i++) sound.play('step');
    sound.note('warm', 0, 1, 0);
    pass(1);
    expect(FakeContext.made).toHaveLength(0);
    sound.unlock();
    expect(ctx().state).toBe('running');
    expect(ctx().begun).toBe(0);
    sound.play('step');
    expect(ctx().begun).toBe(1);
  });

  it.each(['suspended', 'interrupted'] as const)('drops what happens while the phone has it %s, and goes on with the next tap', (state) => {
    const { sound, ctx, pass } = start();
    sound.unlock();
    // A call: the phone does not give it back however often one asks.
    ctx().held = true;
    ctx().become(state);
    for (let i = 0; i < 40; i++) {
      sound.play('hit');
      sound.note('warm', 0, 1, 0);
      sound.figure('ticks', 1);
    }
    pass(3);
    expect(ctx().begun).toBe(0);
    ctx().held = false;
    sound.unlock();
    expect(ctx().state).toBe('running');
    expect(FakeContext.made).toHaveLength(1);
    pass(1);
    expect(ctx().begun).toBe(0);
    sound.play('hit');
    expect(ctx().begun).toBe(1);
  });

  it('goes on by itself when the phone only says that it is suspended after a call', () => {
    const { sound, ctx } = start();
    sound.unlock();
    ctx().become('interrupted');
    ctx().become('suspended');
    expect(ctx().state).toBe('running');
  });

  it('is off while nobody looks, whatever the phone does, until the player is back', () => {
    const { sound, ctx, pass } = start();
    sound.unlock();
    sound.suspend();
    expect(ctx().state).toBe('suspended');
    ctx().become('interrupted');
    ctx().become('suspended');
    sound.play('hit');
    sound.setVolumes(all);
    pass(1);
    expect([ctx().state, ctx().begun]).toEqual(['suspended', 0]);
    sound.unlock();
    expect(ctx().state).toBe('running');
  });

  it('starts anew after a tap when the old one is closed, or runs and gives nothing', () => {
    const { sound, ctx, pass } = start();
    sound.unlock();
    ctx().become('closed');
    sound.unlock();
    expect(FakeContext.made).toHaveLength(2);
    pass(1);
    ctx().dead = true;
    pass(3);
    sound.play('hit');
    expect(ctx().begun).toBe(0);
    sound.unlock();
    expect(FakeContext.made).toHaveLength(3);
    expect(FakeContext.made[1]!.state).toBe('closed');
    sound.play('hit');
    expect(ctx().begun).toBe(1);
  });

  it('still gives an echo in a cave after it had to start anew', () => {
    const { sound, ctx } = start();
    const echo = () => [...ctx().nodes].filter((n) => n.kind === 'gain' && n.gain.targets).map((n) => n.gain.value);
    sound.unlock();
    sound.setUnder(true);
    ctx().become('closed');
    sound.unlock();
    expect(echo()).toContain(ECHO.send);
    sound.setUnder(false);
    ctx().become('closed');
    sound.unlock();
    expect(echo()).not.toContain(ECHO.send);
  });

  it('lets the phone rest with all volumes at nothing, and on a page that is left open', () => {
    const { sound, ctx, pass } = start();
    sound.setVolumes(none);
    sound.unlock();
    expect(ctx().state).toBe('suspended');
    sound.setVolumes(all);
    expect(ctx().state).toBe('running');
    pass(30);
    expect(ctx().state).toBe('running');
    pass(30, 0);
    expect(ctx().state).toBe('suspended');
    sound.unlock();
    expect(ctx().state).toBe('running');
  });

  it('a browser without sound only has no sound', () => {
    FakeContext.refuse = true;
    const { sound, pass } = start();
    sound.unlock();
    sound.play('hit');
    pass(1);
    expect(sound.log).toEqual(['hit']);
  });
});

describe('volumes', () => {
  let kept: Record<string, string>;
  beforeEach(() => {
    kept = {};
    vi.stubGlobal('localStorage', { getItem: (k: string) => kept[k] ?? null, setItem: (k: string, v: string) => (kept[k] = v) });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('are kept, and damaged ones are as at the first start', () => {
    expect(readVolumes()).toEqual(VOLUME.first);
    keepVolumes({ effects: 3, music: 0, ambience: 10 });
    expect(readVolumes()).toEqual({ effects: 3, music: 0, ambience: 10 });
    const [key] = Object.keys(kept);
    for (const bad of ['', '{', 'null', '[]', '7', '{"effects":-1,"music":99,"ambience":"x"}', '{"effects":2.5}']) {
      kept[key!] = bad;
      expect(readVolumes(), bad).toEqual(VOLUME.first);
    }
    kept[key!] = '{"music":2,"other":5}';
    expect(readVolumes()).toEqual({ ...VOLUME.first, music: 2 });
  });

  it('work without a place to keep them', () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); } });
    expect(() => keepVolumes(VOLUME.first)).not.toThrow();
    expect(readVolumes()).toEqual(VOLUME.first);
  });

  it('go from nothing to all, and each step is louder', () => {
    expect([loudness(0), loudness(VOLUME.most)]).toEqual([0, 1]);
    for (let n = 1; n <= VOLUME.most; n++) expect(loudness(n)).toBeGreaterThan(loudness(n - 1));
  });
});

it('every sound is short enough to be a clip, and the trace on the screen stays as long as its figure', () => {
  for (const n of CLIP_NAMES) expect(secondsOf(n), n).toBeLessThan(6);
  for (const f of Object.keys(FIGURE_SECONDS) as Figure[]) expect(Math.abs(FIGURE_SECONDS[f] - secondsOf(`figure/${f}`)), f).toBeLessThan(0.1);
  expect(lengthOf((v) => v.tone('sine', 1, 1, 0.5, 1, 0.2, 0.1, 0.2))).toBeCloseTo(1.03);
  for (const b of BED_NAMES) expect(BEDS[b].seen.length, b).toBeGreaterThan(5);
  expect(Object.keys(STAGES) satisfies string[] as Stage[]).toHaveLength(4);
});
