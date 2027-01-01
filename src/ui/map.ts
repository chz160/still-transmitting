import type { Region } from '../data/needs.ts';
import { BARRIERS, MAP_CELL, PLACES, type PlaceId } from '../data/places.ts';
import { REGIONS } from '../data/regions.ts';
import { screenToWorld, worldToScreen } from '../render/direction.ts';
import { GROUND, WATER } from '../render/palette.ts';
import { restsOf, whereIs, type Rest } from '../sim/journal.ts';
import type { Fallen } from '../sim/types.ts';
import { stationsSeen } from '../sim/systems/puzzles.ts';
import { isSeen, mapWidth } from '../sim/systems/places.ts';
import { shutBy } from '../sim/systems/ways.ts';
import { toPlace } from '../sim/world/island.ts';
import { G, heightAt, regionAt, SEA, type Area } from '../sim/world/area.ts';
import { make } from './hud.ts';
import type { Shell, Tab } from './menu.ts';
import { placeNames, type Point } from './names.ts';

/** Room around what is known, for half a mark, in CSS px. */
const RIM = 26;
/** The least that the map shows in every direction, in metres. The first few steps would fill it otherwise. */
const LEAST = 36;
/** A region gets its name on the map once so many of its squares are known. With one or two, the name would be larger than the place. */
const NAMED_FROM = 6;
/** Between the middles of two marks, in CSS px. */
const APART = 20;
/** Under the mark of a place: how far below its middle, and from one to the next. And from how many metres beside the place on a station has its ring where it stands. */
const RINGS = { below: 18, apart: 14, own: 4 };
/** One small ring for each of the stations there that somebody has been at, and a full dot once there is nothing more to do at it. Those of one place stand so near that they would lie on the same spot. */
const worked = (spots: readonly { finished: boolean }[]): string =>
  spots.length ? `<span class="worked">${spots.map(({ finished }) => `<i${finished ? ' class="finished"' : ''}></i>`).join('')}</span>` : '';
/** How far out at sea a name may stand, and how finely the land nearest to it is looked for, in CSS px. */
const AT_SEA = 60;
const FINE = 1;
/** Being so much nearer to another region, in CSS px, is hardly seen: the name lies on the line between the two. Only for a name that has no better place. */
const AS_NEAR = 2;

const rgb = (hex: number) => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255] as const;

/** Where the island has been explored, and what was found there. Turned like the picture in the game, so that up here is up there. */
export class MapTab implements Tab {
  readonly id = 'map';
  readonly label = 'Map';
  readonly icon = 'map';
  readonly list = make('<div class="map"></div>');
  readonly panel = make('<div class="about"></div>');
  private canvas = document.createElement('canvas');
  private chosen: string | null = null;
  /** What the canvas shows. */
  private painted = '';
  /** The regions of the land around a point, for those that were asked for on this map. */
  private lies = new Map<string, Region[]>();
  /** CSS px to a metre, the middle of the list, and what lies there on the map in metres. */
  private view = { scale: 1, x: 0, y: 0, yaw: 0, midX: 0, midY: 0 };

  constructor(private shell: Shell) {
    this.list.append(this.canvas);
    // The page is laid out anew when the phone's bars come and go.
    new ResizeObserver(() => this.list.isConnected && this.draw()).observe(this.list);
  }

  /** Opens at the remains of the survivor with this number. */
  choose(nth: number): void {
    this.chosen = this.rests[0] && (this.rests.find((o) => o.of.nth === nth) ?? this.rests[0]).id;
  }

  /** Where those lie whose journals have been read, by what those say. A place under the ground is marked at the way in. */
  private get rests(): (Rest & { id: string; of: Fallen })[] {
    const { area, state } = this.shell.sim;
    if (area.cave) return [];
    return state.fallen.filter((of) => of.journal.read).flatMap((of) => restsOf(this.shell.sim, of).filter((o) => o.area === area.id).map((o, i) => ({ ...o, of, id: `rest ${of.nth} ${i}` })));
  }

