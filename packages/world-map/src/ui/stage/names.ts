import { WANDERER } from '@daoyuan/world-map/atlas';
import { LAND_NAMES, markOf } from '../art/sites';
import { markedness } from '../life/atmosphere';
import { clamp, smooth } from '../math';
import type { View } from '../render/look';
import type { Camera } from './camera';
import { MARK, meets, nameOffset, placeNames, type Box, type Size } from './labels';
import type { Overlays } from './overlays';

const LABELS_EVERY_MS = 110;
/** Milliseconds after a movement at which the names go back to their best sides. */
const RESTS_AFTER = 260;
/** CSS pixels per 亿里 from which a place fills enough of the stage for its mark to say more. */
const CLOSE_FROM = 0.85;
/** How far beyond the stage a mark is still moved along, in CSS pixels. */
const BEYOND = { x: 60, y: 40 };
/** Steps of a CSS pixel in which marks move. */
const STEPS = 8;
/** Width of a land, in 亿里, by which its name is measured. */
const LAND_WIDTH = 3000;
/** The smallest a land's name gets, in CSS pixels, and the least of its opacity at which it reads. */
const [LEAST_LAND_NAME, LEAST_OPACITY] = [14, 0.3];
/** How much farther the chosen mark, which is larger, keeps a name beside it, in CSS pixels. */
const CHOSEN_GAP = { mini: 6, full: 10 };
/** CSS pixels per 亿里 from which the minimap, and a stage that still grows out of it, has room for more marks than the chosen one. */
const MINIMAP_MARKS_FROM = 0.05;
/** A mark without a name is a point this large, in CSS pixels; it hides where it would touch a named one or its name. */
const POINT = { width: 5, height: 5 };

/** What the page knows of the locations: how many live at each, and which are chosen. */
export type Choice = Readonly<{ people: ReadonlyMap<string, number>; chosen: ReadonlySet<string> }>;

export type Names = Readonly<{
  /** The chosen places are always named and marked. After them come those where most of the characters live. Where nobody lives, a name shows only while it is pointed at. */
  heed(choice: Choice): void;
  /** Keeps every name and mark where the camera shows its spot. Only over a painting, which has lights, do the marks step back from afar. */
  place(now: number, clock: number, movedAt: number, painted: boolean): void;
  /** Measures the names anew: the stage, or what lies over it, has changed. */
  arrange(overlays: Overlays): void;
  /** Shows the name of what the reader points at, be it in the picture, and lets go of the last. Tells whether it is another one than before. */
  point(id: string | null): boolean;
  /** Whether the view is far enough away for the lands to be named, which outgrow the stage when it comes closer. */
  readonly far: boolean;
}>;

/**
 * Keeps the names at their places. The stage holds the marks (`data-mark`) and the lands' names (`data-land`),
 * which React renders and never moves.
 */
