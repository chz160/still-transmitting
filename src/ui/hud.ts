import type { MarkLook } from '../data/cues.ts';
import { tells } from '../data/difficulty.ts';
import type { HazardId } from '../data/hazards.ts';
import { ITEMS, type ItemId } from '../data/items.ts';
import { GOALS_MET } from '../data/story.ts';
import { STRUCTURES } from '../data/structures.ts';
import { NEEDS, type Need } from '../data/needs.ts';
import { BARRIERS } from '../data/places.ts';
import { SIGNAL, SIGNAL_BY_EAR, SIGNAL_WORDS } from '../data/signal.ts';
import { PROMPTS, type PromptId } from '../data/teaching.ts';
import { PACK, PICKUP, PLAYER } from '../data/tuning.ts';
import { TIME } from '../data/light.ts';
import { WARDEN } from '../data/warden.ts';
import { isStopped, opensPack, readyWeapon, type Target } from '../sim/systems/context.ts';
import { shutIn } from '../sim/systems/danger.ts';
import { incoming, isPeaceful, mustDodge } from '../sim/systems/foes.ts';
import { isOpenWarden } from '../sim/systems/warden.ts';
import { comfort, NEED_IDS, needLevel, staminaCap, type Comfort } from '../sim/systems/needs.ts';
import { canDodge, quickItem } from '../sim/systems/player.ts';
import { dayNumber, dayTime, phase, type Phase } from '../sim/systems/time.ts';
import { comingUp, skyOver } from '../sim/systems/weather.ts';
import type { Sim } from '../sim/sim.ts';
import { SAFE, SAID, STATIONS, type PartId, type StationId, type StationLabel } from '../data/puzzles.ts';
import { count } from '../sim/pack.ts';
import { canDo, gateOpen, poweredAt, stationJob } from '../sim/systems/puzzles.ts';
import type { Obstacle, Player, SimEvent } from '../sim/types.ts';
import type { FrameStats } from '../render/engine.ts';
import { CAP } from '../render/pace.ts';
import { settings } from '../platform/settings.ts';
import { flashes } from '../render/flashes.ts';
import { icon, itemIcon, type IconName } from './icons.ts';
import { make } from './make.ts';
import { Marks } from './marks.ts';
import { ringOf } from './ring.ts';
import type { Placing } from './placing.ts';
import { firstOf, packLabel, things } from './packs.ts';
import { clearLabel, moveLabel, shedLabel, STANDS, type Tag } from './tag.ts';

/** How far a hint in the same words is held back, in ms. The last one is still on the screen for that long. */
const REPEAT = 1500;
/** Most room for messages in CSS px: three, one of them on two lines. With more, they would reach the joystick of a small phone with a wide font. */
const MESSAGE_ROOM = 118;

/** With less flashing: how fast the red edge comes and goes, in parts of its strength a second, and seconds that a hit is shown on the health bar. */
const SLOWLY = 0.4;
const STRUCK = 1.5;

/** What is said of a station at which there is no more to do than to look, and of the safe when somebody finds what is in it. */
const stationSays = (sim: Sim, id: StationId, job: StationLabel): keyof typeof SAID | null =>
  id === 'tideSafe' && job === 'Take' ? 'safeFull' : job !== 'Look' ? null : id === 'tideSafe' ? (gateOpen(sim, 'tidewell') ? 'safeLeft' : poweredAt(sim, 'tidewell') === undefined ? 'safe' : 'safeShut') : id === 'rootTable' ? (poweredAt(sim, 'rootcellar') === undefined ? 'bell' : 'rung') : id === 'towerWinch' ? 'winch' : STATIONS[id].label === 'Wipe' ? 'panels' : null;

/** How long the words of a station stay, in ms. They are all that somebody gets to think about. */
const STATION_SAID = 4500;

/** Between a few words in the world and the buttons above or below them, in CSS px. */
const TAG_GAP = 4;

const LABELS: Record<Target['verb'], string> = {
  attack: 'Attack', pickup: 'Pick up', chop: 'Chop', mine: 'Mine', gather: 'Gather', open: 'Open', fill: 'Take water', enter: 'Go in',
  build: 'Build', repair: 'Repair', feed: 'Add wood', cook: 'Cook', hang: 'Hang up meat', take: 'Take', store: 'Open box', sleep: 'Sleep', force: 'Break the door', recover: 'Take your pack', look: 'Read', read: 'Read', cut: 'Cut', break: 'Break', pass: 'Go through', talk: 'Talk', start: 'Start it', decide: 'Decide', station: 'Look',
};
/** The picture on the button for each thing that is done at a station. */
const STATION_ICONS: Record<StationLabel, IconName> = { Look: 'look', Flip: 'flip', Wipe: 'wipe', Press: 'press', Fit: 'fit', Take: 'pickup', Wind: 'wind', Ring: 'ring', Sit: 'sit', Turn: 'turn' };

