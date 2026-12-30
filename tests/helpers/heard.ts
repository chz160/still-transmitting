import type { Page } from '@playwright/test';
import type { Lab } from '../../src/audio/lab.ts';
import type { Mixer } from '../../src/audio/mixer.ts';
import type { Scape } from '../../src/audio/scape.ts';
import type { Sound } from '../../src/audio/sound.ts';
import type { Bed } from '../../src/data/sounds.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { GameState, Input, SimEvent } from '../../src/sim/types.ts';
import { countGl, holdFrames, type TestWindow } from './page.ts';

/** One sound that the browser was told to begin: which piece of memory, how loud and from which side. */
export interface Heard {
  /** Name of the clip, of the bed with `bed/` in front, or `?` for one that was built on the spot. */
  name: string;
  gain: number;
  pan: number;
  /** Pitch multiplier, with a little chance in it. */
  rate: number;
}

interface Inner {
  scape: Scape;
  sound: Pick<Sound, 'bank' | 'play'> & { ctx: AudioContext | null; mixer: { counts: Mixer['counts']; echo: GainNode; stepped: Record<'music' | 'ambience', GainNode> } | null };
  controls: { take(yaw: number): Input; onRotate(by: 1 | -1): void };
  openBag(): void;
  playAt(name: string, x: number, y: number, gain?: number, rate?: number): void;
  react(events: Partial<SimEvent>[]): void;
  show(sim: object): void;
}
interface Begun {
  source: AudioNode;
  buffer: AudioBuffer | null;
  from: number;
  out: GainNode;
  side: StereoPannerNode | null;
  gain: number;
  pan: number;
  rate: number;
}
export type HeardWindow = Window & TestWindow & { __game: Inner; __audio: Lab; __begun: Begun[]; /** What the test has seen of it already. */ __seen: number; __heard(): Heard[]; __bed(name: Bed): { gain: number; pan: number }; /** Every level that music and surroundings were told to go to, since they came in. */ __told: number[]; __input: Partial<Input> };
declare const window: HeardWindow;

/**
 * Opens the game without drawing and starts it, and writes down everything that reaches the browser's own audio. Nothing of the game is replaced, so this shows whether
 * its parts are joined: an event, the place, the mixer and the clip.
 */
export async function openAndListen(page: Page, state?: GameState): Promise<void> {
  await countGl(page, false);
  await holdFrames(page);
  await page.addInitScript(() => {
    Element.prototype.requestFullscreen = () => Promise.reject(new TypeError('no'));
    const to = new WeakMap<AudioNode, AudioNode>();
    const { connect } = AudioNode.prototype;
    AudioNode.prototype.connect = function (this: AudioNode, ...a: unknown[]) {
      if (a[0] instanceof AudioNode) to.set(this, a[0]);
      return (connect as (...a: unknown[]) => AudioNode).apply(this, a);
    } as typeof connect;
    window.__begun = [];
    window.__seen = 0;
    const { start } = AudioBufferSourceNode.prototype;
    AudioBufferSourceNode.prototype.start = function (...a: [number?, number?, number?]) {
      if (this.context instanceof AudioContext) {
        const out = to.get(this) as GainNode;
        const panner = to.get(out);
        const side = panner instanceof StereoPannerNode ? panner : null;
        window.__begun.push({ source: this, buffer: this.buffer, from: a[1] ?? 0, out, side, gain: out.gain?.value ?? NaN, pan: side?.pan.value ?? NaN, rate: this.playbackRate.value });
      }
      return start.apply(this, a);
    };
    const over = new WeakSet<AudioNode>();
    const { stop } = AudioScheduledSourceNode.prototype;
    AudioScheduledSourceNode.prototype.stop = function (when?: number) {
      over.add(this);
      return stop.call(this, when);
    };
    const bedOf = (b: AudioBuffer | null) => [...window.__game.sound.bank.beds].find(([, o]) => o === b)?.[0];
    window.__heard = () => window.__begun.slice(window.__seen).map(({ buffer, from, gain, pan, rate }) => {
      const bed = bedOf(buffer);
      const clip = [...window.__game.sound.bank.clips].find(([, c]) => c.buffer === buffer && Math.abs(c.from - from) < 1e-6)?.[0];
      return { name: bed ? `bed/${bed}` : clip ?? '?', gain, pan, rate };
    });
    // How loud a bed is at this moment, and on which side. One that has been stopped keeps its last number, but is not heard.
    window.__bed = (name) => {
      const b = window.__begun.filter((b) => bedOf(b.buffer) === name && !over.has(b.source)).at(-1);
      return { gain: b?.out.gain.value ?? 0, pan: b?.side?.pan.value ?? NaN };
    };
    // As told, because the numbers themselves need real time to get there, and may have come back before a slow machine looks.
    window.__told = [];
    const { setTargetAtTime } = AudioParam.prototype;
    AudioParam.prototype.setTargetAtTime = function (to: number, ...a: [number, number]) {
      const m = window.__game.sound.mixer;
      if (m && (this === m.stepped.music.gain || this === m.stepped.ambience.gain)) window.__told.push(to);
      return setTargetAtTime.call(this, to, ...a);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Play', exact: true }).tap();
  await page.evaluate(async (state) => {
    const g = window.__game;
    const until = async (f: () => boolean) => {
      while (!f()) await new Promise((done) => setTimeout(done, 10));
    };
    // From memory only, or what is built on the spot could not be told apart.
    await until(() => g.sound.ctx?.state === 'running' && g.sound.bank.clips.size === window.__audio.names.clips.length);
    window.__input = {};
    const take = g.controls.take.bind(g.controls);
    g.controls.take = (yaw) => ({ ...take(yaw), ...window.__input });
    if (state) {
      g.pause();
      g.show(new (g.sim.constructor as new (s: object) => Sim)(state));
      g.play();
    }
    // The title has been on the screen for a frame, and it is silent there. With this one music and surroundings are told to come in, before anything is counted.
    window.__frames(1, 0);
    window.__told.length = 0;
  }, state);
}

/** Plays on, or lets a page stand open. The browser's clock has to move as well, because the game takes one that stands still for dead. */
export async function playOn(page: Page, frames: number, ms = 33): Promise<void> {
  await page.evaluate(async ([frames, ms]) => {
    const ctx = window.__game.sound.ctx!;
    for (let left = frames; left > 0; left -= 20) {
      const t = ctx.currentTime;
      window.__frames(Math.min(20, left), ms);
      while (ctx.currentTime === t && ctx.state === 'running') await new Promise((done) => setTimeout(done, 5));
    }
  }, [frames, ms] as const);
}

/** What has begun since the last time. */
export const heard = (page: Page): Promise<Heard[]> => page.evaluate(() => {
  const all = window.__heard();
  window.__seen = window.__begun.length;
  return all;
});