  /** Everything that can be chosen, one after the other. */
  private get marks(): { id: string; x: number; y: number }[] {
    const { found } = this.known;
    return [...found.flatMap((id) => this.shell.sim.area.places.find((p) => p.id === id) ?? []), ...this.rests];
  }

  caption(): string {
    return this.known.seen ? 'Up is the way you look' : 'There is no map of this place';
  }

  private get known() {
    const { area, state } = this.shell.sim;
    // What is known is the island. A cave lies on another map, and there is none of it.
    return area.cave ? { region: null, seen: '', found: [], clues: [] } : state.known;
  }

  open(): void {
    this.update();
  }

  release(): void {}

  /** Starts at where the player is, not at a mark from last time. */
  begin(): void {
    this.chosen = null;
  }

  update(): void {
    this.draw();
    this.tell();
  }

  /** Fits what is known into the page. The size of the land is not to be seen from this, nor on which side the rest of it lies. */
  private fit(a: Area, w: number, h: number): void {
    const yaw = this.shell.yaw();
    const wide = mapWidth(a);
    let [left, right, down, up] = [Infinity, -Infinity, Infinity, -Infinity];
    const { seen } = this.known;
    for (let cell = 0; seen && cell < wide * wide; cell++) {
      const [x, y] = [((cell % wide) + 0.5) * MAP_CELL, (Math.floor(cell / wide) + 0.5) * MAP_CELL];
      // The open sea may lie beyond the edge.
      if (!isSeen(seen, cell) || (a.height[Math.floor(y) * a.w + Math.floor(x)] ?? 0) < SEA - 1) continue;
      const at = worldToScreen(x, y, yaw);
      [left, right, down, up] = [Math.min(left, at.right), Math.max(right, at.right), Math.min(down, at.up), Math.max(up, at.up)];
    }
    if (left <= right) {
      for (const o of this.rests) {
        const at = worldToScreen(o.x, o.y, yaw);
        [left, right, down, up] = [Math.min(left, at.right), Math.max(right, at.right), Math.min(down, at.up), Math.max(up, at.up)];
      }
    }
    if (left > right) left = right = down = up = 0;
    const mid = screenToWorld((left + right) / 2, (down + up) / 2, yaw);
    const scale = Math.min((w / 2 - RIM) / Math.max(LEAST, (right - left) / 2), (h / 2 - RIM) / Math.max(LEAST, (up - down) / 2));
    this.view = { scale, x: w / 2, y: h / 2, yaw, midX: mid.x, midY: mid.y };
  }

  /** From metres on the map to CSS px in the list. */
  private spot(x: number, y: number): { x: number; y: number } {
    const { right, up } = worldToScreen(x - this.view.midX, y - this.view.midY, this.view.yaw);
    return { x: this.view.x + right * this.view.scale, y: this.view.y - up * this.view.scale };
  }

  /** And back. */
  private place(x: number, y: number): { x: number; y: number } {
    const d = screenToWorld((x - this.view.x) / this.view.scale, (this.view.y - y) / this.view.scale, this.view.yaw);
    return { x: this.view.midX + d.x, y: this.view.midY + d.y };
  }