export const PHASES: Record<Phase, string> = { dawn: 'dawn', day: 'daytime', dusk: 'dusk', night: 'night' };
/** Places on the strip that shows the day, in percent. */
const share = (seconds: number) => `${((seconds / TIME.day) * 100).toFixed(1)}%`;
/** What a press says when the thing cannot be done. Spores say nothing: see `intoSpores`. */
const REFUSALS: Record<Exclude<Obstacle, 'spores'>, string> = {
  bagFull: 'Your bag is full', noPick: 'You need a pick', enoughWater: 'Your waterskin is full', noWaterskin: 'No more without a waterskin', noMaterial: 'You need more material', rackFull: 'The rack is full',
  tooEarly: 'You can sleep from dusk on', enemyNear: 'Not with one of them this close', enemyWaits: 'Not yet. Stay here and they will go', fireLow: 'Not yet. Add wood and they will go', onTheirWay: 'They are on their way back', tooWet: 'Too wet: find a roof',
  growth: BARRIERS.growth.asks, rubble: BARRIERS.rubble.asks,
};
/** The same for what stays in a lost pack, after how many things were taken out of it. It has to fit on a small phone with that. */
const STAYS: Partial<Record<Obstacle, string>> = { bagFull: 'your bag is full', enoughWater: 'your waterskin is full', noWaterskin: 'you have no waterskin' };
export const refusal = (why: Obstacle, item?: ItemId) => (why === 'noMaterial' && item ? `You need ${ITEMS[item].name.toLowerCase()}` : why === 'spores' ? '' : REFUSALS[why]);

/**
 * Each need by the name of its meter, the word shown while it is low, and what is said when it gets low and when it is empty. In a wide font about
 * 28 letters fit on a line of a small phone. All three can come at once, and `MESSAGE_ROOM` lets only one of them take two lines.
 */
const NEED_TEXT: Record<Need, { meter: string; word: string; said: [string, string] }> = {
  thirst: { meter: 'Water', word: 'Thirsty', said: ['Thirsty: stamina returns slowly', 'Thirst is hurting you'] },
  warmth: { meter: 'Warmth', word: 'Cold', said: ['Cold and slow: light a torch', 'The cold is hurting you'] },
  hunger: { meter: 'Food', word: 'Hungry', said: ['Hungry: you tire sooner', 'Hunger is hurting you'] },
};
/** The first of those for the cold, if it is the rain: no torch burns in that for long. */
const COLD_AND_WET = 'Cold and wet: go to a fire';
/** What is said when visitors who cannot get in go away, and when the fire that kept them out is at somebody's home: only then does it make more of them come on later nights. */
const GAVE_UP = { said: 'They give up and go away', told: 'They give up and go away. Others will hear of your fire' };
/** What is said on coming near a hazard, before it does anything. */
const HAZARD_SAID: Record<HazardId, string> = { roots: 'Dry roots: step softly', chill: 'Ice-cold water, deep and slow', pores: 'It breathes: cross when it rests' };
/** As the Warden goes on to each of his phases: what is different now, and what one does about it. */
const WARDEN_SAID = { 1: 'He gets up. Strike when he has missed', 2: 'He is loose. Let him run into a relay', 3: 'The lights are out. He goes by sound now', 4: 'He sits down. The way to the root is open' };
const BARK = 'Only bark. Wait until he has missed';
const NAMES = { rain: 'Rain', fog: 'Fog' };
/** What the signal is there for, with what the player is here to do now. */
const signalWords = (find: string, arrow: boolean) => (arrow ? SIGNAL_WORDS : SIGNAL_BY_EAR).replace(GOALS_MET.find, find);

/** What is said when the weather is on its way: what it will do, in time to do something about it. */
const SKY_SAID = { rain: 'Rain soon: cold, no torches', fog: 'Fog soon: you see less far' };

const needMeter = (n: Need) =>
  `<div class="need" data-need="${n}" data-level="0" role="meter" aria-label="${NEED_TEXT[n].meter}" aria-valuemin="0" aria-valuemax="${NEEDS.full}">${icon(n)}<span></span><div><i></i></div></div>`;

