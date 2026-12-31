import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AFTER, ENDS, WARNING } from '../../src/data/after.ts';
import { CREDITS, NAMED } from '../../src/data/credits.ts';
import { endingScene, SILENCED, TRANSMITTED, type EndingFacts } from '../../src/data/endings.ts';
import { TIME } from '../../src/data/light.ts';
import { REMEMBERED } from '../../src/data/survivors.ts';
import { TICK_RATE } from '../../src/data/tuning.ts';
import { newGame } from '../../src/sim/newGame.ts';
import type { Sim } from '../../src/sim/sim.ts';
import type { Fallen } from '../../src/sim/types.ts';
import { CHOICE, choicePage, FOR_GOOD, surelyPage } from '../../src/ui/choice.ts';
import { AFTERWARDS, afterPage, creditsPage } from '../../src/ui/credits.ts';

/** What is said at the choice, in the endings and in the credits. How the pages are touched is in tests/e2e/choice.spec.ts. */

const seconds = (s: typeof SILENCED) => s.shots.reduce((n, o) => n + o.seconds, 0);
const HOURS: EndingFacts[] = [{ hour: 150, dark: 0, rain: 0, clouds: 0 }, { hour: 400, dark: 1, rain: 1, clouds: 1 }, { hour: 300, dark: 0.4, rain: 0, clouds: 0.5 }];

describe('the two endings', () => {
  it('take the same time, at most 20 seconds, and show the same places', () => {
    expect(seconds(SILENCED)).toBeLessThanOrEqual(20);
    expect(seconds(TRANSMITTED)).toBe(seconds(SILENCED));
    expect(SILENCED.shots.map((s) => s.set)).toEqual(TRANSMITTED.shots.map((s) => s.set));
  });

  it('both show the player come out to the tender, go aboard and leave the island behind', () => {
    for (const { shots } of [SILENCED, TRANSMITTED]) {
      const [boat, sea] = shots.slice(-2);
      expect(boat!.set).toBe('basin');
      expect(boat!.things!.map((o) => o.model)).toEqual(expect.arrayContaining(['place:tidewell', 'tender']));
      expect(boat!.people!.some((o) => o.who === 'player' && !o.on)).toBe(true);
      for (const s of [boat!, sea!]) expect(s.people!.some((o) => o.who === 'player' && o.on === 'tender'), s.name).toBe(true);
      expect(sea!.things!.map((o) => o.model)).toEqual(expect.arrayContaining(['place:mast', 'tender']));
    }
  });

  it('show the relays as the game has left them: all of them run, and then fail or come on brighter', () => {
    for (const [{ shots: [first] }, last] of [[SILENCED, 0], [TRANSMITTED, 1]] as const) {
      const running = first!.things!.filter((o) => o.model === 'room:relay' && !o.from);
      expect(running).toHaveLength(4);
      for (const { power } of first!.lamps!.filter((o) => o.id!.startsWith('valves'))) {
        const all = (power as readonly (readonly [number, number])[]).map(([, much]) => much);
        expect(all[0]).toBeGreaterThan(0);
        if (last) expect(Math.min(...all.slice(1))).toBeGreaterThan(all[0]! * 1.5);
        else expect(all.at(-1)).toBe(0);
      }
    }
  });

  it('go by the hour and the weather outside, and use the same models at every hour, so that all of them can be made before', () => {
    const models = (s: typeof SILENCED) => s.shots.map((o) => o.things!.map((t) => t.model));
    for (const end of ENDS) for (const facts of HOURS) {
      const scene = endingScene(end, facts);
      expect(models(scene)).toEqual(models(end === 'silence' ? SILENCED : TRANSMITTED));
      for (const s of scene.shots.slice(-2)) expect(s).toMatchObject({ time: facts.hour, rain: facts.rain, clouds: facts.clouds });
      for (const s of scene.shots.slice(0, 2)) expect(s).not.toHaveProperty('rain');
    }
  });

  it('only one of them warns, in words that stand there while the signal is to be heard', () => {
    expect(SILENCED.shots.flatMap((s) => s.words ?? [])).toEqual([]);
    const said = TRANSMITTED.shots.flatMap((s) => (s.words ?? []).map((w) => ({ ...w, heard: s.heard!.filter((h) => h.name === 'warning').map((h) => h.at) })));
    expect(said.map((o) => o.text)).toEqual(WARNING.slice(0, 2));
    for (const o of said) expect(o.heard.some((at) => at >= o.from && at < o.to)).toBe(true);
    expect(SILENCED.shots.flatMap((s) => s.heard!.map((h) => h.name))).not.toContain('warning');
    expect(SILENCED.shots.at(-1)!.beds).not.toHaveProperty('mast');
  });
});