  private draw(): void {
    const { sim } = this.shell;
    const a = sim.area;
    const [w, h] = [this.list.clientWidth, this.list.clientHeight];
    if (!w || !h) return;
    this.fit(a, w, h);
    this.paint(a, w, h);

    const { seen, found } = this.known;
    const p = sim.state.player;
    const put = (html: string, at: { x: number; y: number }) => {
      const el = make(html);
      el.style.transform = `translate(${Math.round(at.x)}px, ${Math.round(at.y)}px)`;
      return el;
    };
    const marks: HTMLElement[] = [];
    const taken = [this.spot(p.x, p.y)];
    const below: Point[] = [];
    if (seen) {
      for (const place of a.places) {
        if (!found.includes(place.id)) continue;
        const { name, cave } = PLACES[place.id];
        const at = this.spot(place.x, place.y);
        const all = stationsSeen(sim).filter((s) => s.place === place.id).map((s) => ({ ...s, at: a.stations.find((o) => o.id === s.id) }));
        const away = all.filter((s) => s.at && toPlace(place, s.at.x, s.at.y) > RINGS.own);
        const spots = all.filter((s) => !away.includes(s));
        marks.push(put(`<button class="pin${cave ? ' cave' : ''}" data-place="${place.id}" aria-label="${name}" aria-pressed="${place.id === this.chosen}">${worked(spots)}</button>`, at));
        taken.push(at);
        // The rings below it are to be seen as well.
        spots.forEach((_, i) => below.push({ x: at.x + (i - (spots.length - 1) / 2) * RINGS.apart, y: at.y + RINGS.below }));
        for (const s of away) {
          const spot = this.spot(s.at!.x, s.at!.y);
          // With the map turned the other way they lie where the rings of the place are.
          while (below.some((o) => Math.hypot(o.x - spot.x, o.y - spot.y) < RINGS.apart)) spot.x += RINGS.apart;
          marks.push(put(`<span class="away" data-of="${s.id}">${worked([s])}</span>`, spot));
          below.push(spot);
        }
      }
      for (const o of this.rests) {
        const at = this.spot(o.x, o.y);
        // Two marks at one place would look like one.
        while (taken.slice(1).some((t) => Math.hypot(t.x - at.x, t.y - at.y) < APART)) at.x += APART;
        marks.push(put(`<button class="pin rest" data-place="${o.id}" aria-label="${o.of.name}" aria-pressed="${o.id === this.chosen}"></button>`, at));
        taken.push(at);
      }
      const { right, up } = worldToScreen(Math.cos(p.facing), Math.sin(p.facing), this.view.yaw);
      const turn = Math.atan2(right, up);
      marks.push(put(`<span class="me" role="img" aria-label="You are here"><svg viewBox="0 0 24 24" style="rotate:${turn.toFixed(2)}rad"><path d="M12 2 20 21 12 16.500 4 21z" fill="#fff" stroke="#0c1518" stroke-width="2.500" stroke-linejoin="round"/></svg></span>`, this.spot(p.x, p.y)));
      const n = worldToScreen(0, -1, this.view.yaw);
      taken.push({ x: w - 32, y: 32 });
      marks.push(put(`<span class="north" role="img" aria-label="North"><i style="transform:rotate(${Math.atan2(n.right, n.up).toFixed(3)}rad)"></i>N</span>`, { x: w - 32, y: 32 }));
    }
    this.list.replaceChildren(this.canvas, ...marks);
    if (seen) this.write(a, seen, [...taken, ...below], w, h);
  }

  /**
   * The names of the regions, among the marks. On the smallest phones there may be no room for all of them. One that covered a mark could not be read, and neither
   * could the mark. So it is left out, and the panel says where each mark is. The region where the player stands always has its name.
   */
  private write(a: Area, seen: string, marks: Point[], w: number, h: number): void {
    const names = this.names(a, seen).map(([region, mid]) => {
      const { name } = REGIONS[region];
      const el = make(`<span class="name">${name}</span>`);
      this.canvas.after(el);
      const shapes = [false, ...(name.includes(' ') ? [true] : [])].map((two) => {
        el.classList.toggle('two', two);
        return { halfW: el.offsetWidth / 2, halfH: el.offsetHeight / 2 };
      });
      return { region, el, shapes, mid: this.spot(mid.x, mid.y), owns: (x: number, y: number) => this.nearest(a, seen, x, y)[0] === region, borders: (x: number, y: number) => this.nearest(a, seen, x, y).includes(region) };
    });
    const spots = placeNames(names, marks, w, h, names.findIndex(({ region }) => region === this.known.region));
    names.forEach(({ el }, i) => {
      const s = spots[i];
      if (!s) return el.remove();
      el.classList.toggle('two', s.shape === 1);
      el.style.transform = `translate(${(s.x - s.halfW).toFixed(1)}px, ${(s.y - s.halfH).toFixed(1)}px)`;
    });
  }