/** Everything drawn over the game while playing. Reads the sim, never changes it. */
export class Hud {
  readonly root = make(`
    <div class="layer hud" hidden>
      <div class="layer hurt"></div>
      <div class="stick-zone"></div>
      <div class="stick"><i></i><b></b></div>
      <div class="layer cues"></div>
      <div class="ring" role="status" hidden></div>
      <div class="foe" hidden><b></b><i></i></div>
      <div class="tag" aria-live="polite" hidden></div>
      <div class="top">
      <div class="vitals">
        <div class="bar health" role="meter" aria-label="Health">${icon('heart')}<div><b></b><i></i></div></div>
        <div class="bar stamina" role="meter" aria-label="Stamina">${icon('bolt')}<div><i></i><u></u></div></div>
        <div class="clock" role="img" style="--dawn:${share(TIME.dawnEnds)};--dusk:${share(TIME.duskStarts)};--night:${share(TIME.nightStarts)}">
          <span></span><div><i></i></div><b></b>
          <em class="sky" hidden></em>
        </div>
        <div class="needs"><div>${NEED_IDS.slice(0, 2).map(needMeter).join('')}</div>${NEED_IDS.slice(2).map(needMeter).join('')}</div>
      </div>
      <div class="middle">
        <div class="prompt" aria-live="polite" hidden><span></span><button data-b="skip" aria-label="Skip the first steps">${icon('close')}</button></div>
        <div class="toasts" aria-live="polite"></div>
      </div>
      <div class="corner">
        <button class="btn" data-b="rotate" aria-label="Turn camera">${icon('rotate')}</button>
        <button class="btn" data-b="pause" aria-label="Pause">${icon('pause')}</button>
        <p class="unsaved" role="status" hidden>Not saved</p>
      </div>
      </div>
      <div class="pad" data-placing="">
        <button class="btn small bag" data-b="bag" aria-label="Bag">${icon('bag')}</button>
        <button class="btn small quick" data-b="quick" aria-label="Quick item" hidden></button>
        <button class="btn small dodge" data-b="dodge" aria-label="Dodge">${icon('dodge')}</button>
        <button class="btn small place" data-b="place" aria-label="Place here"></button>
        <button class="btn small turn-piece" data-b="turn" aria-label="Turn the piece">${icon('turnPiece')}</button>
        <button class="btn small cancel" data-b="cancel" aria-label="Stop placing">${icon('close')}</button>
        <button class="btn main" data-b="action" data-verb="none" aria-label="Nothing nearby">${icon('none')}</button>
      </div>
      <div class="readout" hidden></div>
    </div>`);
  readonly stickZone = this.q('.stick-zone');
  readonly stick = this.q('.stick');
  private hurt = this.q('.hurt');
  private hurtLevel = 0;
  private health = this.q('.health');
  /** Seconds that the bar goes on to say that there was a hit, for those who see no flash. */
  private struck = 0;
  /** The rain is cooling them. */
  private rained = false;
  private comfort: Comfort = { byFire: false, chilled: false };
  /** The game that is played, as of the last picture. */
  private sim: Sim | null = null;
  private ring = this.q('.ring');
  private main = this.button('action');
  private dodge = this.button('dodge');
  private quick = this.button('quick');
  private lost = this.q('.health b');
  private foe = this.q('.foe');
  private pad = this.q('.pad');
  private placer = this.button('place');
  private turner = this.button('turn');
  private tag = this.q('.tag');
  private vitals = this.q('.vitals');
  private corner = this.q('.corner');
  private tagged = { html: '', width: 0, height: 0, x: 0, y: 0 };
  private waited = false;
  private bars = [this.q('.health i'), this.q('.stamina i')];
  private shown = [1, 1];
  private needs = NEED_IDS.map((need) => ({ need, el: this.q(`[data-need="${need}"]`), value: -1, level: 0 }));
  /** The part of the stamina bar that hunger has closed. */
  private closed = this.q('.stamina u');
  private toasts = this.q('.toasts');
  private prompt = this.q('.prompt');
  private asked: PromptId | null = null;
  private middle = this.q('.middle');
  private readout = this.q('.readout');
  private unsaved = this.q('.unsaved');
  /** The words about the signal that were said last. */
  private arrowWords: Element | null = null;
  readonly marks = new Marks(this.q('.cues'), this.root);
  private clock = this.q('.clock');
  private hand = this.q('.clock i');
  private sky = this.q('.sky');
  /** What the weather sign says, and what is on its way. Both are empty for nothing. */
  private skyNow: { text: string; next: string; of: Sim | null } = { text: '', next: '', of: null };
  /** A press at a barrier without its key gear, once for each time that it is said. */
  onBarred: () => void = () => {};
  /** The joystick is out. */
  private steering = false;
  /** Dodge is lit, because a blow or a charge is on its way. */
  warns = false;
  private told = '';
  private face = '';
  private station: StationLabel | null = null;
  private offered = '';
  /** `now` is what the last tick refused. A held button is refused every tick, and hears it once. */
  private refused = { now: '', why: '', at: -REPEAT };

  private q(sel: string): HTMLElement {
    return this.root.querySelector(sel)!;
  }

  button(name: string): HTMLElement {
    return this.q(`[data-b="${name}"]`);
  }

