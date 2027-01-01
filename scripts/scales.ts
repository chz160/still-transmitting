import { ANIMALS, type AnimalKind } from '../src/data/animals.ts';
import type { KeptType } from '../src/data/enemies.ts';
import { FISTS, ITEMS, type ItemId } from '../src/data/items.ts';
import { LASTS } from '../src/data/needs.ts';
import { NODES, type NodeKind } from '../src/data/nodes.ts';
import { NOISE } from '../src/data/noise.ts';
import { besiege, chase, duel, HANDS, LAYOUTS, price, round, SKILL, type Hand, type LayoutId, type Siege, type Skill } from '../tests/helpers/scales.ts';

/** Weapons, bases and food on the scales, as tables for docs/BALANCE.md: `npx tsx scripts/scales.ts [weapons] [bases] [food] [day …]`, all three if nothing is named. The days are those of the raids on the bases, 4 if none is given. It says what somebody made of a few rules gets out of them, not what is fun. */

const SEEDS = 20;
const args = process.argv.slice(2);
const wanted = args.filter((a) => !Number(a));
const days = args.map(Number).filter(Boolean);
const on = (what: string) => !wanted.length || wanted.includes(what);
const print = (head: string[], rows: (string | number)[][]) => console.log([`| ${head.join(' | ')} |`, `|---|${'---:|'.repeat(head.length - 1)}`, ...rows.map((r) => `| ${r.join(' | ')} |`), ''].join('\n'));
const name = (hand: Hand) => (hand ? ITEMS[hand].name : 'Bare hands');

const GROUPS: KeptType[][] = [['watcher'], ['watcher', 'watcher'], ['caller', 'watcher'], ['breaker', 'watcher', 'watcher'], ['breaker', 'watcher', 'watcher', 'caller', 'watcher']];

if (on('weapons')) {
  print(['Weapon', 'Damage', 'Swing s', 'Damage a second', 'Reach m', 'Heard m'], HANDS.map((hand) => {
    const { damage, reach, swing, ranged } = hand ? ITEMS[hand].tool! : FISTS;
    return [name(hand), damage, swing, (damage / swing).toFixed(0), reach, ranged ? NOISE.shoot : NOISE.fight];
  }));
  for (const skill of Object.keys(SKILL) as Skill[]) {
    console.log(`Of ${SEEDS} fights won, seconds, health lost, by somebody ${skill}:\n`);
    print(['Weapon', ...GROUPS.map((g) => g.join(', '))], HANDS.map((hand) => [name(hand), ...GROUPS.map((who) => {
      const r = duel(who, hand, skill, SEEDS);
      return `${r.won}, ${r.seconds.toFixed(0)} s, ${r.lost.toFixed(0)}${hand === 'bow' ? `, ${r.arrows.toFixed(0)} arrows` : ''}`;
    })]));
  }
}

if (on('bases')) {
  const who: [string, Hand, Skill | null][] = [['spear', 'spear', 'steady'], ['spear, clumsy', 'spear', 'clumsy'], ['machete', 'machete', 'steady'], ['bow', 'bow', 'steady'], ['bow, clumsy', 'bow', 'clumsy'], ['sits there', null, null]];
  const layouts = Object.keys(LAYOUTS) as LayoutId[];
  const titles = layouts.map((l) => LAYOUTS[l].name);
  for (const day of days.length ? days : [4]) {
    console.log(`One forced raid on night ${day}, ${SEEDS} seeds: health lost, pieces lost, seconds, times that they got the player:\n`);
    const all = who.map(([, weapon, skill]) => layouts.map((layout) => Array.from({ length: SEEDS }, (_, i) => besiege(layout, i + 1, { weapon, skill, day }))));
    const mean = (raids: readonly Siege[], of: (s: Siege) => number) => raids.reduce((a, s) => a + of(s), 0) / raids.length;
    print(['Player', ...titles], who.map(([title], i) => [title, ...all[i]!.map((r) => `${mean(r, (s) => s.health).toFixed(0)}, ${mean(r, (s) => s.pieces).toFixed(1)}, ${mean(r, (s) => s.seconds).toFixed(0)} s, ${r.filter((s) => s.fell).length}`)]));
    console.log(`Times that a trap went off: ${layouts.flatMap((l, j) => (LAYOUTS[l].rows ? `${LAYOUTS[l].name} ${mean(all.flatMap((a) => a[j]!), (s) => s.sprung).toFixed(1)}` : [])).join('; ')}\n`);
  }
  const costs = layouts.map(price);
  print(['Walls, gates and spikes', ...titles], (['pieces', 'wood', 'stone', 'fibre'] as const).map((of) => [of, ...costs.map((c) => c[of])]));
}

if (on('food')) {
  const use = (item: ItemId) => ITEMS[item].use!;
  const plants: [NodeKind, ItemId][] = [['bush', 'berries'], ['crate', 'ration']];
  const rows = plants.map(([kind, item]) => {
    const drop = NODES[kind].drops.find((d) => d.item === item)!;
    const [seconds, n] = [round(kind), ((drop.min + drop.max) / 2) * (drop.chance ?? 1)];
    return [`${ITEMS[item].name} from a ${NODES[kind].name.toLowerCase()}`, seconds.toFixed(0), n.toFixed(1), (n * use(item).hunger!).toFixed(0), ((n * use(item).hunger! * 60) / seconds).toFixed(0), 0];
  });
  for (const [kind, weapon] of [['crab', 'spear'], ['hare', 'bow'], ['deer', 'spear'], ['deer', 'bow'], ['boar', 'spear'], ['boar', 'machete'], ['boar', 'bow']] as [AnimalKind, ItemId][]) {
    const r = chase(kind, weapon, SEEDS);
    const n = ANIMALS[kind].drops.find((d) => d.item === 'rawMeat')!.n;
    rows.push([`Cooked meat of a ${kind}, with a ${weapon} (${r.got} of ${SEEDS} got one)`, r.seconds.toFixed(0), n.toFixed(0), (n * use('cookedMeat').hunger!).toFixed(0), ((n * use('cookedMeat').hunger! * 60) / r.seconds).toFixed(0), r.lost.toFixed(0)]);
  }
  console.log(`Hunger falls by ${(6000 / LASTS.hunger).toFixed(1)} a minute.\n`);
  print(['Food', 'Seconds for one', 'Pieces', 'Hunger', 'Hunger a minute of work', 'Health lost'], rows);
}
