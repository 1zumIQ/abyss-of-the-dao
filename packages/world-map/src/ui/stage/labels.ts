import type { Layout } from './contract';

/** A box on the stage, in CSS pixels from its middle point. */
export type Box = Readonly<Layout['overlays']['tools'][number]>;
export type Size = Readonly<Layout['size']>;
/** A mark on the stage, with the size of its name. */
export type Mark = Box & Readonly<{ id: string; /** It is named even where there is no room. */ always?: boolean }>;

/** From the middle of a mark to its name, in CSS pixels. */
const GAP = 9;
/** What a mark takes of the stage. */
export const MARK: Size = { width: 14, height: 14 };
/** The sides of a mark its name may stand on, the best one first. */
const SIDES = [1, -1] as const;
/** Air around a name, in CSS pixels. One that is shown already gives up some of it before it goes, so names do not flicker. */
const AIR = { shown: 3, fresh: 9 };
/** Air between a name and the sides of the stage. */
const EDGE = 4;

/** How far east of its mark the middle of a name stands. */
export const nameOffset = (slot: number, width: number): number => SIDES[slot] * (GAP + width / 2);

export const meets = (a: Box, b: Box, air = 0) => Math.abs(a.x - b.x) * 2 < a.width + b.width + air * 2 && Math.abs(a.y - b.y) * 2 < a.height + b.height + air * 2;

/**
 * Chooses which marks are named, and on which side: the marks come in order of importance, and each is named only
 * where its name stands right beside it, whole and with air around it. The others get null, so however many places
 * lie close together a view stays calm, and coming closer names more of them. `previous` is the layout before; while
 * the map is `moving` a name also keeps its side, so that it does not jump about.
 */
export function placeNames(
  marks: readonly Mark[],
  reserved: readonly Box[],
  { previous, moving = false, stage }: Readonly<{ previous?: ReadonlyMap<string, number | null>; moving?: boolean; stage: Size }>,
): Map<string, number | null> {
  const taken: Box[] = [];
  const inside = ({ x, y, width, height }: Box) => x - width / 2 >= EDGE && y - height / 2 >= EDGE && x + width / 2 <= stage.width - EDGE && y + height / 2 <= stage.height - EDGE;
  return new Map(marks.map((mark) => {
    const kept = previous?.get(mark.id) ?? null;
    const air = kept === null ? AIR.fresh : AIR.shown;
    const free = (box: Box) => !reserved.some((other) => meets(box, other, AIR.shown)) && !taken.some((other) => meets(box, other, air));
    const nameAt = (slot: number): Box => ({ x: mark.x + nameOffset(slot, mark.width), y: mark.y, width: mark.width, height: mark.height });
    const spot = { x: mark.x, y: mark.y, ...MARK };
    const slots = SIDES.map((_, slot) => slot).filter((slot) => inside(nameAt(slot)));
    if (moving) slots.sort((a, b) => Number(b === kept) - Number(a === kept));
    const slot = inside(spot) && free(spot) ? slots.find((each) => free(nameAt(each))) : undefined;
    if (slot !== undefined) taken.push(spot, nameAt(slot));
    return [mark.id, slot ?? (mark.always ? slots.at(0) ?? 0 : null)];
  }));
}
