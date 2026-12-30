import type { Stage } from '../data/attention.ts';
import { FIRST, MOODS, RADIO, STAGE_SOUNDS, type Figure, type Instrument, type Mood, type Part } from '../data/music.ts';

export interface Players {
  note(plays: Instrument, note: number, gain: number, pan: number): void;
  figure(name: Figure, gain: number): void;
}

/**
 * Decides which notes come when. It knows nothing about sound and goes by the time of the game, so it also runs with the volume at nothing: the trace on the
 * screen shows each figure in the moment in which it is played.
 */
export class Score {
  private mood: Mood | null = null;
  private stage: Stage | null = null;
  /** Seconds until each voice of the mood plays again, then that of the stage. */
  private next: number[] = [];
  private figure = 0;
  /** The stage whose figure was last on and has not ended since, how often it has been played since it began, and seconds since the last figure of any. */
  private of: Stage | null = null;
  private played = 0;
  private quiet = Infinity;
  /** The last note of each, which is not played twice in a row. */
  private was: number[] = [];

  constructor(private random: () => number = Math.random) {}

  /**
   * With `held` the stage has another voice for now, so its figure waits until that is over. With `still` nobody could see the trace, as in the bag: the radio does not go on, and
   * opening the bag does not make it begin anew.
   */
  step(mood: Mood, stage: Stage, dt: number, to: Players, held = false, still = false): void {
    const parts = MOODS[mood];
    const sound = STAGE_SOUNDS[stage];
    const changed = stage !== this.stage;
    if (mood !== this.mood || changed) {
      if (mood !== this.mood || !sound.part) this.next.length = 0;
      this.mood = mood;
      this.stage = stage;
      // One after the other, not all at once.
      for (let i = this.next.length; i <= parts.length; i++) this.next[i] = FIRST.note * (i + 1);
    }
    for (let i = 0; i < parts.length; i++) this.play(i, parts[i]!, sound.mood, dt, to);
    if (sound.part) this.play(parts.length, sound.part, 1, dt, to);
    if (still) return;
    this.quiet += dt;
    if (!sound.figure) {
      // They have lost interest, so the next figure is news again. Under the ground it is only not to be heard.
      if (mood !== 'cave') this.of = null;
      return;
    }
    // Back out of a cave, or the hum is over: at once if it has not been heard for a while, and otherwise when it would have come.
    if (held || changed) this.figure = Math.max(FIRST.figure, RADIO.again[0] - this.quiet);
    if (held) return;
    if (stage !== this.of) {
      this.of = stage;
      this.played = 0;
      this.figure = FIRST.figure;
    }
    if ((this.figure -= dt) > 0) return;
    const [least, most] = RADIO.again;
    this.figure += this.played++ ? least + this.random() * (most - least) : RADIO.soon;
    this.quiet = 0;
    to.figure(sound.figure, sound.gain);
  }

  private play(i: number, p: Part, share: number, dt: number, to: Players): void {
    if ((this.next[i]! -= dt) > 0) return;
    const { random } = this;
    // Counted from when it was due, or the music would be slower the fewer pictures there are.
    this.next[i]! += p.every[0] + random() * (p.every[1] - p.every[0]);
    let k = Math.floor(random() * p.notes.length);
    if (k === this.was[i] && p.notes.length > 1) k = (k + 1) % p.notes.length;
    this.was[i] = k;
    const pan = (random() * 2 - 1) * p.wide;
    const gain = p.gain * share * (0.8 + random() * 0.2);
    to.note(p.plays, p.notes[k]!, gain, pan);
    // The other side answers.
    for (const w of p.with ?? []) to.note(p.plays, p.notes[k]! + w, gain * 0.7, -pan);
  }
}
