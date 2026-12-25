import { WANDERER } from '@daoyuan/world-map/atlas';
import { LAND_NAMES, markOf } from '../art/sites';
import { markedness } from '../life/atmosphere';
import { smooth } from '../life/living';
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

const isChosen = (element: HTMLElement) => element.getAttribute('aria-pressed') === 'true';
/** The marks that are always named: the chosen one, and what the reader points at or has come to with the keyboard. */
const ACTIVE = '[aria-pressed="true"], [data-pointed], :focus-visible';
const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

export type Names = Readonly<{
  /** Keeps every name and mark where the camera shows its spot. Only over a painting, which has lights, do the marks step back from afar. */
  place(now: number, clock: number, movedAt: number, painted: boolean): void;
  /** Measures the names anew: the stage, or what lies over it, has changed. */
  arrange(overlays: Overlays): void;
  /** Shows the name of what the reader points at, be it in the picture, and lets go of the last. */
  point(id: string | null): void;
  /** Whether the view is far enough away for the lands to be named, which outgrow the stage when it comes closer. */
  readonly far: boolean;
  /** The places whose marks stay when the others step back for the lights: the chosen ones. */
  readonly marked: readonly string[];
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
  let chosen: readonly string[] = [];
  /** The view that everything was last placed in. */
  let placedIn: View | null = null;
  let pointed: HTMLElement | undefined;

  function measureAll() {
    leastShrink = Math.min(1, LEAST_LAND_NAME / parseFloat(getComputedStyle(lands[0].element).fontSize));
    for (const { element } of lands) measure(element);
    for (const { name } of marks) measure(name);
  }

  /** No name stands under the inscription. */
  const untold = (x: number, y: number) => !tale || Math.abs(x - tale.x) * 2 > tale.width || Math.abs(y - tale.y) * 2 > tale.height;
  /** Moves a land's name to the left of a tool it would run under. */
  const clearOfTools = (x: number, y: number, { width, height }: Size) => tools.reduce((free, tool) => (
    Math.abs(y - tool.y) * 2 < height + tool.height && Math.abs(free - tool.x) * 2 < width + tool.width ? tool.x - (tool.width + width) / 2 : free
  ), x);

  /** How much shows of the lands' names. They fade as a land outgrows the stage and its places take over. */
  function opacityOfLands() {
    const width = LAND_WIDTH * camera.view.scale;
    return between((1.25 - width / Math.max(camera.size.width, 480)) / 0.45, 0, 1) * between((width - 50) / 40, 0, 1);
  }

  function moveLands(): readonly Box[] {
    const { view, size } = camera;
    // From far away a land's name shrinks with its land, down to a size that still reads.
    const shrink = between((LAND_WIDTH * view.scale * 0.66) / Math.max(1, measure(lands[0].element).width), leastShrink, 1);
    const opacity = opacityOfLands();
    return lands.flatMap(({ element, at }) => {
      const box = measure(element);
      const [painted, paintedY] = camera.at(at);
      // A name whose spot is in sight is never cut off.
      const y = between(paintedY, box.height * shrink / 2, size.height - box.height * shrink / 2);
      const x = clearOfTools(between(painted, box.width * shrink / 2, size.width - box.width * shrink / 2), y, box);
      const shown = opacity > LEAST_OPACITY && painted > 0 && painted < size.width && paintedY > 0 && paintedY < size.height && untold(x, y);
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${shrink})`;
      element.style.opacity = String(opacity);
      element.toggleAttribute('data-away', !shown);
      return shown ? [{ x, y, width: box.width * 0.86 * shrink, height: box.height * shrink }] : [];
    });
  }

  /** Moves a mark to where the camera shows its spot. */
  function follow({ id, element }: typeof marks[number], clock: number) {
    const at = markOf(id, clock);
    if (!at) return null;
    const [x, y] = camera.at(at);
    element.style.transform = `translate(${x}px, ${y}px)`;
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
        && (untold(x, y) || (camera.growing && isChosen(mark.element))) && (!sparse || mark.element.matches(ACTIVE));
      mark.element.toggleAttribute('data-away', !inside);
      return inside ? [{ ...mark, x, y, ...measure(mark.name) }] : [];
    });
  }

  return {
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
      chosen = marks.filter(({ element }) => isChosen(element)).map(({ id }) => id);
      // The chosen place comes first, then those where most of the characters live.
      const weight = ({ element }: typeof seen[number]) => (isChosen(element) ? Infinity : Number(element.dataset.people));
      const marked = seen.sort((a, b) => weight(b) - weight(a) || 0).map(({ element, ...mark }) => ({ ...mark, always: element.matches(ACTIVE) }));
      slots = placeNames(marked, [...tools, ...tale ? [tale] : [], ...reserved], { previous: slots, moving: now - movedAt < RESTS_AFTER, stage: camera.size });
      const taken = marked.flatMap(({ id, x, y, width, height }): Box[] => {
        const slot = slots.get(id) ?? null;
        return slot === null ? [] : [{ x, y, ...MARK }, { x: x + nameOffset(slot, width), y, width, height }];
      });
      for (const { id, element, name, x, y, width } of seen) {
        const slot = slots.get(id) ?? null;
        element.toggleAttribute('data-nameless', slot === null);
        element.toggleAttribute('data-covered', slot === null && taken.some((other) => meets({ x, y, ...POINT }, other)));
        if (slot === null || !name) continue;
        const offset = nameOffset(slot, width);
        const push = isChosen(element) ? CHOSEN_GAP[mini ? 'mini' : 'full'] : 0;
        element.style.setProperty('--dx', `${offset + Math.sign(offset) * push}px`);
      }
    },
    arrange(overlays) {
      ({ mini, tools, tale } = overlays);
      measures.clear();
      placedAt = 0;
    },
    point(id) {
      const next = [...marks, ...lands].find((each) => each.id === id)?.element;
      if (next === pointed) return;
      pointed?.removeAttribute('data-pointed');
      next?.setAttribute('data-pointed', '');
      pointed = next;
      placedAt = 0;
    },
    get far() { return opacityOfLands() > LEAST_OPACITY; },
    get marked() { return chosen; },
  };
}
