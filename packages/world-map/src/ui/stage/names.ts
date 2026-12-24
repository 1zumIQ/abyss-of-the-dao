import { LANDS } from '@daoyuan/world-map/atlas';
import { LAND_NAMES, markOf } from '../art/sites';
import type { Camera } from './camera';
import { leaderEnd, placeNames, slotOffset, type Box } from './labels';
import type { Overlays } from './overlays';

const LABELS_EVERY_MS = 110;
/** Milliseconds after a movement at which the names take their best places. */
const RESTS_AFTER = 260;
/** CSS pixels per 亿里 from which a place fills enough of the stage for its mark to say more. */
const CLOSE_FROM = 0.85;
/** How far beyond the stage a mark is still moved along, in CSS pixels. */
const BEYOND = { x: 60, y: 40 };
/** Width of a land, in 亿里, by which its name is measured. */
const LAND_WIDTH = 3000;
/** The smallest a land's name gets, in CSS pixels. */
const LEAST_LAND_NAME = 14;
/** How much farther the chosen mark, which is larger, keeps a name beside it, in CSS pixels. */
const CHOSEN_GAP = { mini: 6, full: 10 };
/** CSS pixels per 亿里 from which the minimap has room for more marks than the chosen one. */
const MINIMAP_MARKS_FROM = 0.05;

const isChosen = (element: HTMLElement) => element.getAttribute('aria-pressed') === 'true';
const between = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

type Measure = Readonly<{ width: number; height: number }>;
export type Names = Readonly<{
  /** Puts every name and mark where the camera shows its spot. */
  place(now: number, clock: number, movedAt: number): void;
  /** Measures the names anew and looks for their best places: the stage, or what lies over it, has changed. */
  arrange(overlays: Overlays): void;
}>;

/**
 * Keeps the names at their places. The stage holds the marks (`data-mark`) and the lands' names (`data-land`),
 * which React renders and never moves.
 */
export function createNames(stage: HTMLElement, camera: Camera): Names {
  // A touch leaves its target hovered, so only a real pointer counts.
  const active = window.matchMedia('(hover: hover)').matches ? '[aria-pressed="true"], :hover, :focus-visible' : '[aria-pressed="true"], :focus-visible';
  const marks = [...stage.querySelectorAll<HTMLElement>('[data-mark]')].map((element) => ({ element, id: element.dataset.mark ?? '', name: element.querySelector<HTMLElement>('[data-name]') }));
  const lands = [...stage.querySelectorAll<HTMLElement>('[data-land]')].flatMap((element) => LANDS.filter(({ id }) => id === element.dataset.land).map(({ id }) => ({ element, at: LAND_NAMES[id] })));

  /** What elements measure. Asking lays the page out, so it is asked once and before anything is moved. */
  const measures = new Map<HTMLElement, Measure>();
  const measure = (element: HTMLElement | null): Measure => {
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
  let [placedAt, close, settled] = [0, false, false];

  function measureAll() {
    leastShrink = Math.min(1, LEAST_LAND_NAME / parseFloat(getComputedStyle(lands[0].element).fontSize));
    for (const { element } of lands) measure(element);
    for (const { name } of marks) measure(name);
  }

  /** No name stands under the inscription. */
  const untold = (x: number, y: number) => !tale || Math.abs(x - tale.x) * 2 > tale.width || Math.abs(y - tale.y) * 2 > tale.height;
  /** Moves a land's name to the left of a tool it would run under. */
  const clearOfTools = (x: number, y: number, { width, height }: Measure) => tools.reduce((free, tool) => (
    Math.abs(y - tool.y) * 2 < height + tool.height && Math.abs(free - tool.x) * 2 < width + tool.width ? tool.x - (tool.width + width) / 2 : free
  ), x);

  function moveLands(): readonly Box[] {
    const { view, size } = camera;
    const width = LAND_WIDTH * view.scale;
    // From far away a land's name shrinks with its land, down to a size that still reads.
    const shrink = between((width * 0.66) / Math.max(1, measure(lands[0].element).width), leastShrink, 1);
    // A land's name fades as the land outgrows the stage and its places take over.
    const opacity = between((1.25 - width / Math.max(size.width, 480)) / 0.45, 0, 1) * between((width - 50) / 40, 0, 1);
    return lands.flatMap(({ element, at }) => {
      const box = measure(element);
      const [painted, y] = camera.at(at);
      const x = clearOfTools(painted, y, box);
      const shown = opacity > 0.3 && untold(x, y);
      element.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%) scale(${shrink})`;
      element.style.opacity = String(opacity);
      element.toggleAttribute('data-away', !shown);
      return shown ? [{ x, y, width: box.width * 0.86 * shrink, height: box.height * shrink }] : [];
    });
  }

  function moveMarks(clock: number) {
    const { size, view } = camera;
    const sparse = mini && view.scale < MINIMAP_MARKS_FROM;
    return marks.flatMap((mark) => {
      const at = markOf(mark.id, clock);
      if (!at) return [];
      const [x, y] = camera.at(at);
      mark.element.style.transform = `translate(${x}px, ${y}px)`;
      const inside = x > -BEYOND.x && y > -BEYOND.y && x < size.width + BEYOND.x && y < size.height + BEYOND.y
        && untold(x, y) && (!sparse || isChosen(mark.element));
      mark.element.toggleAttribute('data-away', !inside);
      return inside ? [{ ...mark, x, y, ...measure(mark.name) }] : [];
    });
  }

  return {
    place(now, clock, movedAt) {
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
      // While the map moves names keep their slots; once it rests they take the best ones.
      const resting = now - movedAt > RESTS_AFTER;
      slots = placeNames(seen.map(({ element, ...mark }) => ({ ...mark, first: element.matches(active) })), [...tools, ...tale ? [tale] : [], ...reserved], { previous: resting && !settled ? undefined : slots, width: camera.size.width });
      settled = resting;
      for (const { id, element, name, width, height } of seen) {
        const slot = slots.get(id) ?? null;
        element.toggleAttribute('data-nameless', slot === null);
        if (slot === null || !name) continue;
        const [offset, end] = [slotOffset(slot, { width, height }), leaderEnd(slot, { width, height })];
        const push = !end && isChosen(element) ? CHOSEN_GAP[mini ? 'mini' : 'full'] : 0;
        element.style.setProperty('--dx', `${offset.x + Math.sign(offset.x) * push}px`);
        element.style.setProperty('--dy', `${offset.y + Math.sign(offset.y) * push}px`);
        element.style.setProperty('--lead', `${end ? Math.hypot(end.x, end.y) : 0}px`);
        element.style.setProperty('--turn', `${end ? Math.atan2(end.y, end.x) : 0}rad`);
      }
    },
    arrange(overlays) {
      ({ mini, tools, tale } = overlays);
      measures.clear();
      placedAt = 0;
    },
  };
}