  /** `felt` is what the rain and a fire do to the player, for whoever has found that already. */
  update(sim: Sim, offered: Target | null, dt: number, felt?: Comfort): void {
    this.sim = sim;
    const p = sim.state.player;
    // What has just been done at a station is to be seen before the next thing is offered.
    const target = p.act?.kind === 'station' && p.act.done ? null : offered;
    const verb = target?.verb ?? 'none';
    // Dimmed when another press would do nothing: either it cannot be done, or it is already on its way.
    // At a pack that nothing fits out of it does something: it opens the page to swap things on.
    const opens = opensPack(target);
    // And at spores it goes into them.
    const dim = target?.obstacle && isStopped(target) ? refusal(target.obstacle, 'item' in target ? target.item : undefined).toLowerCase() : target?.noted ? 'as soon as it lands' : '';
    // The picture of a cut or a stroke shows the tool. Whoever does not have it sees what is in the way instead.
    const shut = target?.obstacle === 'growth' || target?.obstacle === 'rubble' ? target.obstacle : null;
    // An attack shows what the blow will come from, because a new weapon stays in the bag until it is taken in hand.
    const weapon = verb === 'attack' ? readyWeapon(p) ?? 'fist' : '';
    const left = weapon === 'bow' ? `${count(p.pack, 'arrow')}` : '';
    // It goes on by itself once it is begun, so the button says what it is and how far.
    const works = p.act?.kind === 'station' && !p.act.done;
    const at = works ? (p.act as { station: StationId }).station : target?.verb === 'station' ? target.station : null;
    const station = at && (works ? this.station ?? STATIONS[at].label : stationJob(sim, at)?.label ?? STATIONS[at].label);
    // While it goes on it says what it was begun as: what is there to do may be something else in the moment in which it is done.
    this.station = station;
    this.main.classList.toggle('works', works);
    if (works) this.main.style.setProperty('--held', (p.act!.t / p.act!.dur).toFixed(3));
    const label = station ?? (!target ? 'Nothing nearby' : verb === 'enter' && sim.area.cave ? 'Go out' : target.verb === 'recover' ? packLabel(sim, target.lost, opens) : target.verb === 'pickup' && target.drop.shed ? shedLabel(target.drop) : LABELS[target.verb]);
    if (label + weapon + dim + left !== this.face) {
      this.face = label + weapon + dim + left;
      this.main.dataset.verb = verb;
      this.main.classList.toggle('off', dim !== '');
      this.main.dataset.weapon = weapon;
      this.main.innerHTML = weapon && weapon !== 'fist' ? itemIcon(weapon) : icon((opens ? 'openPack' : station ? STATION_ICONS[station] : shut ?? (weapon || verb)) as IconName);
      if (left) this.main.insertAdjacentHTML('beforeend', `<b>${left}</b>`);
      this.main.setAttribute('aria-description', weapon && `With your ${weapon === 'fist' ? 'fists' : ITEMS[weapon].name.toLowerCase()}${left && `, ${left} ${left === '1' ? 'arrow' : 'arrows'} left`}`);
      this.main.setAttribute('aria-label', label + (dim && `: ${dim}`));
    }
    [p.hp / PLAYER.maxHealth, p.stamina / PLAYER.maxStamina].forEach((v, i) => {
      if (Math.abs(v - this.shown[i]!) < 0.004 && v > 0) return;
      this.shown[i] = v;
      this.bars[i]!.style.transform = `scaleX(${Math.max(0, v).toFixed(3)})`;
      // The part just lost lingers in white; CSS shrinks it.
      if (i === 0) this.lost.style.transform = this.bars[0]!.style.transform;
    });
    const { chilled } = felt ?? comfort(sim, this.comfort);
    this.showNeeds(sim, chilled);
    this.showTime(sim);
    this.showSky(sim, chilled);
    this.showQuick(p);
    this.showOpenings(sim, target);
    // A quick pulse on a hit, or a mark on the bar instead, and a steady edge when close to defeat.
    const draining = NEED_IDS.some((n) => needLevel(p, n) === 2);
    // It goes while the picture gets dark at the end, and not from one moment to the next with the page that follows.
    const edge = p.defeated ? 0 : p.hp < 30 ? 0.5 : draining ? 0.35 : 0;
    if (flashes.steady) this.hurtLevel += Math.max(-dt * SLOWLY, Math.min(dt * SLOWLY, edge - this.hurtLevel));
    else this.hurtLevel = Math.max(edge, this.hurtLevel - dt * 1.8);
    this.hurt.style.opacity = this.hurtLevel.toFixed(2);
    this.struck = Math.max(0, this.struck - dt);
    this.health.classList.toggle('struck', this.struck > 0);
    const steering = this.stick.classList.contains('on');
    if (steering !== this.steering) this.marks.stale = true;
    this.steering = steering;
    // A label that has grown takes room from the messages, and what has gone gives it back.
    if (this.marks.stale) this.trim();
    this.marks.update();
  }

  /** Small and quiet while all is well. A low need turns into a label with a word on it, so that it is not told by colour or movement alone. */
  private showNeeds(sim: Sim, rained: boolean): void {
    const p = sim.state.player;
    this.closed.style.width = `${(1 - staminaCap(p) / PLAYER.maxStamina) * 100}%`;
    if (rained !== this.rained) {
      this.rained = rained;
      const { el } = this.needs.find((n) => n.need === 'warmth')!;
      el.classList.toggle('rained', rained);
      // Only what is drawn in it. A new picture would begin its pulse again, each time that somebody steps in or out of the warmth of a fire.
      el.querySelector('svg')!.innerHTML = make(icon(rained ? 'warmthRained' : 'warmth')).innerHTML;
      // So that it is said again below.
      this.needs.find((n) => n.need === 'warmth')!.value = -1;
    }
    for (const n of this.needs) {
      const value = p.needs[n.need];
      const level = needLevel(p, n.need);
      if (level === n.level && Math.abs(value - n.value) < 0.4) continue;
      const { word } = NEED_TEXT[n.need];
      if (level !== n.level || n.value < 0) {
        this.marks.stale = true;
        n.el.dataset.level = `${level}`;
        n.el.querySelector('span')!.textContent = level ? word + (level === 2 ? '!' : '') : '';
      }
      n.value = value;
      n.level = level;
      // On a label the line shows only what is left until the need starts to hurt.
      n.el.style.setProperty('--left', (value / (level ? NEEDS.weakBelow : NEEDS.full)).toFixed(3));
      n.el.setAttribute('aria-valuenow', value.toFixed(0));
      n.el.setAttribute('aria-valuetext', `${Math.ceil(value)}%${level ? `, ${word.toLowerCase()}` : ''}${rained && n.need === 'warmth' ? ', from the rain' : ''}`);
    }
  }

  /** Shows what a press would use, and how many there are. Gone while nothing in the bag would help. */
  private showQuick(p: Player): void {
    // While one is being eaten the button keeps showing it, dimmed, because another press would do nothing.
    const busy = p.act?.kind === 'use' ? p.act.item : null;
    const item: ItemId | null = busy ?? quickItem(p);
    const n = item ? count(p.pack, item) : 0;
    const now = `${item} ${n} ${busy}`;
    if (now === this.offered) return;
    this.offered = now;
    this.marks.stale = true;
    this.quick.hidden = !item;
    if (!item) return;
    this.quick.classList.toggle('off', busy !== null);
    this.quick.dataset.item = item;
    this.quick.innerHTML = `${itemIcon(item)}<b>${n}</b>`;
    this.quick.setAttribute('aria-label', `${ITEMS[item].kind === 'gadget' ? 'Throw' : 'Use'} ${ITEMS[item].name.toLowerCase()}, ${n} left`);
  }