export function createNames(stage: HTMLElement, camera: Camera): Names {
  const marks = [...stage.querySelectorAll<HTMLElement>('[data-mark]')].map((element) => ({ element, id: element.dataset.mark ?? '', name: element.querySelector<HTMLElement>('[data-name]') }));
  const lands = [...stage.querySelectorAll<HTMLElement>('[data-land]')].map((element) => {
    const id = element.dataset.land ?? '';
    return { element, id, at: LAND_NAMES[id] };
  });
  /** The only mark that moves while the view rests. */
  const drifting = marks.find(({ id }) => id === WANDERER);

  /** What elements measure. Asking lays the page out, so it is asked once and before anything is moved. */
  const measures = new Map<HTMLElement, Size>();
  const measure = (element: HTMLElement | null): Size => {
    if (!element) return { width: 0, height: 0 };
    let known = measures.get(element);
    if (!known) {
      known = { width: element.offsetWidth, height: element.offsetHeight };
      measures.set(element, known);
    }
    return known;
  };
  let { mini, tools, tale }: Overlays = { mini: false, tools: [], tale: null };
  let leastShrink = 1;
  let slots = new Map<string, number | null>();
  let [placedAt, close] = [0, false];
  /** How far the marks have come out of the lights. */
  let nearness: number | undefined;
  let { people, chosen }: Choice = { people: new Map(), chosen: new Set() };
  /** The view that everything was last placed in. */
  let placedIn: View | null = null;
  let pointed: HTMLElement | undefined;
  // A name shows once it has its place.
  for (const { element } of marks) element.setAttribute('data-nameless', '');

  function measureAll() {
    leastShrink = Math.min(1, LEAST_LAND_NAME / parseFloat(getComputedStyle(lands[0].element).fontSize));
    for (const { element } of lands) measure(element);
    for (const { name } of marks) measure(name);
  }

  /** What is always named: the chosen one, and what the reader points at or has come to with the keyboard. */
  const active = ({ id, element }: Readonly<{ id: string; element: HTMLElement }>) => chosen.has(id) || element === pointed || element.matches(':focus-visible');
  /** Whether a name takes room on the map: somebody lives there, or it is chosen. Any other shows only while it is `active`, over what is there. */
  const settled = (id: string) => people.has(id) || chosen.has(id);
  /** No name stands under the inscription. */
  const untold = (x: number, y: number) => !tale || !meets({ x, y, width: 0, height: 0 }, tale);
  /** Moves a land's name to the left of a tool it would run under. */
  const clearOfTools = (x: number, y: number, size: Size) => tools.reduce((free, tool) => (meets({ x: free, y, ...size }, tool) ? tool.x - (tool.width + size.width) / 2 : free), x);

  /** How much shows of the lands' names. They fade as a land outgrows the stage and its places take over. */
  function opacityOfLands() {
    const width = LAND_WIDTH * camera.view.scale;
    return clamp((1.25 - width / Math.max(camera.size.width, 480)) / 0.45) * clamp((width - 50) / 40);
  }

  function moveLands(): readonly Box[] {
    const { view, size } = camera;
    // From far away a land's name shrinks with its land, down to a size that still reads.
    const shrink = clamp((LAND_WIDTH * view.scale * 0.66) / Math.max(1, measure(lands[0].element).width), leastShrink, 1);
    const opacity = opacityOfLands();
    return lands.flatMap(({ element, id, at }) => {
      const box = measure(element);
      const [painted, paintedY] = camera.at(at);
      // A name whose spot is in sight is never cut off.
      const y = clamp(paintedY, box.height * shrink / 2, size.height - box.height * shrink / 2);
      const x = clearOfTools(clamp(painted, box.width * shrink / 2, size.width - box.width * shrink / 2), y, box);
      const shown = opacity > LEAST_OPACITY && painted > 0 && painted < size.width && paintedY > 0 && paintedY < size.height && untold(x, y);
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${shrink})`;
      element.style.opacity = String(opacity);
      element.toggleAttribute('data-away', !shown);
      element.toggleAttribute('data-nameless', !settled(id) && !active({ id, element }));
      return shown && settled(id) ? [{ x, y, width: box.width * 0.86 * shrink, height: box.height * shrink }] : [];
    });
  }

  /** Moves a mark to where the camera shows its spot, in steps that nobody sees: 天机阁 drifts by far less in a frame, and the page would work out its styles for each of them. */
  function follow({ id, element }: typeof marks[number], clock: number) {
    const at = markOf(id, clock);
    if (!at) return null;
    const [x, y] = camera.at(at);
    element.style.transform = `translate(${Math.round(x * STEPS) / STEPS}px, ${Math.round(y * STEPS) / STEPS}px)`;
    return { x, y };
  }

  function moveMarks(clock: number) {
    const { size, view } = camera;
    const sparse = (mini || camera.growing) && view.scale < MINIMAP_MARKS_FROM;
    return marks.flatMap((mark) => {
      const spot = follow(mark, clock);
      if (!spot) return [];
      const { x, y } = spot;
      const inside = x > -BEYOND.x && y > -BEYOND.y && x < size.width + BEYOND.x && y < size.height + BEYOND.y
        // On its way to a new size the stage takes the chosen mark past the inscription, which is not to be seen yet.
        && (untold(x, y) || (camera.growing && chosen.has(mark.id))) && (!sparse || active(mark));
      mark.element.toggleAttribute('data-away', !inside);
      return inside ? [{ ...mark, x, y, ...measure(mark.name) }] : [];
    });
  }

  return {
    heed(choice) {
      ({ people, chosen } = choice);
      placedAt = 0;
    },
    place(now, clock, movedAt, painted) {
      // In a view that rests the names are only looked at now and then: a page whose elements stay is not laid out again.
      if (camera.view === placedIn && now - placedAt < LABELS_EVERY_MS) {
        if (drifting && !drifting.element.hasAttribute('data-away')) follow(drifting, clock);
        return;
      }
      placedIn = camera.view;
      const near = painted ? markedness(camera.view.scale) : 1;
      if (near !== nearness) {
        nearness = near;
        stage.toggleAttribute('data-lights', near < 0);
        stage.style.setProperty('--grown', String(smooth(near)));
      }
      if ((camera.view.scale > CLOSE_FROM) !== close) {
        close = !close;
        stage.toggleAttribute('data-close', close);
        measures.clear();
      }
      if (measures.size === 0) measureAll();
      const reserved = moveLands();
      const seen = moveMarks(clock);
      if (now - placedAt < LABELS_EVERY_MS) return;
      placedAt = now;
      const weight = ({ id }: typeof seen[number]) => (chosen.has(id) ? Infinity : people.get(id) ?? 0);
      const marked = seen.sort((a, b) => weight(b) - weight(a) || 0).map((mark) => ({ ...mark, always: active(mark) }));
      slots = placeNames(marked.filter(({ id, always }) => always || settled(id)), [...tools, ...tale ? [tale] : [], ...reserved], { previous: slots, moving: now - movedAt < RESTS_AFTER, stage: camera.size });
      const taken = marked.flatMap(({ id, x, y, width, height }): Box[] => {
        const slot = slots.get(id) ?? null;
        return slot === null ? [] : [{ x, y, ...MARK }, { x: x + nameOffset(slot, width), y, width, height }];
      });
      for (const { id, element, x, y, width } of seen) {
        const slot = slots.get(id) ?? null;
        element.toggleAttribute('data-nameless', slot === null);
        element.toggleAttribute('data-covered', slot === null && taken.some((other) => meets({ x, y, ...POINT }, other)));
        if (slot === null) continue;
        const offset = nameOffset(slot, width);
        const side = Math.sign(offset);
        const push = chosen.has(id) ? CHOSEN_GAP[mini ? 'mini' : 'full'] : 0;
        element.style.setProperty('--side', String(side));
        element.style.setProperty('--dx', `${offset + side * push}px`);
      }
    },
    arrange(overlays) {
      ({ mini, tools, tale } = overlays);
      measures.clear();
      placedAt = 0;
    },
    point(id) {
      const next = [...marks, ...lands].find((each) => each.id === id)?.element;
      if (next === pointed) return false;
      pointed?.removeAttribute('data-pointed');
      next?.setAttribute('data-pointed', '');
      pointed = next;
      placedAt = 0;
      return true;
    },
    get far() { return opacityOfLands() > LEAST_OPACITY; },
  };
}
