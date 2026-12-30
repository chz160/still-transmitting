/**
 * The Warden and the room that he stands in (GAME_DESIGN section 11). Times are seconds, distances metres, angles radians. His health, his damage and his speed are with those of the others, in
 * `enemies.ts`.
 */

/** Which part of the fight has been reached: 0 as long as nobody has woken him, 4 once he is beaten. */
export type Stage = 0 | 1 | 2 | 3 | 4;
/** `swing` is an arm all along his front, `slam` both of them on the ground, `burst` the root under somebody's feet, `rush` a run in a straight line. */
export type Blow = 'swing' | 'slam' | 'burst' | 'rush';

export const WARDEN = {
  /** Part of his health at which each of the three phases begins, and at which the last one ends. */
  from: [1, 0.65, 0.3, 0] as const,
  /** He gets up when somebody comes this near to where he stands, or strikes him. */
  wakes: 3.6,
  /** How long he takes for that, the first time and any other, and to tear himself loose, and for the lights to fail. Nothing hurts him then, and he hurts nobody. */
  rises: { first: 2.4, again: 1.6, loose: 2.4, dark: 2.8 },
  /** What is left of a blow that hits where the root has grown over him. */
  hide: 0.2,
  /** While he is open every blow does so much, and a part of its own damage on top. A good blade helps, but whoever has only an axe is not stuck here. */
  open: { least: 9, part: 0.4 },
  /** How far the root lets him go from where he stood, as long as he hangs on it. */
  tether: 3,
  /** With nobody in the room for this long he goes back there. */
  lets: 3,
  /** If that takes him longer than this, and nobody sees it, he is there all the same. */
  home: 12,
  /** Parts of his speed: going round on the root, walking after somebody, going back, feeling his way. */
  pace: { tied: 0.5, after: 0.66, back: 0.7, gropes: 0.35 },
  /** He walks up to somebody as near as this, from middle to middle. */
  near: 2,

  /** From one blow to the next, in each phase, and after one that has landed. Whoever stands still and hits gets no opening at all. */
  waits: [[0.8, 1.4], [0.6, 1.1], [0.6, 1.2]] as const,
  again: 0.45,
  /** Chance of the arm rather than the slam for somebody who is near enough for both. */
  prefers: 0.62,
  /** Somebody is near enough for the arm, or for both arms, if they are this far inside of what it reaches. */
  inside: { swing: 0.2, slam: 0.5 },
  /** Once he is loose he runs at whoever is farther off than the second number, and now and then at somebody nearer, but at nobody who is nearer than the first. And after so long without a way to somebody he does what he can from where he is. */
  far: [2.2, 4.3] as const,
  runs: 0.35,
  tires: 2.2,
  /** How long the words about a phase stay, in ms. They say what to do in it. */
  said: 4500,
  /** After so many blows that have only met bark it is said that they have. */
  told: 3,
  /** How fast he turns, and how far he goes from one footfall to the next. */
  turns: 5,
  stride: 1.25,

  /** In the dark he goes by the last sound for so long. Whoever has not been heard for `calm` can walk up to him, and hits him where it counts. He feels whoever stands this near. */
  dark: { minds: 4.5, calm: 1.2, feels: 1.45, /** Where he feels his way to when he hears nothing: so far from the player. */ near: [1.5, 5] as const },
} as const;

/** `windup` is never below 0.45. `aims` is how long of that he still turns after them. `reach` goes to the edge of what is marked on the ground. `recover` is how long he is open after one that missed. */
export const BLOWS = {
  swing: { windup: 0.85, aims: 0.4, reach: 3.2, arc: 2.7, recover: 1.5, damage: 1 },
  slam: { windup: 1.2, aims: 0, reach: 4, arc: Math.PI * 2, recover: 1.9, damage: 1 },
  /** For whoever keeps away while he cannot. The ground opens under them, so they have to walk on. */
  burst: { windup: 1, aims: 0.3, reach: 1.35, arc: Math.PI * 2, recover: 1, damage: 0.7 },
  /** `reach` is half of how wide the way is that he takes, `most` how far it goes. */
  rush: { windup: 1, aims: 0.35, reach: 1.1, arc: 0, recover: 1.35, damage: 1, speed: 9.5, most: 15 },
} as const satisfies Record<Blow, { windup: number; aims: number; reach: number; arc: number; recover: number; damage: number; speed?: number; most?: number }>;

/** The four carrier relays of the room. */
export const RELAY = {
  /** How long he lies in the wires of one that he has run into. */
  crash: 3,
  /** How near he has to be to it when something stops him. */
  within: 0.75,
  /** What it takes to start one again in the dark, and how long it runs then. */
  time: 0.9,
  reach: 1.35,
  runs: 20,
  /** From one that fails to the next, when they all do. The root goes dark at once. */
  fails: 0.5,
} as const;

/** From how near Vale is seen for the first time, which is as soon as one is in the room, and from how near one can talk to her. */
export const VALE = { meets: 12, reach: 1.7 } as const;
