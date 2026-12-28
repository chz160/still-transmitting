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
}

interface Inner {
  scape: Scape;
  sound: Pick<Sound, 'bank' | 'play'> & { ctx: AudioContext | null; mixer: { counts: Mixer['counts']; echo: GainNode; stepped: Record<'music' | 'ambience', GainNode> } | null };
  controls: { take(yaw: number): Input };
  playAt(name: string, x: number, y: number): void;
  react(events: Partial<SimEvent>[]): void;
  show(sim: object): void;
}
interface Begun {
  source: AudioNode;
  buffer: AudioBuffer | null;
  from: number;
  out: GainNode;
  gain: number;
  pan: number;
}
export type HeardWindow = Window & TestWindow & { __game: Inner; __audio: Lab; __begun: Begun[]; /** What the test has seen of it already. */ __seen: number; __heard(): Heard[]; __bed(name: Bed): number; __input: Partial<Input> };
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
        const side = to.get(out);
        window.__begun.push({ source: this, buffer: this.buffer, from: a[1] ?? 0, out, gain: out.gain?.value ?? NaN, pan: side instanceof StereoPannerNode ? side.pan.value : NaN });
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
    window.__heard = () => window.__begun.slice(window.__seen).map(({ buffer, from, gain, pan }) => {
      const bed = bedOf(buffer);
      const clip = [...window.__game.sound.bank.clips].find(([, c]) => c.buffer === buffer && Math.abs(c.from - from) < 1e-6)?.[0];
      return { name: bed ? `bed/${bed}` : clip ?? '?', gain, pan };
    });
    // How loud a bed is at this moment. One that has been stopped keeps its last number, but is not heard.
    window.__bed = (name) => window.__begun.filter((b) => bedOf(b.buffer) === name && !over.has(b.source)).at(-1)?.out.gain.value ?? 0;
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
    if (!state) return;
    g.pause();
    g.show(new (g.sim.constructor as new (s: object) => Sim)(state));
    g.play();
  }, state);
}

/** Plays on. The browser's clock has to move as well, because the game takes one that stands still for dead. */
export async function playOn(page: Page, frames: number): Promise<void> {
  await page.evaluate(async (frames) => {
    const ctx = window.__game.sound.ctx!;
    for (let left = frames; left > 0; left -= 20) {
      const t = ctx.currentTime;
      window.__frames(Math.min(20, left));
      while (ctx.currentTime === t) await new Promise((done) => setTimeout(done, 5));
    }
  }, frames);
}

/** What has begun since the last time. */
export const heard = (page: Page): Promise<Heard[]> => page.evaluate(() => {
  const all = window.__heard();
  window.__seen = window.__begun.length;
  return all;
});