  /** The region of the known land that a point in the list is on, or that is nearest to it, and then any that is as good as that near. */
  private nearest(a: Area, seen: string, x: number, y: number): Region[] {
    const key = `${x.toFixed(1)},${y.toFixed(1)}`;
    let found = this.lies.get(key);
    if (found !== undefined) return found;
    found = [];
    let far = AT_SEA;
    for (let r = 0; r <= far; r += FINE) {
      const steps = Math.max(1, Math.ceil((2 * Math.PI * r) / (2 * FINE)));
      for (let i = 0; i < steps; i++) {
        const ang = (i / steps) * 2 * Math.PI;
        const on = this.place(x + Math.cos(ang) * r, y + Math.sin(ang) * r);
        const [cx, cy] = [Math.floor(on.x / MAP_CELL), Math.floor(on.y / MAP_CELL)];
        if (on.x < 0 || on.y < 0 || on.x >= a.w || on.y >= a.h || !isSeen(seen, cy * mapWidth(a) + cx) || heightAt(a, Math.floor(on.x), Math.floor(on.y)) < SEA) continue;
        const region = regionAt(a, on.x, on.y);
        if (!found.includes(region)) found.push(region);
        far = Math.min(far, r + AS_NEAR);
      }
    }
    this.lies.set(key, found);
    return found;
  }

  /** The middle of what is known of each region. */
  private names(a: Area, seen: string) {
    const sums = new Map<Region, { x: number; y: number; n: number }>();
    const wide = mapWidth(a);
    for (let cell = 0; cell < wide * wide; cell++) {
      if (!isSeen(seen, cell)) continue;
      const [x, y] = [((cell % wide) + 0.5) * MAP_CELL, (Math.floor(cell / wide) + 0.5) * MAP_CELL];
      if ((a.height[Math.floor(y) * a.w + Math.floor(x)] ?? 0) < SEA - 1) continue;
      const region = regionAt(a, x, y);
      const s = sums.get(region) ?? { x: 0, y: 0, n: 0 };
      sums.set(region, { x: s.x + x, y: s.y + y, n: s.n + 1 });
    }
    return [...sums].filter(([, s]) => s.n >= NAMED_FROM).map(([region, s]) => [region, { x: s.x / s.n, y: s.y / s.n }] as const);
  }

