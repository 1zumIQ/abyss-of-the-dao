/** A box on the stage, in CSS pixels from its middle point. */
export type Box = Readonly<{ x: number; y: number; width: number; height: number }>;
export type Mark = Box & Readonly<{ id: string; /** Placed before the others and never hidden. */ first?: boolean }>;
type Line = readonly [fromX: number, fromY: number, toX: number, toY: number];
type Candidate = Readonly<{ slot: number; box: Box; /** The leader line, and small boxes along it. */ line: Line | null; leader: readonly Box[]; cost: number }>;

const NEAR = 9;
const FAR = [22, 36, 52, 70];
const BESIDE = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]] as const;
const BETWEEN = [[1, 0.5], [-1, 0.5], [1, -0.5], [-1, -0.5], [0.5, 1], [-0.5, 1], [0.5, -1], [-0.5, -1]] as const;
/** What leaving a name out costs, against at most 3 for the farthest slot. */
const NAMELESS = 12;
/** How many times a crowded layout is reconsidered. */
const TURNS = 400;

/** Every spot a name may take around its mark, nearest first; the later ones need a leader line. */
const SLOTS = [
  ...BESIDE.map(([x, y]) => ({ x, y, gap: NEAR, led: false })),
  ...FAR.flatMap((gap) => [...BESIDE, ...BETWEEN].map(([x, y]) => ({ x, y, gap, led: true }))),
];

type Size = Pick<Box, 'width' | 'height'>;

/** Where a name's middle stands from its mark. */
export function slotOffset(slot: number, { width, height }: Size): Readonly<{ x: number; y: number }> {
  const { x, y, gap } = SLOTS[slot];
  const reach = Math.abs(x) === 1 && Math.abs(y) === 1 ? gap * 0.72 : gap;
  return { x: x * (reach + width / 2), y: y * (reach + height / 2) };
}

/** Where the leader line from a mark meets its name, or null for a name right beside it. */
export function leaderEnd(slot: number, size: Size): Readonly<{ x: number; y: number }> | null {
  if (!SLOTS[slot].led) return null;
  const { x, y } = slotOffset(slot, size);
  const nearest = (middle: number, length: number) => Math.min(Math.max(0, middle - length / 2), middle + length / 2);
  return { x: nearest(x, size.width), y: nearest(y, size.height) };
}

const meets = (a: Box, b: Box, room = 0) => Math.abs(a.x - b.x) * 2 < a.width + b.width + room && Math.abs(a.y - b.y) * 2 < a.height + b.height + room;

/** The slots a mark's name could take if it were alone among the other marks. */
function candidatesOf(mark: Mark, others: readonly Box[], reserved: readonly Box[], width: number): Candidate[] {
  return SLOTS.flatMap(({ gap }, slot) => {
    const offset = slotOffset(slot, mark);
    const box = { x: mark.x + offset.x, y: mark.y + offset.y, width: mark.width + 4, height: mark.height + 1 };
    const end = leaderEnd(slot, mark);
    const line: Line | null = end && [mark.x, mark.y, mark.x + end.x, mark.y + end.y];
    const leader = end ? [0.35, 0.6, 0.85].map((share) => ({ x: mark.x + end.x * share, y: mark.y + end.y * share, width: 4, height: 4 })) : [];
    if ([box, ...leader].some((part) => others.some((dot) => meets(part, dot)) || reserved.some((other) => meets(part, other)))) return [];
    // A name close to another mark would be read as that mark's.
    const crowded = others.filter((dot) => meets(box, dot, 16)).length;
    const cutOff = Math.max(0, box.width / 2 - box.x, box.x + box.width / 2 - width) / box.width;
    return [{ slot, box, line, leader, cost: (end ? 1 + gap / 40 : 0) + (slot % BESIDE.length) * 0.03 + crowded * 0.7 + cutOff * 5 }];
  });
}

/** Whether two lines cross: each has the other's ends on different sides. */
function cross([ax, ay, bx, by]: Line, [cx, cy, dx, dy]: Line): boolean {
  const side = (px: number, py: number, qx: number, qy: number, x: number, y: number) => Math.sign((qx - px) * (y - py) - (qy - py) * (x - px));
  return side(ax, ay, bx, by, cx, cy) !== side(ax, ay, bx, by, dx, dy) && side(cx, cy, dx, dy, ax, ay) !== side(cx, cy, dx, dy, bx, by);
}

const clashes = (a: Candidate, b: Candidate) => (
  meets(a.box, b.box) || a.leader.some((part) => meets(part, b.box)) || b.leader.some((part) => meets(part, a.box)) || (a.line !== null && b.line !== null && cross(a.line, b.line))
);

/**
 * Gives each mark's name a slot where it covers no other name, mark or reserved box,
 * or null when none is free. With `previous` a name keeps its slot while it still
 * fits, so names do not jump about as the map moves. Without it the layout is worked
 * out afresh: a name without room takes the slot that costs the others least, and
 * those it pushes out look again. `width` is the stage's, whose sides should not cut a
 * name off.
 */
export function placeNames(
  marks: readonly Mark[],
  reserved: readonly Box[],
  { previous, width = Infinity }: Readonly<{ previous?: ReadonlyMap<string, number | null>; width?: number }> = {},
): Map<string, number | null> {
  const dots = marks.map(({ x, y }) => ({ x, y, width: 12, height: 12 }));
  const options = marks.map((mark, index) => candidatesOf(mark, dots.filter((_, other) => other !== index), reserved, width));
  const placed: (Candidate | null)[] = marks.map(() => null);
  /** What it costs to push a name out: it rises each time, so two names cannot trade places for ever. */
  const weight = marks.map(({ first }) => (first ? 50 : 2));
  const inTheWay = (index: number, candidate: Candidate) => placed.flatMap((other, at) => (other && at !== index && clashes(candidate, other) ? [at] : []));
  const total = () => placed.reduce((sum, candidate) => sum + (candidate?.cost ?? NAMELESS), 0);

  const order = marks.map((_, index) => index).sort((a, b) => weight[b] - weight[a] || options[a].length - options[b].length);
  for (const index of order) {
    const kept = previous?.get(marks[index].id);
    const free = options[index].filter((candidate) => inTheWay(index, candidate).length === 0);
    placed[index] = free.find(({ slot }) => slot === kept) ?? free.reduce<Candidate | null>((best, candidate) => (best && best.cost <= candidate.cost ? best : candidate), null);
  }

  let best = { cost: total(), slots: [...placed] };
  for (let turn = 0; !previous && turn < TURNS; turn += 1) {
    const index = placed.findIndex((candidate, at) => candidate === null && options[at].length > 0);
    if (index < 0) break;
    const push = (candidate: Candidate) => candidate.cost + inTheWay(index, candidate).reduce((sum, at) => sum + weight[at], 0);
    const chosen = options[index].reduce((a, b) => (push(b) < push(a) ? b : a));
    for (const at of inTheWay(index, chosen)) {
      placed[at] = null;
      weight[at] += 1;
    }
    placed[index] = chosen;
    const cost = total();
    if (cost < best.cost) best = { cost, slots: [...placed] };
  }
  return new Map(marks.map(({ id, first }, index) => [id, best.slots[index]?.slot ?? (first ? 2 : null)]));
}
