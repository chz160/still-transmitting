import { describe, expect, it } from 'vitest';
import { CLUE_IDS, CLUES } from '../../src/data/clues.ts';
import { BOATS, GOALS_MET, NOW, PEOPLE } from '../../src/data/story.ts';
import { TALK_IDS, TALKS, VALE_KNOWS } from '../../src/data/vale.ts';
import { VALE_MET, valeScene } from '../../src/data/valeScene.ts';
import { WARDEN } from '../../src/data/warden.ts';
import { WARDEN_MET, wardenScene } from '../../src/data/wardenScene.ts';
import type { Scene } from '../../src/data/scenes.ts';
import { keysOf, numberAt, spotAt } from '../../src/render/scenes/track.ts';
import { talkPage } from '../../src/ui/talk.ts';

const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
const pages = TALK_IDS.flatMap((id) => TALKS[id].map((text, i) => [`${id} ${i + 1}`, text] as const));
const all = pages.map(([, text]) => text).join('\n');

describe('what Vale says', () => {
  it.each(pages)('%s: is short enough to be read on a phone in one go', (_, text) => {
    expect(words(text)).toBeLessThanOrEqual(40);
    expect(words(text)).toBeGreaterThanOrEqual(5);
    // Plain words, as everywhere in the game.
    expect(text).not.toMatch(/[—–"]|\.\.\.|!/);
  });

  it('is over after a few taps', () => {
    for (const id of TALK_IDS) expect(TALKS[id].length, id).toBeLessThanOrEqual(4);
  });

  it('names only people who were there, and says of nobody what the notes do not know', () => {
    const known = new Set([...Object.values(PEOPLE).flatMap((p) => p.name.split(' ')), ...Object.values(BOATS).flatMap((b) => b.name.split(' ')), 'I']);
    for (const [where, text] of pages) for (const m of text.matchAll(/(?<=[\p{L},:;] )\p{Lu}\p{L}*/gu)) expect(known.has(m[0]), `${where}: ${m[0]}`).toBe(true);
    // Whoever is named without having been introduced is named in the notes.
    for (const { name } of Object.values(PEOPLE)) if (all.includes(name.split(' ')[0]!)) expect(CLUE_IDS.some((id) => CLUES[id].note.join(' ').includes(name.split(' ')[0]!)), name).toBe(true);
    const since: Record<number, string> = { [NOW - PEOPLE.vale.came]: 'eleven', [NOW - PEOPLE.tobias.kept]: 'six' };
    for (const m of all.matchAll(/(\w+) years/g)) expect(Object.values(since)).toContain(m[1]);
    expect(all).toMatch(/not been still for six years/);
  });

  it('is something else for somebody who has found most of the notes, before the fight and after it', () => {
    expect(VALE_KNOWS).toBe(10);
    expect(TALKS.known.join(' ')).toMatch(/You have read what is written down here/);
    for (const [a, b] of [['stranger', 'known'], ['after', 'afterKnown']] as const) for (const text of TALKS[a]) expect(TALKS[b]).not.toContain(text);
  });

  it('warns of the engineer at the end of both first talks, and tells what one can do against him after a lost fight', () => {
    for (const id of ['stranger', 'known'] as const) expect(TALKS[id].at(-1)).toMatch(/Tobias.*near the root, he gets up\.$/s);
    const again = TALKS.again.join(' ');
    for (const said of [/does not begin anew/, /relays/, /walk softly/]) expect(again).toMatch(said);
  });

  it('leaves the choice to the player: neither what there is to choose, nor what would become of her, before they stand at the root', () => {
    expect(TALK_IDS.filter((id) => id !== 'ends' && id !== 'stays').flatMap((id) => TALKS[id]).join('\n')).not.toMatch(/\b(modulator|burn|fire|silence|switch(ed)? off|cut it|kill|die|dies|dying)\b/i);
    expect(TALKS.after.join(' ')).toMatch(/not decided/);
  });

  it('says what is lost with either end to whoever asks again, and what she does not know, but not what she would do', () => {
    const [, silence, transmit, open] = TALKS.ends as [string, string, string, string];
    // The same two losses that the page at the root names (GAME_DESIGN section 1), as much about the one as about the other.
    expect(silence).toMatch(/nobody is called here again.*goes with it, and so do I/s);
    expect(transmit).toMatch(/people know, and stay away.*everybody here goes on as they are/s);
    expect(Math.abs(words(silence) - words(transmit))).toBeLessThanOrEqual(8);
    expect(open.match(/We do not know/g)).toHaveLength(2);
    expect(open).toMatch(/yours either way/);
    // Neither is called the better one, and she asks for nothing.
    expect(TALKS.ends.join(' ')).not.toMatch(/\b(should|better|best|worse|right|wrong|please|choose|want us|I would|we would|hope)\b/i);
    // Afterwards there is only one world in which she still says anything.
    expect(TALKS.stays.join(' ')).toMatch(/That is me, eleven years late/);
    // Also to a survivor who came long after it and has never been there.
    expect(TALKS.stays.join(' ')).not.toMatch(/\b(back|return\w*|you did|you have)\b/i);
  });

  it('and everything else about the two keeps to people', () => {
    expect([all, ...Object.values(GOALS_MET)].join(' ')).not.toMatch(/\b(trib\w*|nativ\w*|savage\w*|ritual\w*|worship\w*|cult\w*|zombie\w*|monster\w*|undead|infected|creature\w*|boss)\b/i);
  });

  it('comes on pages that lead on with one tap and can be left on every one of them', () => {
    for (const id of TALK_IDS) TALKS[id].forEach((text, i) => {
      const html = talkPage(id, i);
      expect(html).toContain(text);
      expect(html.match(/data-act="leave"/g)).toHaveLength(1);
      expect(html.includes('data-act="on"')).toBe(i < TALKS[id].length - 1);
    });
  });
});

it('nobody is sent to find Vale who has met her', () => {
  for (const [id, text] of Object.entries(GOALS_MET)) if (id !== 'find') expect(text).not.toMatch(/find/i);
});

describe('the two entrances', () => {
  const long = (s: Scene) => s.shots.reduce((n, o) => n + o.seconds, 0);
  const SPOTS = Array.from({ length: 12 }, (_, i) => [Math.cos(i / 2) * 7, Math.sin(i / 2) * 7] as const);

  it.each([['Vale', VALE_MET], ['the Warden', WARDEN_MET]] as const)('%s: is over in eight seconds, begins in the picture of play and ends in it', (_, scene) => {
    expect(long(scene)).toBeLessThanOrEqual(8);
    const [first, last] = [scene.shots[0]!, scene.shots.at(-1)!];
    for (const [shot, t] of [[first, 0], [last, last.seconds]] as const) {
      expect(numberAt(shot.dark!, t)).toBe(0);
      expect(numberAt(shot.camera.near, t)).toBe(1);
      expect(numberAt(shot.camera.turn ?? 0, t)).toBe(0);
      expect(spotAt(shot.camera.at, t, [])).toEqual([0, 0, 0]);
    }
    expect(keysOf(first.player!.pose)[0]![1]).toBe('free');
    expect(keysOf(last.player!.pose).at(-1)![1]).toBe('free');
    // Wherever the camera changes sides it is dark.
    scene.shots.slice(1).forEach((shot, i) => expect([numberAt(scene.shots[i]!.dark!, scene.shots[i]!.seconds), numberAt(shot.dark!, 0)]).toEqual([1, 1]));
    // All of it is on the map of the game, and nobody who is really there is taken out of the picture but the one whom the scene shows.
    for (const o of scene.shots) expect([o.set, o.alone]).toEqual(['world', undefined]);
    // Nothing that one must know is only in here, so there is nothing to read.
    expect(scene.shots.flatMap((o) => o.words ?? [])).toEqual([]);
  });

  it('show them where they really are, from wherever the player comes and however the camera stands', () => {
    for (const at of SPOTS) for (const yaw of [Math.PI / 4, -2, 2.8]) {
      const [vale, warden] = [valeScene(at, yaw), wardenScene(at, yaw)];
      for (const o of [...vale.shots, ...warden.shots].flatMap((s) => s.people ?? [])) expect(o.path).toEqual(at);
      // She ends up looking at the player, and turns by the shorter way.
      const face = keysOf(vale.shots[1]!.people![0]!.face!);
      const [from, to] = [face[0]![1], face.at(-1)![1]];
      expect(Math.cos(to - Math.atan2(-at[0], -at[1]))).toBeCloseTo(1);
      expect(Math.abs(to - from)).toBeLessThanOrEqual(Math.PI + 1e-9);
      // The camera itself stands on the same side of them, or a relay or the root would be in the way.
      for (const [scene, one] of [[vale, VALE_MET], [warden, WARDEN_MET]] as const) expect(numberAt(scene.shots[1]!.camera.turn!, 0) + yaw).toBeCloseTo(numberAt(one.shots[1]!.camera.turn!, 0) + Math.PI / 4);
    }
  });

  it('are made of the same wherever the player stands, so that they can be made before', () => {
    const made = (s: Scene) => s.shots.map((o) => [o.set, (o.people ?? []).map((p) => p.who), (o.things ?? []).map((t) => t.model)]);
    expect(made(valeScene([3, 4], 1))).toEqual(made(VALE_MET));
    expect(made(wardenScene([3, 4], 1))).toEqual(made(WARDEN_MET));
  });

  it('leave more than a second in which he still gets up', () => {
    expect(WARDEN.rises.first).toBeGreaterThan(1.5);
  });
});