  /** One look at the ground for each pixel. Squares that nobody has seen stay as they are, whatever is there. */
  private paint(a: Area, w: number, h: number): void {
    const { seen, found } = this.known;
    const sharp = Math.min(2, window.devicePixelRatio || 1);
    // The ground is a lot of work, and tapping a mark does not change it.
    const now = [seen, found.length, w, h, sharp, this.view.yaw, this.view.scale, this.view.midX, this.view.midY, a.id].join();
    if (now === this.painted) return;
    this.painted = now;
    this.lies.clear();
    const [cw, ch] = [Math.round(w * sharp), Math.round(h * sharp)];
    this.canvas.width = cw;
    this.canvas.height = ch;
    if (!seen) return;
    const ctx = this.canvas.getContext('2d')!;
    const img = ctx.createImageData(cw, ch);
    const wide = mapWidth(a);
    const known = (cx: number, cy: number) => (cx >= 0 && cy >= 0 && cx < wide && cy < wide && isSeen(seen, cy * wide + cx) ? 1 : 0);
    const solid = new Set<number>();
    for (const p of a.places) {
      if (!found.includes(p.id)) continue;
      for (let y = Math.floor(p.y - p.half.y); y < p.y + p.half.y; y++) for (let x = Math.floor(p.x - p.half.x); x < p.x + p.half.x; x++) if (a.solid[y * a.w + x]) solid.add(y * a.w + x);
    }
    for (let j = 0; j < ch; j++) {
      for (let i = 0; i < cw; i++) {
        const { x, y } = this.place(i / sharp, j / sharp);
        const [cx, cy] = [Math.floor(x / MAP_CELL), Math.floor(y / MAP_CELL)];
        if (!known(cx, cy)) continue;
        // Corners of the known part are rounded off.
        const [fx, fy] = [x / MAP_CELL - 0.5, y / MAP_CELL - 0.5];
        const [ox, oy] = [Math.floor(fx), Math.floor(fy)];
        const [tx, ty] = [fx - ox, fy - oy];
        const near = (known(ox, oy) * (1 - tx) + known(ox + 1, oy) * tx) * (1 - ty) + (known(ox, oy + 1) * (1 - tx) + known(ox + 1, oy + 1) * tx) * ty;
        if (near < 0.45) continue;
        const at = Math.floor(y) * a.w + Math.floor(x);
        const g = a.ground[at]!;
        const height = a.height[at]!;
        let c: readonly number[] = g === G.deep ? rgb(WATER.deep) : g === G.shallow ? rgb(WATER.shallow) : rgb(GROUND[g]!.top[0]);
        // Lighter the higher it is, with a dark line under every ledge.
        let light = g <= G.shallow ? 1 : 0.86 + (height - SEA) * 0.02;
        if (a.height[at - a.w - 1]! > height + 1 || a.height[at - a.w]! > height + 1 || a.height[at - 1]! > height + 1) light *= 0.62;
        if (solid.has(at)) [c, light] = [[52, 42, 38], 1];
        const k = (j * cw + i) * 4;
        for (let b = 0; b < 3; b++) img.data[k + b] = c[b]! * light;
        img.data[k + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  private tell(): void {
    const { found, region, seen } = this.known;
    let says: string;
    const rest = this.rests.find((o) => o.id === this.chosen);
    if (rest) {
      const { at, bag, of, other, remains } = rest;
      const where = whereIs(at);
      const beside = other === 'player' ? 'The bag here is yours.' : other ? 'The bag here is somebody else’s.' : 'There is no bag here.';
      const lies = remains ? (bag ? 'The remains lie here, with the bag beside them.' : `The remains lie here. ${beside}`) : 'Another bag that this survivor lost is here.';
      says = `<h2>${of.name}</h2><p>${where[0]!.toUpperCase()}${where.slice(1)}</p><p>${lies}</p>`;
    } else if (this.chosen) {
      const id = this.chosen as PlaceId;
      const { name, about, region: where } = PLACES[id];
      const shut = shutBy(this.shell.sim, id);
      says = `<h2>${name}</h2><p>${REGIONS[where].name}</p><p>${about}${shut ? ` ${BARRIERS[shut].shut}` : ''}</p>${stationsSeen(this.shell.sim).some((s) => s.place === id && !s.finished) ? '<p>There is still something to do here.</p>' : ''}`;
    } else {
      says = !seen ? '<h2>No map</h2>' : `<h2>${region ? REGIONS[region].name : 'The island'}</h2><p>You are here.</p><p>${found.length ? 'Tap a mark to see what you found there.' : 'Places that you find are marked here.'}</p>`;
    }
    this.panel.innerHTML = `<div class="scroll">${says}</div>`;
    if (this.marks.length) this.panel.append(make('<div class="acts"><div class="pair"><button class="go quiet" data-step="-1" aria-label="Place before">Back</button><button class="go quiet" data-step="1" aria-label="Next place">Next</button></div></div>'));
  }

  press(b: HTMLElement): void {
    const all = this.marks.map((o) => o.id);
    if (b.dataset.place) {
      const id = b.dataset.place;
      this.chosen = id === this.chosen ? this.beside(id) : id;
    } else if (b.dataset.step) {
      const at = this.chosen ? all.indexOf(this.chosen) : b.dataset.step === '1' ? -1 : 0;
      this.chosen = all[(at + Number(b.dataset.step) + all.length) % all.length]!;
    } else return;
    this.shell.sound('tap');
    this.update();
  }

  /** On a small phone two marks can lie under one thumb. Another tap goes on to the other one, or puts the page back as it was. */
  private beside(id: string): string | null {
    const all = this.marks;
    const from = all.find((p) => p.id === id)!;
    const far = (p: { x: number; y: number }) => Math.hypot(p.x - from.x, p.y - from.y) * this.view.scale;
    return all.filter((p) => p.id !== id && far(p) < 40).sort((p, q) => far(p) - far(q))[0]?.id ?? null;
  }
}