  /** The marker moves along a strip from dawn to the end of the night, so that a player sees how much light is left. */
  private showTime(sim: Sim): void {
    this.hand.style.left = share(dayTime(sim));
    const now = phase(sim);
    const day = `Day ${dayNumber(sim)}`;
    if (this.told === day + now) return;
    this.told = day + now;
    this.clock.dataset.phase = now;
    this.clock.setAttribute('aria-label', [day, PHASES[now], this.skyNow.text.toLowerCase()].filter(Boolean).join(', '));
    this.clock.querySelector('span')!.innerHTML = icon(now);
    this.clock.querySelector('b')!.textContent = day;
  }

  /**
   * The weather, next to the hour: what it is, whether it chills, and what is on its way. The picture shows most of it, but not to somebody who watches a fight,
   * and not that it will be over soon. Nothing is there while the sky is clear and stays so.
   */
  private showSky(sim: Sim, chilled: boolean): void {
    const now = skyOver(sim);
    const next = comingUp(sim)?.what ?? '';
    const text = next === 'clear' ? 'Clearing' : next ? `${NAMES[next]} soon` : now === 'clear' ? '' : NAMES[now] + (chilled ? ': cold' : '');
    const { of } = this.skyNow;
    // Somebody who has just opened the game sees the sign. The words are for what is news.
    if (next && next !== 'clear' && next !== this.skyNow.next && of === sim) this.toast(SKY_SAID[next]);
    if (text === this.skyNow.text) return void Object.assign(this.skyNow, { next, of: sim });
    this.skyNow = { text, next, of: sim };
    this.marks.stale = true;
    this.sky.hidden = !text;
    this.sky.dataset.sky = now;
    this.sky.classList.toggle('soon', next !== '' && next !== 'clear');
    this.sky.innerHTML = text && icon(next && next !== 'clear' ? next : now === 'clear' ? 'day' : now) + `<span>${text}</span>`;
    this.told = '';
  }

  /** The buttons themselves say when to use them: dodge while a blow or a charge is on its way and a dodge is possible, attack while whoever did it is open. */
  private showOpenings(sim: Sim, target: Target | null): void {
    const p = sim.state.player;
    const ready = canDodge(p);
    const lit = ready && tells(sim.state.difficulty, 'dodge') && incoming(sim, true) !== null;
    // A lit button is larger.
    if (lit !== this.dodge.classList.contains('now')) this.marks.stale = true;
    this.dodge.classList.toggle('now', (this.warns = lit));
    // Nothing else helps against this one.
    this.dodge.classList.toggle('must', lit && mustDodge(sim));
    this.dodge.classList.toggle('off', !ready);
    this.main.classList.toggle('calm', target?.verb === 'attack' && isPeaceful(target.foe));
    this.main.classList.toggle('now', target?.verb === 'attack' && (target.foe.mode === 'recover' || ('type' in target.foe && target.foe.type === 'warden' && isOpenWarden(sim, target.foe))));
  }

  /** Shows how hurt a Kept or an animal is, above its head. Position in CSS px; null hides it. */
  showFoe(at: { x: number; y: number } | null, health: number): void {
    if (at && this.foe.hidden) this.marks.stale = true;
    this.foe.hidden = !at;
    if (!at) return;
    this.foe.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    for (const el of this.foe.children) (el as HTMLElement).style.transform = `scaleX(${Math.max(0, health).toFixed(3)})`;
  }

  /** Puts the three buttons for placing where dodge, the quick item and the bag are, or gives those back. */
  showPlacing(sim: Sim, placing: Placing): void {
    const { on, tool, spot, piece, progress } = placing;
    const clear = tool === 'clear';
    // One that is in hand is placed like a new one.
    const choose = tool === 'move' && placing.lifted === null;
    const mode = !on ? '' : clear ? 'clear' : choose ? 'move' : 'plan';
    if (this.pad.dataset.placing !== mode) {
      this.pad.dataset.placing = mode;
      this.marks.stale = true;
      if (on) this.placer.innerHTML = `${icon(clear ? 'clear' : choose ? 'move' : 'place')}<u>${icon('close')}</u>`;
    }
    // The outline goes away without having been cancelled, which has to be said. Whoever is shut in has been told something else (`SHUT_IN`), and there it is only for the moment of a blow.
    if (placing.waiting && !this.waited && !shutIn(sim)) this.toast('Placing waits: danger');
    this.waited = placing.waiting;
    if (!on) return;
    this.placer.classList.toggle('off', clear ? !piece : choose ? !piece || placing.fixed !== null : spot === null || spot.problem !== null);
    // What was just marked out is no mistake.
    this.placer.classList.toggle('done', !clear && (spot?.fresh === true || spot?.problem === 'same'));
    this.placer.style.setProperty('--held', progress.toFixed(3));
    const label = clear ? clearLabel(sim, piece) : choose ? moveLabel(piece, placing.fixed) : spot?.problem ? 'Cannot be placed here' : 'Place here';
    if (this.placer.getAttribute('aria-label') !== label) this.placer.setAttribute('aria-label', label);
    this.turner.classList.toggle('off', !!spot?.by);
    const turns = spot?.by ? STANDS[spot.by] : 'Turn the piece';
    if (this.turner.getAttribute('aria-label') !== turns) this.turner.setAttribute('aria-label', turns);
  }

