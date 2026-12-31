import { LANDS, PLACES, WANDERER, type Point } from '@daoyuan/world-map/atlas';
import { LAND_NAMES, markOf } from '../art/sites';
import { markedness } from '../life/atmosphere';
import { clamp, smooth } from '../math';
import type { Sign, Signage, View } from '../render/look';
import type { Camera } from './camera';
import type { Choice, Layout, Spot } from './contract';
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
/** The smallest a land's name gets, as the height of its letters in CSS pixels, how high its label is for that, and the least of its opacity at which it reads. */
const [LEAST_LAND_NAME, LAND_LINE, LEAST_OPACITY] = [14, 1.3, 0.3];
/** What the label of a land's name has above and below it, in CSS pixels. */
const LAND_ROOM = 8;
/** How much farther the chosen mark, which is larger, keeps a name beside it, in CSS pixels. */
const CHOSEN_GAP = { mini: 6, full: 10 };
/** CSS pixels per 亿里 from which the minimap, and a stage that still grows out of it, has room for more marks than the chosen one. */
const MINIMAP_MARKS_FROM = 0.05;
/** A mark without a name is a point this large, in CSS pixels; it hides where it would touch a named one or its name. */
const POINT = { width: 5, height: 5 };
/** What a mark takes of the stage for the pointer, and how much more a finger needs around it and its name, in CSS pixels. */
const [TOUCHED, FINGER] = [{ width: 16, height: 16 }, 8];
/** A stage up to this wide, in CSS pixels, is a phone's, whose marks are smaller. */
const PHONE = 720;

type Mutable<Of> = { -readonly [Name in keyof Of]: Of[Name] };

export type Names = Readonly<{
  /** The chosen places are always named and marked. After them come those where most of the characters live. Where nobody lives, a name shows only while it is pointed at. */
  heed(choice: Choice): void;
  /** Keeps every name and mark where the camera shows its spot. Only over a painting, which has lights, do the marks step back from afar. */
  place(moment: Readonly<{ now: number; clock: number; movedAt: number; painted: boolean; /** Whether the land of the chosen place is out of sight. */ away: boolean; behind?: string | null }>): Signage;
  /** Takes in what lies over the stage and how large the names are. */
  arrange(layout: Pick<Layout, 'overlays' | 'labels'>): void;
  /** Shows the name of what the reader points at, be it in the picture, and lets go of the last. Tells whether it is another one than before. */
  point(id: string | null): boolean;
  /** The location whose mark or name lies at a point of the stage, for a finger with some room around. */
  under(point: Point, finger?: boolean): string | null;
  /** Where everything lies. */
  readonly spots: ReadonlyMap<string, Spot>;
  /** Whether the view is far enough away for the lands to be named, which outgrow the stage when it comes closer. */
  readonly far: boolean;
}>;