describe('the page with the choice', () => {
  const text = (html: string) => html.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  it('says as much of the one as of the other, and changes their places from game to game', () => {
    const { silence, transmit } = CHOICE;
    for (const k of ['card', 'sure'] as const) {
      expect(silence[k].length).toBe(transmit[k].length);
      expect(Math.abs(silence[k].join('').length - transmit[k].join('').length)).toBeLessThan(40);
    }
    const left = [1, 2, 3, 4].map((seed) => (choicePage(seed, true).indexOf('data-act="silence"') < choicePage(seed, true).indexOf('data-act="transmit"') ? 'silence' : 'transmit'));
    expect(new Set(left).size).toBe(2);
  });

  it('says twice that it cannot be undone, and always has a way out', () => {
    for (const seed of [1, 2]) expect(text(choicePage(seed, true))).toContain(FOR_GOOD);
    for (const end of ENDS) for (const side of ['left', 'right'] as const) {
      expect(text(surelyPage(end, side, null))).toContain(FOR_GOOD);
      expect(surelyPage(end, side, null)).toMatch(/data-act="not"[\s\S]*data-act="do"/);
    }
    const lacks = surelyPage('transmit', 'left', 'It lies in the Sump.');
    expect(lacks).toContain('It lies in the Sump.');
    expect(lacks).toContain('data-act="lead"');
    expect(lacks).not.toContain('data-act="do"');
    // It shows both without it as well.
    for (const end of ENDS) expect(choicePage(1, false)).toContain(`data-act="${end}"`);
  });

  it('what is different afterwards is what the rules say', () => {
    expect(AFTERWARDS.silence.join(' ')).toMatch(/half as much, and at most three come in a raid/);
    expect([AFTER.silence.gains, AFTER.silence.raid]).toEqual([0.5, 3]);
    for (const end of ENDS) for (const line of AFTERWARDS[end]) expect(afterPage(end)).toContain(line);
  });
});

describe('the credits', () => {
  const paper = readFileSync('CREDITS.md', 'utf8');
  const { dependencies } = JSON.parse(readFileSync('package.json', 'utf8')) as { dependencies: Record<string, string> };

  it('name everything from others that is in the game, with the licence that it really has, and nothing else', () => {
    expect(CREDITS.uses.map((o) => o.package).sort()).toEqual(Object.keys(dependencies).sort());
    for (const { package: id, name, licence } of CREDITS.uses) {
      expect((JSON.parse(readFileSync(`node_modules/${id}/package.json`, 'utf8')) as { license: string }).license).toBe(licence);
      expect(paper).toContain(`[${name}]`);
      expect(paper).toContain(`(${licence})`);
    }
  });

  it('say of the rest what CREDITS.md says', () => {
    expect(paper).toContain('All art, music, sound and text in Still Transmitting is original');
    expect(paper).toMatch(/made by code .*\n?.*Nothing is recorded or sampled, and nobody speaks/s);
    expect(paper).toContain("those of the player's phone");
    const said = creditsPage(null, 'Back');
    for (const words of ['All art, music, sound and text is original', 'Nothing is recorded, and nobody speaks', 'three.js (MIT licence)', 'the letters of your phone']) expect(said).toContain(words);
  });

  const over = (before: number): Sim => {
    const sim = newGame({ seed: 5, area: 'island' });
    const day = TIME.day * TICK_RATE;
    sim.state.fallen = Array.from({ length: before }, (_, i) => ({ nth: i + 1, name: `Nr${i + 1}`, ashore: { tick: i * 2 * day }, until: (i * 2 + 1 + i) * day }) as unknown as Fallen);
    Object.assign(sim.state.player, { nth: before + 1, name: 'Ada' });
    sim.state.finale.end = { choice: 'transmit', tick: 20 * day, by: { nth: before + 1, name: 'Ada' }, at: 'away', told: before + 1 };
    sim.state.known.clues = ['logbook'] as never;
    return sim;
  };
  it('tell of the game that has come to its end: the day, who decided, who was there before, and the notes', () => {
    const html = creditsPage(over(2), 'Go on');
    expect(html).toContain('Day 21. Ada gave the beacon a voice.');
    expect(html).toContain('Before them: Nr1, one day; Nr2, 2 days.');
    expect(html).toContain('Notes found: 1 of 15');
    expect(creditsPage(over(0), 'Go on')).toContain('Nobody lived here before them.');
    // Whoever came after that has had no part in it.
    const later = over(1);
    later.state.fallen.push({ ...later.state.fallen[0]!, nth: 2, name: 'Ada' });
    expect(creditsPage(later, 'Back')).toContain('Before them: Nr1, one day.');
    const many = creditsPage(over(NAMED + 3), 'Go on');
    expect(many).toContain('and 3 more');
    expect(many.match(/Nr\d/g)).toHaveLength(NAMED);
  });
  it('count everybody who lived before the one who decided, also those whom the game no longer remembers', () => {
    // The game keeps the latest dozen.
    const kept = (before: number, after = 0) => {
      const sim = over(before + after);
      sim.state.fallen = sim.state.fallen.slice(-REMEMBERED);
      sim.state.finale.end!.by.nth = before + 1;
      return creditsPage(sim, 'Go on');
    };
    expect(kept(REMEMBERED + 5)).toContain(`and ${REMEMBERED + 5 - NAMED} more.`);
    expect(kept(REMEMBERED + 5).match(/Nr\d+/g)).toEqual(['Nr15', 'Nr16', 'Nr17']);
    // So many have come since that only one, or nobody, from before is remembered.
    expect(kept(4, REMEMBERED - 1)).toContain('Before them: Nr4, 4 days; and 3 more.');
    expect(kept(4, REMEMBERED)).toContain('4 others lived here before them.');
    expect(kept(1, REMEMBERED)).toContain('One other lived here before them.');
    expect(kept(0, REMEMBERED)).toContain('Nobody lived here before them.');
  });
  it('tell nothing of a game that has none', () => {
    for (const html of [creditsPage(null, 'Back'), creditsPage(newGame({ seed: 1, area: 'island' }), 'Back')]) expect(html).not.toMatch(/Day|Notes|Before/);
  });
});
