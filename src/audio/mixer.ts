import { SOUND_CUES, type SoundName } from '../data/cues.ts';
import type { Figure, Instrument } from '../data/music.ts';
import { CROSS } from '../data/music.ts';
import { BED_NAMES, BEHIND, BUSES, DUCK, DULLED, ECHO, FEET, FEET_UNDER, FOLLOW, LIMIT, OWN_URGENCY, QUIET, URGENCY, VOICES, VOLUME, type Bed, type Bus, type Part } from '../data/sounds.ts';
import { build, secondsOf, type Bank, type ClipName } from './clips.ts';
import { TUNED } from './recipes.ts';
import { noiseFor } from './voice.ts';

/** Quieter than this is not played at all. */
export const AUDIBLE = 0.02;

export interface PlayOptions {
  gain?: number;
  /** −1 left to 1 right. */
  pan?: number;
  /** Pitch multiplier. */
  rate?: number;
  /** Takes the place of the plain sound: what strikes, and what is struck. */
  as?: readonly Part[];
  /** The player does this, so nothing has to step back for it. */
  own?: boolean;
  /** Out of the fog, where nobody can tell what or where it is (`DULLED`). `pan` and the distance do not count then. */
  dull?: boolean;
  /** How far it comes from behind, 0 to 1: the more, the less is left of what is high in it (`BEHIND`). */
  behind?: number;
  /** Seconds until it begins. For strokes that follow each other faster than the game looks. */
  after?: number;
}

/** How loud a bed is and where it comes from. */
export type Levels = Record<Bed, { gain: number; pan: number }>;
export const silence = (): Levels => Object.fromEntries(BED_NAMES.map((b) => [b, { gain: 0, pan: 0 }])) as Levels;

export type Volumes = Record<Bus, number>;
/** The ear hears twice the step as about twice as loud. */
export const loudness = (step: number): number => (step / VOLUME.most) ** 2;

/** Something that is being played. */
interface Playing {
  name: string;
  urgency: number;
  loud: number;
  out: GainNode;
  /** What `out` goes through on its way. */
  through: AudioNode[];
  sources: AudioScheduledSourceNode[];
  left: number;
}

interface Running {
  source: AudioBufferSourceNode;
  out: GainNode;
  pan: StereoPannerNode;
  gain: number;
  side: number;
  /** Seconds that it has not been heard. */
  idle: number;
}

const near = (a: number, b: number) => Math.abs(a - b) < 0.004;

/**
 * Everything between a sound and the speaker: three volumes, room for what matters, the echo under ground, and an end that never clips. It works in an offline
 * context as well, and that is how the tests listen to it. Every node that is not part of the fixed set goes when its sound is over.
 */
export class Mixer {
  private bus: Record<Bus, GainNode>;
  /** In front of the volumes of music and surroundings: what steps back for a cue or for a page. */
  private stepped: { music: GainNode; ambience: GainNode };
  /** The player's own steps, as loud as the other effects, but with less of an echo. */
  private feet: GainNode;
  private echo: GainNode;
  private under = false;
  private hiss: AudioBuffer | null = null;
  private effects: Playing[] = [];
  private music: Playing[] = [];
  private running = new Map<Bed, Running>();
  private volumes: Volumes = { ...VOLUME.first };
  private quiet = 1;
  private ducked = false;
  private duckedUntil = 0;
  private since = 0;

  constructor(private ctx: BaseAudioContext, private bank: Bank, out: AudioNode = ctx.destination, private random: () => number = Math.random) {
    const gain = (value: number, to: AudioNode) => {
      const g = ctx.createGain();
      g.gain.value = value;
      g.connect(to);
      return g;
    };
    const flat = ctx.createWaveShaper();
    // Bends only what the limiter was too slow for, and cannot give more than the ceiling, whatever comes in.
    flat.curve = Float32Array.from({ length: 2049 }, (_, i) => bend(((i / 1024) - 1) * LIMIT.room));
    flat.connect(out);
    const limit = ctx.createDynamicsCompressor();
    for (const k of ['threshold', 'knee', 'ratio', 'attack', 'release'] as const) limit[k].value = LIMIT[k];
    // The limiter makes up for what it takes, always by the same amount. That is taken off again here, together with the room of the curve.
    limit.connect(gain(1 / (makeUp() * LIMIT.room), flat));
    const master = gain(1, limit);
    this.bus = { effects: gain(loudness(this.volumes.effects), master), music: gain(loudness(this.volumes.music), master), ambience: gain(loudness(this.volumes.ambience), master) };
    this.stepped = { music: gain(1, this.bus.music), ambience: gain(1, this.bus.ambience) };
    this.echo = gain(0, master);
    const wait = ctx.createDelay(ECHO.time);
    wait.delayTime.value = ECHO.time;
    const dull = ctx.createBiquadFilter();
    dull.type = 'lowpass';
    dull.frequency.value = ECHO.dull;
    this.bus.effects.connect(wait).connect(dull).connect(this.echo);
    this.feet = gain(this.bus.effects.gain.value, master);
    this.feet.connect(gain(ECHO.feet, wait));
    dull.connect(gain(ECHO.again, wait));
  }

