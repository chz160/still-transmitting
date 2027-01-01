/**
 * A sound device without sound, for what a rendering cannot show: a phone that takes the sound away, and how many nodes there are. Time passes only when a test says so.
 */

class Param {
  value = 0;
  targets = 0;
  setValueAtTime() {}
  linearRampToValueAtTime() {}
  exponentialRampToValueAtTime() {}
  setTargetAtTime(v: number) {
    this.value = v;
    this.targets++;
  }
}

class Node {
  to: Node[] = [];
  gain = new Param();
  pan = new Param();
  frequency = new Param();
  Q = new Param();
  delayTime = new Param();
  playbackRate = new Param();
  threshold = new Param();
  knee = new Param();
  ratio = new Param();
  attack = new Param();
  release = new Param();
  constructor(readonly ctx: FakeContext, readonly kind: string) {
    ctx.nodes.add(this);
  }
  connect(to: Node): Node {
    this.to.push(to);
    return to;
  }
  disconnect() {
    this.to = [];
    // Nothing leads from it to the speaker any longer, so the browser can throw it away.
    this.ctx.nodes.delete(this);
  }
}

class Source extends Node {
  onended: (() => void) | null = null;
  buffer: { duration: number } | null = null;
  loop = false;
  end = Infinity;
  started = -1;
  start(at = 0, _from = 0, long = Infinity) {
    this.started = Math.max(at, this.ctx.currentTime);
    if (long < Infinity) this.end = this.started + long;
    this.ctx.sources.add(this);
    this.ctx.begun++;
  }
  stop(at = 0) {
    this.end = Math.min(this.end, Math.max(at, this.ctx.currentTime));
  }
}

export class FakeContext {
  static made: FakeContext[] = [];
  static refuse = false;
  state: 'suspended' | 'running' | 'interrupted' | 'closed' = 'suspended';
  currentTime = 0;
  sampleRate = 48000;
  destination: Node;
  nodes = new Set<Node>();
  sources = new Set<Source>();
  /** Sounds that were ever started. */
  begun = 0;
  /** A dead one says that it runs, and its clock stands still. */
  dead = false;
  /** A call is going on: nothing starts it. */
  held = false;
  onstatechange: (() => void) | null = null;

  constructor() {
    if (FakeContext.refuse) throw new Error('no sound here');
    FakeContext.made.push(this);
    this.destination = new Node(this, 'speaker');
  }
  private set(state: FakeContext['state']) {
    if (this.state === state) return;
    this.state = state;
    this.onstatechange?.();
  }
  async resume() {
    if (this.held) throw new Error('interrupted');
    this.set('running');
  }
  async suspend() {
    this.set('suspended');
  }
  async close() {
    this.set('closed');
  }
  /** What the phone does by itself. */
  become(state: FakeContext['state']) {
    this.set(state);
  }
  pass(seconds: number) {
    if (this.state !== 'running' || this.dead) return;
    this.currentTime += seconds;
    for (const s of [...this.sources]) {
      if (s.end > this.currentTime) continue;
      this.sources.delete(s);
      // The browser drops a source that is over, and what only it led into.
      this.nodes.delete(s);
      s.onended?.();
    }
  }
  createGain = () => {
    const n = new Node(this, 'gain');
    n.gain.value = 1;
    return n;
  };
  createStereoPanner = () => new Node(this, 'panner');
  createBiquadFilter = () => new Node(this, 'filter');
  createWaveShaper = () => new Node(this, 'shaper');
  createDynamicsCompressor = () => new Node(this, 'compressor');
  createDelay = () => new Node(this, 'delay');
  createBufferSource = () => new Source(this, 'buffer');
  createOscillator = () => new Source(this, 'tone');
  createBuffer = (_channels: number, length: number, rate: number) => ({ length, duration: length / rate, getChannelData: () => new Float32Array(length), copyToChannel: () => {} });
}

/** A bank that has everything already. */
export const fullBank = () => {
  const buffer = { duration: 4 };
  return { clips: { size: 1, has: () => true, get: () => ({ buffer, from: 0, seconds: 0.5 }) }, bed: () => buffer, heard: new Set<string>(), rest: () => {}, fill: async () => {} };
};