/** Decides which marks and names stand on the map, where, and how each of them has to look. */
export function createNames(camera: Camera): Names {
  const signOf = (id: string, own: Pick<Sign, 'land' | 'recorded'>): Mutable<Sign> => ({
    id, ...own, x: 0, y: 0, width: 0, height: 0, scale: 1, opacity: 1, offset: 0, side: 1, present: false, named: false, covered: false, open: false, chosen: false, pointed: false,
  });
  const lands = LANDS.map(({ id }) => signOf(id, { land: true, recorded: true }));
  const places = PLACES.map(({ id, at }) => signOf(id, { land: false, recorded: at !== null }));
  const signs: readonly Sign[] = [...lands, ...places];
  /** The only mark that moves while the view rests. */
  const drifting = places.find(({ id }) => id === WANDERER);

  let { mini, tools, tale }: Overlays = { mini: false, tools: [], tale: null, chart: false };
  let labels: Layout['labels'] = new Map();
  let slots = new Map<string, number | null>();
  let placedAt = 0;
  let { people, chosen }: Choice = { people: new Map(), chosen: new Set() };
  let pointed: string | null = null;
  /** The view that everything was last placed in. */
  let placedIn: View | null = null;
  let signage: Signage = { signs, grown: 1, mini, small: false, told: null };

  /** What is always named: the chosen one, and what the reader points at. */
  const active = ({ id }: Sign) => chosen.has(id) || id === pointed;
  /** Whether a name takes room on the map: somebody lives there, or it is chosen. Any other shows only while it is `active`, over what is there. */
  const settled = (id: string) => people.has(id) || chosen.has(id);
  /** No name stands under the inscription. */
  const untold = (x: number, y: number) => !tale || !meets({ x, y, width: 0, height: 0 }, tale);
  /** The tools as they lie now: they keep to the right, and to the top or the bottom, while the stage goes to another size. */
  const toolsNow = (): readonly Box[] => {
    const { size, boundSize } = camera;
    const [aside, down] = [boundSize.width - size.width, boundSize.height - size.height];
    return tools.map((tool) => ({ ...tool, x: tool.x - aside, y: tool.y > boundSize.height / 2 ? tool.y - down : tool.y }));
  };
  /** Moves a land's name to the left of a tool it would run under. */
  const clearOfTools = (x: number, y: number, size: Size) => toolsNow().reduce((free, tool) => (meets({ x: free, y, ...size }, tool) ? tool.x - (tool.width + size.width) / 2 : free), x);

  /** How much shows of the lands' names. They fade as a land outgrows the stage and its places take over. */
  function opacityOfLands() {
    const width = LAND_WIDTH * camera.view.scale;
    return clamp((1.25 - width / Math.max(camera.size.width, 480)) / 0.45) * clamp((width - 50) / 40);
  }

  function moveLands(): readonly Box[] {
    const { view, size } = camera;
    const [{ width, height }] = lands;
    // From far away a land's name shrinks with its land, down to a size that still reads.
    const least = Math.min(1, LEAST_LAND_NAME / Math.max(1, (height - LAND_ROOM) / LAND_LINE));
    const shrink = clamp((LAND_WIDTH * view.scale * 0.66) / Math.max(1, width), least, 1);
    const opacity = opacityOfLands();
    return lands.flatMap((sign) => {
      const [painted, paintedY] = camera.at(LAND_NAMES[sign.id]);
      // A name whose spot is in sight is never cut off.
      const y = clamp(paintedY, sign.height * shrink / 2, size.height - sign.height * shrink / 2);
      const x = clearOfTools(clamp(painted, sign.width * shrink / 2, size.width - sign.width * shrink / 2), y, sign);
      const present = opacity > LEAST_OPACITY && painted > 0 && painted < size.width && paintedY > 0 && paintedY < size.height && untold(x, y);
      Object.assign(sign, { x, y, opacity, present, scale: shrink, named: settled(sign.id) || active(sign) });
      return present && settled(sign.id) ? [{ x, y, width: sign.width * 0.86 * shrink, height: sign.height * shrink }] : [];
    });
  }

  /** Moves a mark to where the camera shows its spot. */
  function follow(sign: Mutable<Sign>, clock: number) {
    const at = markOf(sign.id, clock);
    if (at) [sign.x, sign.y] = camera.at(at);
    return at !== null;
  }

  function moveMarks(clock: number, behind: string | null) {
    const { size, view } = camera;
    const sparse = (mini || camera.growing) && view.scale < MINIMAP_MARKS_FROM;
    return places.filter((sign) => {
      if (!follow(sign, clock)) return false;
      const { x, y } = sign;
      sign.present = sign.id !== behind && x > -BEYOND.x && y > -BEYOND.y && x < size.width + BEYOND.x && y < size.height + BEYOND.y
        // On its way to a new size the stage takes the chosen mark past the inscription, which is not to be seen yet.
        && (untold(x, y) || (camera.growing && sign.chosen)) && (!sparse || active(sign));
      return sign.present;
    });
  }

  /** Finds each name its side, the most important first, and hides what others lie over. */
  function name(seen: readonly Mutable<Sign>[], reserved: readonly Box[], moving: boolean) {
    const weight = ({ id }: Sign) => (chosen.has(id) ? Infinity : people.get(id) ?? 0);
    const marked = [...seen].sort((a, b) => weight(b) - weight(a) || 0).map((sign) => ({ sign, id: sign.id, x: sign.x, y: sign.y, width: sign.width, height: sign.height, always: active(sign) }));
    slots = placeNames(marked.filter(({ id, always }) => always || settled(id)), [...toolsNow(), ...tale ? [tale] : [], ...reserved], { previous: slots, moving, stage: camera.size });
    const taken = marked.flatMap(({ id, x, y, width, height }): Box[] => {
      const slot = slots.get(id) ?? null;
      return slot === null ? [] : [{ x, y, ...MARK }, { x: x + nameOffset(slot, width), y, width, height }];
    });
    for (const { sign, id, x, y, width } of marked) {
      const slot = slots.get(id) ?? null;
      sign.named = slot !== null;
      sign.covered = slot === null && taken.some((other) => meets({ x, y, ...POINT }, other));
      if (slot === null) continue;
      const offset = nameOffset(slot, width);
      sign.side = Math.sign(offset);
      sign.offset = offset + sign.side * (chosen.has(id) ? CHOSEN_GAP[mini ? 'mini' : 'full'] : 0);
    }
  }

  function describe() {
    for (const sign of [...lands, ...places]) Object.assign(sign, { open: settled(sign.id), chosen: chosen.has(sign.id), pointed: sign.id === pointed });
    placedAt = 0;
    placedIn = null;
  }

  return {
    heed(choice) {
      ({ people, chosen } = choice);
      describe();
    },
    place({ now, clock, movedAt, painted, away, behind = null }) {
      const { view, size } = camera;
      // In a view that rests the names are only looked at now and then.
      if (view === placedIn && now - placedAt < LABELS_EVERY_MS) {
        if (drifting?.present) follow(drifting, clock);
        return signage;
      }
      placedIn = view;
      const near = painted ? markedness(view.scale) : 1;
      const [told = null] = chosen;
      signage = {
        signs, mini, grown: near < 0 ? -1 : smooth(near), small: size.width <= PHONE && !mini,
        told: told === null || !tale ? null : {
          id: told, below: tale.y > camera.boundSize.height / 2 + 1, away,
          hideDistances: view.scale > CLOSE_FROM || told === behind,
        },
      };
      const reserved = moveLands();
      const seen = moveMarks(clock, behind);
      if (now - placedAt < LABELS_EVERY_MS) return signage;
      placedAt = now;
      name(seen, reserved, now - movedAt < RESTS_AFTER);
      return signage;
    },
    arrange(layout) {
      ({ overlays: { mini, tools, tale }, labels } = layout);
      for (const sign of [...lands, ...places]) Object.assign(sign, labels.get(sign.id));
      describe();
    },
    point(id) {
      if (id === pointed) return false;
      pointed = id;
      describe();
      return true;
    },
    under([x, y], finger = false) {
      const spot = { x, y, width: 0, height: 0 };
      const air = finger ? FINGER : 0;
      const marked = (sign: Sign) => meets(spot, { x: sign.x, y: sign.y, ...TOUCHED }, air);
      const written = (sign: Sign) => sign.named && meets(spot, { x: sign.x + sign.offset, y: sign.y, width: sign.width * sign.scale, height: sign.height * sign.scale }, sign.land ? 0 : air);
      const shown = places.filter((sign) => sign.present && (!sign.covered || active(sign)));
      // What the reader has come to lies over all others. Of marks that stand close together the nearest is meant.
      const over = shown.find((sign) => active(sign) && (marked(sign) || written(sign)));
      const nearest = () => shown.filter(marked).reduce<Sign | undefined>((near, sign) => (near && Math.hypot(near.x - x, near.y - y) <= Math.hypot(sign.x - x, sign.y - y) ? near : sign), undefined);
      return (over ?? nearest() ?? shown.find(written) ?? lands.find((sign) => sign.present && written(sign)))?.id ?? null;
    },
    get spots() { return new Map(signs.map(({ id, x, y, offset, named, present }) => [id, { x, y, offset, named, present }])); },
    get far() { return opacityOfLands() > LEAST_OPACITY; },
  };
}