  /** Shows a few words next to something in the world. `at` is in CSS px, and they stand above it, or below. */
  showTag(tag: Tag | null, at = { x: 0, y: 0 }, below = false): void {
    if (this.tag.hidden === !!tag) this.marks.stale = true;
    this.tag.hidden = !tag;
    if (!tag) return;
    this.tag.className = `tag ${tag.look}`;
    if (this.tagged.html !== tag.html) {
      this.tag.innerHTML = tag.html;
      Object.assign(this.tagged, { html: tag.html, width: this.tag.offsetWidth, height: this.tag.offsetHeight });
      this.marks.stale = true;
    }
    const { x, y } = this.roomFor(at, this.tagged.width, this.tagged.height, below);
    if (Math.hypot(x - this.tagged.x, y - this.tagged.y) > 1) {
      Object.assign(this.tagged, { x, y });
      this.marks.stale = true;
    }
    this.tag.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, ${below ? '0' : '-100%'})`;
  }

  /** Whether the words next to a piece, or what is on the ring, reach into this part of the screen. */
  covers(box: DOMRect): boolean {
    return [this.tag, this.ring].some((e) => {
      if (e.hidden) return false;
      const o = e.getBoundingClientRect();
      return o.left < box.right && o.right > box.left && o.top < box.bottom && o.bottom > box.top;
    });
  }

  /**
   * Where a few words fit that should stand at `at`: beside the pad and its thumb, and not on the bars or the corner buttons. The largest buttons leave no room
   * between the pad and the bars. Then the words go above the pad, or on the lowest phones under the bars. Below them there has to be room for the trace of the radio.
   */
  private roomFor(at: { x: number; y: number }, width: number, height: number, below: boolean): { x: number; y: number } {
    const [pad, bars, corner] = [this.pad, this.vitals, this.corner].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect, DOMRect];
    const middle = window.innerWidth / 2;
    const edges = [Math.min(bars.left, corner.left), Math.max(bars.right, corner.right)] as const;
    /** How far left and right their middle may stand, with their upper edge at `top`. */
    const span = (top: number, beside: boolean) => {
      let [from, to]: [number, number] = [...edges];
      for (const b of [bars, corner, pad]) {
        if (b === pad ? !beside && top + height <= pad.top - TAG_GAP : top >= b.bottom + TAG_GAP) continue;
        if (b.left < middle) from = Math.max(from, b.right + 6);
        else to = Math.min(to, b.left - 6);
      }
      return [from + width / 2, to - width / 2] as const;
    };
    // What a new player can do next stands above them, also about the very same outline.
    const least = this.asked && !this.prompt.hidden ? Math.max(4, this.prompt.getBoundingClientRect().bottom + TAG_GAP) : 4;
    const top = Math.max(least, Math.min(below ? at.y : at.y - height, pad.bottom - 14 - height));
    const above = Math.max(least, Math.min(top, pad.top - TAG_GAP - height));
    const lowest = pad.bottom - 14 - height;
    const [[from, to], y] = ([[span(top, true), top], [span(top, false), top], [span(above, false), above], [span(lowest, true), lowest]] as const).find(([[a, b]]) => a <= b) ?? [span(lowest, true), lowest];
    return { x: Math.max(from, Math.min(to, at.x)), y: below ? y : y + height };
  }

  /** A press that did nothing: the reason is already there, so it only has to be noticed. */
  shakeTag(): void {
    if (!settings.now.lessShake) this.tag.animate([0, -7, 7, -4, 0].map((x) => ({ marginLeft: `${x}px` })), { duration: 220, easing: 'ease-out' });
  }

  /** The game has been left, or it is another one: nobody has been hit in it, and nothing said. */
  forget(): void {
    this.hurtLevel = this.struck = 0;
    this.hurt.style.opacity = '0';
    this.health.classList.remove('struck');
    this.toasts.replaceChildren();
    this.showPrompt(null);
    this.ring.hidden = true;
  }

  /** `find` is what the player is here to do now, in front of what is said about the signal. */
  onEvents(events: readonly SimEvent[], find: string = GOALS_MET.find): void {
    const { sim } = this;
    this.sayPicked(events);
    for (const e of events) {
      if (e.type === 'crafted') this.toast(`Made ${e.n > 1 ? `${e.n} × ` : ''}${ITEMS[e.item].name.toLowerCase()}`);
      if (e.type === 'packBack') {
        if (e.left) this.say(`Took ${things(e.took ?? 0)}. ${e.left} still here: ${STAYS[e.why ?? 'bagFull']}`, undefined, PICKUP.told);
        else this.toast(e.of === undefined ? 'You have your pack again' : `You have what ${e.of ? `${firstOf(e.of)} left` : 'was left here'}`);
      }
      if (e.type === 'entered' && e.left) this.toast(e.of === undefined ? 'Your pack is still in there' : `${e.of ? `${firstOf(e.of)}’s` : 'A'} bag is still in there`);
      if (e.type === 'signal' && e.first) {
        this.toast(signalWords(find, !sim || tells(sim.state.difficulty, 'beacon')), false, SIGNAL.explained);
        this.arrowWords = this.toasts.lastElementChild;
      }
      if (e.type === 'ruin') this.toast(`The ruined camp of ${e.name}`);
      if (e.type === 'reclaimed') this.toast(`This ${STRUCTURES[e.kind].name.toLowerCase()} is yours now`);
      if (e.type === 'masked') this.toast('Filter mask on: you can breathe');
      if (e.type === 'holdsBreath') this.toast('Something was left in there: hold your breath');
      if (e.type === 'hazard') this.toast(HAZARD_SAID[e.what]);
      if (e.type === 'burnedOut') this.toast(`Your ${ITEMS[e.item].name.toLowerCase()} burned out${e.next === e.item ? '. Next one lit' : e.next ? `. ${ITEMS[e.next].name} in hand` : ''}`);
      if (e.type === 'doused') this.toast(`The rain put out your torch${e.next ? `. ${ITEMS[e.next].name} in hand` : ''}`);
      if (e.type === 'need') this.toast(e.need === 'warmth' && e.level === 1 && this.rained ? COLD_AND_WET : NEED_TEXT[e.need].said[e.level - 1]!);
      if (e.type === 'fooled') this.toast('They go and look');
      if (e.type === 'unmoved') this.toast('They are not fooled');
      if (e.type === 'keptLeave') this.toast(e.told ? GAVE_UP.told : GAVE_UP.said, false, e.told ? PACK.toldFor : 0);
      if (e.type === 'shoot' && e.left === 0) this.toast('That was your last arrow');
      if (e.type === 'refused') this.refuse(e.why, e.item);
      if (e.type === 'spilled') this.toast(events.some((o) => o.type === 'pickup') ? 'The rest is on the ground' : 'No room: it is all on the ground');
      if (e.type === 'wardenTurn') this.toast(WARDEN_SAID[e.to], false, WARDEN.said);
      if (e.type === 'keptHit' && (this.barks = e.bark ? this.barks + 1 : 0) === WARDEN.told) this.toast(BARK, false, WARDEN.said);
      if (e.type === 'decided') this.toast(`${e.by} ${e.choice === 'silence' ? 'silenced the beacon. The mast is dark for good' : 'gave the beacon a voice. The mast is safe'}`, false, WARDEN.said);
      if (e.type === 'station' && e.station === 'tideScreen' && sim && poweredAt(sim, 'tidewell') === undefined) this.toast(SAID.dead, false, STATION_SAID);
      const says = e.type === 'station' && sim && stationSays(sim, e.station, e.job);
      // A thumb that taps on has just been told that and more, and may read it in peace.
      const told = says === 'safeLeft' && [...this.toasts.children].some((o) => o.textContent === SAID.safeFull);
      if (says && !told) this.toast(SAID[says], false, says === 'safeFull' ? SAFE.reads : STATION_SAID);
      if (e.type === 'lever' && !e.holds) this.toast(e.burns ? SAID.burns : SAID.drops, false, STATION_SAID);
      if (e.type === 'solved' && sim && canDo(sim, 'tideSun')) this.toast(SAID.night, false, STATION_SAID);
      if (e.type === 'hum') this.toast(SAID.hum, false, STATION_SAID);
      if (e.type === 'part' && sim) this.showRing(sim, e.part);
      if (e.type === 'wardenBack') this.toast('He goes back to the root');
      if (e.type !== 'playerHurt' && !(e.type === 'cough' && e.damage)) continue;
      if (flashes.steady) this.struck = STRUCK;
      else this.hurtLevel = 1;
    }
    const last = events.find((e) => e.type === 'refused');
    this.refused.now = last ? refusal(last.why, last.item) : '';
  }

  /** What is on the ring, for a moment, after something has come onto it or been fitted. What has just gone from it is shown as well, crossed out. */
  private showRing(sim: Sim, news: PartId): void {
    this.ring.innerHTML = `<div>${ringOf(sim, news)}</div>`;
    this.ring.hidden = false;
    // Counted by the browser, as with the messages, so that a slow frame does not take it away unseen.
    this.ring.firstElementChild!.addEventListener('animationend', () => (this.ring.hidden = this.marks.stale = true));
    this.marks.stale = true;
  }

  /** Blows at the Warden, one after the other, that have done next to nothing. */
  private barks = 0;

  /** What has come into the bag in one moment. A box that is taken down gives back up to seventeen things, so with more than two only the one there is most of is named. */
  private sayPicked(events: readonly SimEvent[]): void {
    const got = new Map<ItemId, number>();
    for (const e of events) if (e.type === 'pickup') got.set(e.item, (got.get(e.item) ?? 0) + e.n);
    const said = [...got].sort((a, b) => b[1] - a[1]).map(([item, n]) => `+${n} ${ITEMS[item].name}`);
    if (said.length > 2) this.toast(`${said[0]} and ${said.length - 1} other things`);
    else for (const text of said) this.toast(text);
  }

  private refuse(cause: Obstacle, item?: ItemId): void {
    const why = refusal(cause, item);
    const now = performance.now();
    if (why === this.refused.now || (why === this.refused.why && now - this.refused.at < REPEAT)) return;
    this.refused = { now: why, why, at: now };
    this.toast(why);
    if (cause in BARRIERS) this.onBarred();
  }

  /**
   * With `radio` it is about the radio in the pack: it has the sign of its trace, and stays longer. `ms` is for something else that is said only once in a game and stays that long.
   */
  toast(text: string, radio = false, ms = 0): void {
    this.say(text, radio ? 'radio' : undefined, ms, ms > 0);
  }

  /** What to do now that one of the blind has heard the player. It stays as long as what is said about the radio, and longer than anything else that is there. */
  heard(text: string): void {
    this.say(text, 'ear');
  }

  private say(text: string, sign?: 'radio' | 'ear', ms = 0, once = false): void {
    const el = document.createElement('div');
    el.className = sign ? `toast ${sign}` : once ? 'toast once' : 'toast';
    if (ms) el.style.animationDuration = `${ms}ms`;
    el.textContent = text;
    // What is explained counts from the last time: whoever runs out of the last room and back in would read the same line twice, one above the other.
    if (once) for (const old of [...this.toasts.children]) if (old.textContent === text) {
      old.remove();
      // It is there already, so it does not fade in once more: under a thumb that taps on nobody could read it. That takes the first tenth in style.css.
      el.style.animationDelay = `${-ms / 10}ms`;
    }
    if (sign) el.insertAdjacentHTML('afterbegin', icon(sign));
    this.toasts.append(el);
    this.trim();
    this.marks.stale = true;
    // Not after a time of its own: that would run while a slow frame keeps the message from being drawn, and take it away half read or before it was ever seen.
    el.addEventListener('animationend', () => {
      el.remove();
      // There may be room for a prompt again.
      this.marks.stale = true;
    });
  }

  /** Whether something other than the talk of the Kept is being explained. Their own lines come far enough apart. */
  get explains(): boolean {
    return this.toasts.querySelector('.once') !== null;
  }

  /** Whether something is there to be read that is said only once. */
  get instructs(): boolean {
    return this.toasts.querySelector('.once, .radio, .ear') !== null;
  }

  /** Whether any message is there. */
  get speaks(): boolean {
    return this.toasts.childElementCount > 0;
  }

  /** What a new player can do next, above the messages, and a ring around the button that it speaks of. Null takes it away. */
  showPrompt(id: PromptId | null): void {
    if (id === this.asked) return;
    this.asked = id;
    if (id) this.prompt.firstElementChild!.textContent = PROMPTS[id].text;
    this.marks.stale = true;
    this.trim();
  }

  /** The game stands still, whatever the reason. What is said only once waits for as long, and is not lost behind a page. */
  still(on: boolean): void {
    this.root.classList.toggle('still', on);
    this.marks.still(on);
  }

  /** Lets the oldest messages go if there is no room for all. What is said only once in a game goes after the others, and the newest always stays, unless what to do about the blind would have to go for it. */
  private trim(): void {
    const { children } = this.toasts;
    this.prompt.hidden = !this.asked;
    if (children.length) {
      // On the lowest phones the quick button is right below them.
      const [box, quick] = [this.toasts, this.quick].map((e) => e.getBoundingClientRect()) as [DOMRect, DOMRect];
      const room = quick.width && quick.left < box.right && quick.right > box.left ? Math.min(MESSAGE_ROOM, quick.top - this.middle.getBoundingClientRect().top - 12) : MESSAGE_ROOM;
      while (children.length > 3 || (children.length > 1 && this.toasts.offsetHeight > room)) {
        const all = [...children];
        const old = all.slice(0, -1);
        const spare = (...signs: string[]) => old.find((e) => !signs.some((s) => e.classList.contains(s)));
        (spare('radio', 'once', 'ear') ?? spare('ear') ?? all.at(-1)!).remove();
      }
      // No message goes for a prompt: it is still true when they have gone, and is there again then.
      if (this.prompt.offsetHeight + this.toasts.offsetHeight > room) this.prompt.hidden = true;
    }
    // No ring without the words that belong to it.
    this.root.dataset.points = (this.asked && !this.prompt.hidden && PROMPTS[this.asked].points) || '';
  }

  /** A message is gone after two seconds, but this can matter for the whole evening. The pause button above it leads to what can be done. */
  showUnsaved(on: boolean): void {
    if (this.unsaved.hidden !== on) return;
    this.unsaved.hidden = !on;
    this.marks.stale = true;
  }

  /** Points at something that cannot be seen. Screen directions are right and up. `ms` if the mark is to stay for another time than it does by its look, `spoken` if words that are there speak of it. */
  cue(right: number, up: number, look: MarkLook = 'call', ms?: number, spoken?: boolean): void {
    this.marks.add(right, up, look, ms, spoken);
  }

  /** Whether there is room for the arrow of the signal beside the words that speak of it, and beside everything else that is there. */
  hasRoomForArrow(right: number, up: number, find: string): boolean {
    const words = make(`<div class="toast once"></div>`);
    words.textContent = signalWords(find, true);
    this.toasts.append(words);
    const room = this.marks.hasRoom(right, up, 'beacon');
    words.remove();
    return room;
  }

  /** What was heard on another map is nowhere on this one, and words about an arrow make no sense without it. */
  leaveMap(): void {
    this.marks.clear();
    this.arrowWords?.remove();
    this.arrowWords = null;
  }

  showStats(s: FrameStats | null, more = ''): void {
    this.readout.hidden = !s;
    if (!s) return;
    this.readout.textContent = [
      `${s.fps.toFixed(0)} fps  ${s.frame.toFixed(1)} ms  worst ${s.worst.toFixed(0)}  work ${s.work.toFixed(1)}`,
      `${s.calls} calls  ${(s.triangles / 1000).toFixed(0)}k tris  ${(s.textureBytes / 2 ** 20).toFixed(0)} MB`,
      s.quality,
      `cap ${s.capped ? CAP : 'off'}, screen asks ${s.asked.toFixed(0)}`,
      ...(more ? [more] : []),
    ].join('\n');
  }
}

export { make };