  setVolumes(v: Volumes): void {
    this.volumes = { ...v };
    for (const b of BUSES) this.bus[b].gain.setTargetAtTime(loudness(v[b]), this.ctx.currentTime, 0.03);
    // At once: nobody walks on the page with the volumes, and Chromium lets a gain stand still while nothing goes through it, so a fade would only begin with the next step.
    this.feet.gain.value = loudness(v.effects);
  }

  /** How much is left of music and surroundings: 1 in play, less in the bag, nothing on other pages. */
  setQuiet(level: number): void {
    if (level === this.quiet) return;
    this.quiet = level;
    this.fade(QUIET.fade / 3);
  }

  /** For measuring what is left for a cue: nothing of the effects comes through. */
  mute(): void {
    this.bus.effects.disconnect();
    this.feet.disconnect();
  }

  /** Under ground everything is heard a second time, the player's own steps less than the rest, and the music makes a new start. */
  setUnder(under: boolean): void {
    this.under = under;
    this.echo.gain.setTargetAtTime(under ? ECHO.send : 0, this.ctx.currentTime, CROSS / 3);
    for (const p of [...this.music]) this.stop(p, this.music, CROSS / 3);
  }

  play(name: SoundName, { gain = 1, pan = 0, behind = 0, rate = 1, as, own = false, dull = false, after = 0 }: PlayOptions = {}): void {
    if (dull) [gain, pan] = [gain * DULLED.gain, 0];
    if (gain < AUDIBLE) return;
    const cue = SOUND_CUES[name];
    // Whatever it is, in the fog it is only something: a deer steps no less to the fore than one of the Kept.
    const look = dull ? 'sign' : 'mark' in cue ? cue.mark : 'like' in cue ? cue.like : null;
    // Nor does anything step back for what cannot be heard.
    if (!this.volumes.effects) return;
    if (look && !own && DUCK.for.includes(look)) this.duck(secondsOf(name));
    const urgency = look && !own ? URGENCY[look] : OWN_URGENCY;
    const step = as?.find((p) => FEET.has(p));
    // Before anything has to give way, which goes by how loud each really is.
    if (step && this.under) gain *= FEET_UNDER[step] ?? 1;
    const alike = this.effects.filter((p) => p.name === name);
    if (alike.length >= VOICES.alike && !this.makeRoom(alike, urgency, gain)) return;
    if (this.effects.length >= VOICES.effects && !this.makeRoom(this.effects, urgency, gain)) return;
    this.start(as?.length ? as : [name], name, step ? this.feet : this.bus.effects, this.effects, gain, pan, rate * (1 + (this.random() * 2 - 1) * VOICES.vary), urgency, dull ? DULLED.above : behind > BEHIND.from ? BEHIND.above ** behind * BEHIND.open ** (1 - behind) : 0, after);
  }

  /** `note` counts half tones from the A below middle C. */
  note(plays: Instrument, note: number, gain: number, pan: number): void {
    this.tune(`play/${plays}`, gain, pan, 2 ** ((note - TUNED[plays].note) / 12));
  }

  figure(name: Figure, gain: number): void {
    this.tune(`figure/${name}`, gain, 0, 1);
  }

  private tune(name: ClipName, gain: number, pan: number, rate: number): void {
    // Music that is not made yet is not worth the work of building it on the spot.
    if (!this.volumes.music || !this.quiet || !this.bank.clips.has(name)) return;
    if (this.music.length >= VOICES.music) this.stop(this.music[0]!, this.music, 0.2);
    this.start([name], name, this.stepped.music, this.music, gain, pan, rate, 0);
  }

  /** Whether the least of these gave way. */
  private makeRoom(among: readonly Playing[], urgency: number, loud: number): boolean {
    let least = among[0]!;
    for (const p of among) if (p.urgency < least.urgency || (p.urgency === least.urgency && p.loud < least.loud)) least = p;
    if (least.urgency > urgency || (least.urgency === urgency && least.loud > loud)) return false;
    this.stop(least, this.effects, 0.01);
    return true;
  }

  private start(names: readonly ClipName[], name: string, to: AudioNode, list: Playing[], gain: number, pan: number, rate: number, urgency: number, above = 0, after = 0): void {
    const { ctx } = this;
    const out = ctx.createGain();
    const side = ctx.createStereoPanner();
    out.gain.value = gain;
    side.pan.value = Math.max(-1, Math.min(1, pan));
    const through: AudioNode[] = [side];
    if (above) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = above;
      through.unshift(f);
    }
    through.reduce((from: AudioNode, n) => from.connect(n), out).connect(to);
    const p: Playing = { name, urgency, loud: gain, out, through, sources: [], left: 0 };
    for (const n of names) {
      const clip = this.bank.clips.get(n);
      if (clip) {
        const s = ctx.createBufferSource();
        s.buffer = clip.buffer;
        s.playbackRate.value = rate;
        s.connect(out);
        s.start(after && ctx.currentTime + after, clip.from, clip.seconds);
        p.sources.push(s);
      } else p.sources.push(build(ctx, n, out, (this.hiss ??= noiseFor(ctx)), ctx.currentTime + 0.005 + after, rate).last!);
    }
    p.left = p.sources.length;
    list.push(p);
    for (const s of p.sources) {
      s.onended = () => {
        if (--p.left) return;
        for (const n of [p.out, ...p.through]) n.disconnect();
        const at = list.indexOf(p);
        if (at >= 0) list.splice(at, 1);
      };
    }
  }

  private stop(p: Playing, list: Playing[], soft: number): void {
    list.splice(list.indexOf(p), 1);
    const now = this.ctx.currentTime;
    p.out.gain.setTargetAtTime(0, now, soft);
    for (const s of p.sources) s.stop(now + soft * 7);
  }

  private duck(seconds: number): void {
    this.duckedUntil = Math.max(this.duckedUntil, this.ctx.currentTime + seconds + DUCK.after);
    if (this.ducked) return;
    this.ducked = true;
    this.fade(DUCK.down);
  }

  /** Always from where it is now, so nothing jumps however often this changes its mind. */
  private fade(soft: number): void {
    const now = this.ctx.currentTime;
    this.stepped.music.gain.setTargetAtTime(this.quiet * (this.ducked ? DUCK.music : 1), now, soft);
    this.stepped.ambience.gain.setTargetAtTime(this.quiet * (this.ducked ? DUCK.ambience : 1), now, soft);
  }

  /** With every picture, with what is around the player now. */
  step(levels: Levels, dt: number): void {
    if (this.ducked && this.ctx.currentTime > this.duckedUntil) {
      this.ducked = false;
      this.fade(DUCK.up);
    }
    this.since += dt;
    if (this.since < FOLLOW.every) return;
    const gone = this.since;
    this.since = 0;
    for (const name of BED_NAMES) this.follow(name, levels[name], gone);
  }

  private follow(name: Bed, to: { gain: number; pan: number }, dt: number): void {
    const gain = this.volumes.ambience && this.quiet && to.gain >= AUDIBLE ? to.gain : 0;
    let r = this.running.get(name);
    if (!r) {
      // It is asked for as soon as there is anything of it, so that it is there when it can be heard.
      if (to.gain && this.volumes.ambience) this.bank.heard.add(name);
      else if (this.bank.heard.has(name)) this.bank.rest(name);
      const made = to.gain && this.volumes.ambience ? this.bank.bed(name) : null;
      const buffer = gain ? made : null;
      if (!buffer) return;
      this.running.set(name, (r = this.begin(buffer)));
    }
    const now = this.ctx.currentTime;
    if (!near(r.gain, gain)) r.out.gain.setTargetAtTime((r.gain = gain), now, FOLLOW.soft);
    if (gain && !near(r.side, to.pan)) r.pan.pan.setTargetAtTime((r.side = to.pan), now, FOLLOW.soft);
    r.idle = gain ? 0 : r.idle + dt;
    if (r.idle < FOLLOW.soft * 8) return;
    r.source.stop();
    r.source.disconnect();
    r.out.disconnect();
    r.pan.disconnect();
    this.running.delete(name);
  }

  private begin(buffer: AudioBuffer): Running {
    const { ctx } = this;
    const source = ctx.createBufferSource();
    const out = ctx.createGain();
    const pan = ctx.createStereoPanner();
    source.buffer = buffer;
    source.loop = true;
    out.gain.value = 0;
    source.connect(out).connect(pan).connect(this.stepped.ambience);
    source.start(0, this.random() * buffer.duration);
    return { source, out, pan, gain: 0, side: 0, idle: 0 };
  }

  /** What is being played now. */
  get counts(): { effects: number; music: number; beds: number } {
    return { effects: this.effects.length, music: this.music.length, beds: this.running.size };
  }
}

/** Straight up to 0.7, then round. */
function bend(x: number): number {
  const a = Math.abs(x);
  const [from, to] = [0.7, LIMIT.ceiling];
  return Math.sign(x) * (a < from ? a : from + (to - from) * Math.tanh((a - from) / (to - from)));
}

/** By the WebAudio standard: what a signal at full scale would lose, to the power of 0.6. The knee is small, so the straight line will do. */
function makeUp(): number {
  const loss = LIMIT.threshold * (1 - 1 / LIMIT.ratio);
  return 10 ** ((-loss * 0.6) / 20);
}
