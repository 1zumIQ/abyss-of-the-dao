import { chance, clamp, mix, PROPS_SHEET, REST_SHEET, TURN } from '@daoyuan/world-map/ui/tooling';
import { drawSolid, SOLIDS, type Turned } from './solids';

type Brush = OffscreenCanvasRenderingContext2D;

/** One of the two leaves, from its stalk on the left to its tip: finely toothed, folded along a pale rib, and lit on the half that turns up. */
function leaf(brush: Brush, wide: number, high: number, key: number) {
  const [from, to, middle] = [10, wide - 5, high / 2];
  const long = to - from;
  /** Half the width at a share of the way, without teeth. It is broadest before the middle and runs out in a long point. */
  const half = (t: number, side: number) => high * .45 * Math.sin(Math.PI * Math.min(1, t) ** .70) ** .85 * (1 - .22 * t) * (side < 0 ? 1 : .94);
  const rib = (t: number) => middle + (key ? -1 : 1) * 3.2 * Math.sin(t * 3.4);
  const outline = (side: number) => {
    const spots: [number, number][] = [[from, rib(0)]];
    const teeth = 13;
    for (let i = 1; i <= teeth; i++) {
      // Every tooth leans towards the tip. They are finest at both ends.
      const [a, b] = [.05 + .92 * (i - 1) / teeth, .05 + .92 * i / teeth];
      const bite = 2.6 * Math.sin(Math.PI * clamp((b - .04) / .98)) ** .5 * (.8 + .4 * chance(key, side + 2, i));
      for (const t of [.35, .7, 1]) {
        const at = mix(a, b, t);
        spots.push([from + long * (at + .012 * t), rib(at) + side * (half(at, side) - .6 + bite * t ** 1.6)]);
      }
      spots.push([from + long * (b + .004), rib(b) + side * Math.max(0, half(b, side) - bite * .55)]);
    }
    spots.push([to, rib(1)]);
    return spots;
  };
  for (const side of [-1, 1] as const) {
    const path = new Path2D();
    path.moveTo(from, rib(0));
    for (const [x, y] of outline(side)) path.lineTo(x, y);
    for (let i = 10; i >= 0; i--) path.lineTo(from + long * i / 10, rib(i / 10) - side * .6);
    path.closePath();
    const green = brush.createLinearGradient(from, middle + side * high * .46, to, middle);
    const tones = side < 0 ? ['#9fc552', '#6fa03c', '#8fbb4c', '#c8dd7a'] : ['#2f6a35', '#417f37', '#548f3c', '#8bb450'];
    tones.forEach((tone, i) => { green.addColorStop(i / 3, tone); });
    brush.fillStyle = green;
    brush.fill(path);
    brush.save();
    brush.clip(path);
    // Between the side veins each field of the leaf is bent a little and catches the light by itself.
    for (let i = 0; i < 8; i++) {
      const t = .1 + i * .1;
      const [x, y] = [from + long * t, rib(t)];
      const end = [x + long * .13, y + side * half(t + .13, side) * 1.05] as const;
      brush.beginPath();
      brush.moveTo(x, y);
      brush.quadraticCurveTo(x + long * .05, y + side * half(t, side) * .35, ...end);
      brush.lineTo(end[0] - long * .055, end[1]);
      brush.closePath();
      brush.fillStyle = side < 0 ? '#e4efa255' : '#17442c66';
      brush.fill();
      brush.beginPath();
      brush.moveTo(x, y);
      brush.quadraticCurveTo(x + long * .05, y + side * half(t, side) * .35, ...end);
      [brush.strokeStyle, brush.lineWidth] = [side < 0 ? '#dfeba6a0' : '#a9cc6c80', 1.3];
      brush.stroke();
    }
    brush.restore();
    [brush.strokeStyle, brush.lineWidth, brush.lineJoin] = [side < 0 ? '#e6f0b080' : '#16382a90', 1.5, 'round'];
    brush.beginPath();
    outline(side).forEach(([x, y], i) => { if (i) brush.lineTo(x, y); else brush.moveTo(x, y); });
    brush.stroke();
  }
  brush.strokeStyle = '#e9f0ba';
  brush.lineCap = 'round';
  for (let i = 0; i < 20; i++) {
    const [a, b] = [i / 20, (i + 1) / 20];
    brush.lineWidth = mix(4.6, .8, a);
    brush.beginPath();
    brush.moveTo(from - 6 * (1 - a) ** 6 + long * a, rib(a));
    brush.lineTo(from + long * b, rib(b));
    brush.stroke();
  }
}

/** What a stone leaves on a head. */
function bump(brush: Brush, wide: number, high: number) {
  const [x, y] = [wide / 2, high * .62];
  const skin = brush.createRadialGradient(x - 7, y - 15, 1, x, y, 33);
  for (const [at, tone] of [[0, '#fbd9c4'], [.2, '#ee8d78'], [.55, '#d95f50'], [.8, '#dd8f6a'], [1, '#dcb47c']] as const) skin.addColorStop(at, tone);
  brush.beginPath();
  brush.moveTo(x - 32, high - 4);
  brush.bezierCurveTo(x - 27, high - 18, x - 28, 11, x - 1, 11);
  brush.bezierCurveTo(x + 27, 11, x + 26, high - 18, x + 32, high - 4);
  brush.quadraticCurveTo(x, high + 3, x - 32, high - 4);
  [brush.strokeStyle, brush.lineWidth, brush.fillStyle] = ['#7d4a34a0', 2.2, skin];
  brush.stroke();
  brush.fill();
}

/** A lump of soil that no two of are alike, with light on what turns up. */
function clod(brush: Brush, x: number, y: number, size: number, key: number) {
  const corners = Array.from({ length: 9 }, (_, i): [number, number] => {
    const angle = i / 9 * TURN + .5 * chance(key, i);
    const far = size * (.72 + .5 * chance(key, i, 1));
    return [Math.cos(angle) * far * 1.12, Math.sin(angle) * far * .86];
  });
  const lump = (shift: number, share: number) => {
    brush.beginPath();
    corners.forEach(([u, v], i) => { const [a, b] = [x + u * share - shift * .5, y + v * share - shift]; if (i) brush.lineTo(a, b); else brush.moveTo(a, b); });
    brush.closePath();
    brush.fill();
  };
  brush.lineJoin = 'round';
  for (const [tone, shift, share] of [['#1d1712', 0, 1], ['#4a3827', .1, .86], ['#77593b', .24, .6], ['#a58255', .36, .3]] as const) {
    brush.fillStyle = tone;
    lump(shift * size, share);
  }
}
/** The soil that was pushed up at the near edge of the burrow: a low bank of loose lumps, highest in its middle, that runs out into crumbs. */
function heap(brush: Brush, wide: number, high: number) {
  // Under the lumps it is one soft mass.
  for (const [tone, share] of [['#1f1812', 1], ['#392b1e', .8], ['#4d3b29', .55]] as const) {
    brush.beginPath();
    for (let i = 0; i <= 60; i++) {
      const across = (i / 30 - 1) * (.98 - .1 * (1 - share));
      const x = wide / 2 + across * wide * .43;
      const y = high * (.2 + .3 * Math.sqrt(Math.max(0, 1 - across ** 2))) - 2.5 * share * chance(i, 21);
      if (i) brush.lineTo(x, y); else brush.moveTo(x, y);
    }
    for (let i = 60; i >= 0; i--) {
      const across = (i / 30 - 1) * (.98 - .1 * (1 - share));
      const edge = Math.sqrt(Math.max(0, 1 - across ** 2));
      brush.lineTo(wide / 2 + across * wide * .43, high * (.2 + .3 * edge + .36 * share * edge) + 3 * share * chance(i, 22));
    }
    brush.closePath();
    brush.fillStyle = tone;
    brush.fill();
  }
  const lumps = Array.from({ length: 330 }, (_, i) => {
    const across = (chance(i, 1) + chance(i, 2) - 1) * (1.05 + .25 * chance(i, 3));
    const edge = Math.sqrt(Math.max(0, 1 - Math.min(1, across ** 2)));
    // The edge of the burrow bends towards us, and on it the bank is as high as it is long.
    const x = wide / 2 + across * wide * .43;
    const depth = chance(i, 4);
    const y = high * .2 + edge * high * .3 + depth * high * (.12 + .3 * edge);
    const size = (.8 + 4.4 * chance(i, 5) ** 3) * (.5 + .7 * edge) * (1 - .3 * depth);
    return { x, y, size, i };
  }).sort((a, b) => a.y - b.y);
  for (const { x, y, size, i } of lumps) clod(brush, x, y, size, i + 40);
}
/** Six lumps that fly off when the stone breaks loose, in two columns. */
function clods(brush: Brush, wide: number, high: number) {
  for (let i = 0; i < 6; i++) clod(brush, wide * (.25 + .5 * (i % 2)), high * (1 + 2 * Math.floor(i / 2)) / 6, wide * (.12 + .05 * chance(i, 9)), i + 5);
}
/** Three small stones that lie loose in the ring, side by side. */
function pebbles(brush: Brush, wide: number, high: number) {
  for (let i = 0; i < 3; i++) {
    const [x, y] = [wide * (1 + 2 * i) / 6, high * .5];
    const [half, up] = [wide * [.135, .118, .105][i], high * [.36, .33, .31][i]];
    brush.save();
    brush.translate(x, y);
    brush.rotate([-.08, .12, -.2][i]);
    const rock = brush.createRadialGradient(-half * .35, -up * .5, up * .1, 0, 0, half * 1.1);
    for (const [at, tone] of [[0, '#c6cba8'], [.35, '#8b9c86'], [.75, '#4b6a68'], [1, '#22393e']] as const) rock.addColorStop(at, tone);
    brush.fillStyle = rock;
    brush.beginPath();
    brush.ellipse(0, 0, half, up, 0, 0, TURN);
    brush.fill();
    brush.restore();
  }
}

/** A strip of yellow paper with a word on it that no stone likes. It hangs from its upper edge. */
function charm(brush: Brush, wide: number, high: number) {
  const paper = brush.createLinearGradient(0, 0, wide, high);
  for (const [at, tone] of [[0, '#fbe9a4'], [.5, '#f0cc62'], [1, '#d8a844']] as const) paper.addColorStop(at, tone);
  brush.beginPath();
  brush.moveTo(7, 3);
  brush.lineTo(wide - 7, 4);
  brush.lineTo(wide - 5, high - 6);
  brush.lineTo(wide * .62, high - 3);
  brush.lineTo(wide * .5, high - 7);
  brush.lineTo(6, high - 4);
  brush.closePath();
  [brush.strokeStyle, brush.lineWidth, brush.fillStyle] = ['#7a5a1ec0', 2.4, paper];
  brush.stroke();
  brush.fill();
  [brush.strokeStyle, brush.lineCap, brush.lineJoin] = ['#c3281c', 'round', 'round'];
  const word = (width: number, path: string) => { brush.lineWidth = width; brush.stroke(new Path2D(path)); };
  // Three stars, a roof with its beams, thunder below it, and all of it tied up with one long loop.
  word(4, 'M16 14 l1 3 M28 9 l0 4 M40 13 l-1 3');
  word(3.6, 'M11 30 Q13 23 17 22 Q28 18 40 22 Q44 24 44 31');
  word(3, 'M28 21 L28 47 M19 31 H37 M21 39 H36');
  word(3.6, 'M16 49 Q28 45 40 48 Q41 55 30 57 Q17 58 18 65 Q28 63 38 66 Q41 74 30 79');
  word(2.6, 'M28 57 Q27 74 28 92 M30 79 Q14 80 13 89 Q14 99 27 98 Q43 96 43 87 Q42 80 35 82');
  word(3, 'M21 103 Q28 107 36 102');
}

type Cell = readonly [left: number, top: number, wide: number, high: number];
/** A thing with the cell that it has on a sheet of the map, whether it grows on something or is loose soil, and how it is drawn into a cell of any size. What is on no sheet has been painted again since. */
type Thing = Readonly<{ on?: 'rest' | 'props'; cell: Cell; rooted?: boolean; soil?: boolean; draw(brush: Brush, cell: Cell, times: number): void }>;

/** Draws into its cell and not beyond, as if that began in the corner. */
const within = (paint: (brush: Brush, wide: number, high: number) => void, [, , wide, high]: Cell) => (brush: Brush, [left, top]: Cell, times: number) => {
  brush.save();
  brush.translate(left, top);
  brush.scale(times, times);
  brush.beginPath();
  brush.rect(0, 0, wide, high);
  brush.clip();
  paint(brush, wide, high);
  brush.restore();
};
const solid = (body: (typeof SOLIDS)[keyof typeof SOLIDS], [x, y]: readonly [number, number], scale: number, turned: Turned) => (brush: Brush, [left, top, wide, high]: Cell, times: number) => {
  // Every pixel of them is worked out by itself, and twice as many as the map shows are enough for a painter.
  const fine = Math.min(times, 1.7);
  drawSolid(brush, body, [Math.round(left), Math.round(top), Math.round(wide * fine), Math.round(high * fine)], [x * fine, y * fine], scale * fine, turned, times / fine);
};

const { slab: lying, leaf: leaves, bump: lump, heap: bank, clod: crumb, loose } = REST_SHEET;
const { slab: flying, pot: kettle, charm: paper } = PROPS_SHEET;
/** One of the views of a thing, which lie side by side in rows of so many. */
const step = ({ at: [left, top, wide, high], columns }: Readonly<{ at: Cell; columns: number }>, i: number): Cell => [left + i % columns * wide, top + Math.floor(i / columns) * high, wide, high];
const half = TURN / 2 / (kettle.views - 1);
const stone = (turned: Turned) => solid(SOLIDS.slab, flying.held, PROPS_SHEET.scale, turned);
/** The pot from its mouth down to its mouth up. */
export const THINGS: readonly Thing[] = [
  ...Array.from({ length: 9 }, (): Thing => ({ cell: [0, 0, flying.at[2], flying.at[3]], draw: stone({ spin: .5 }) })),
  ...Array.from({ length: kettle.views }, (_, i): Thing => ({ on: 'props', cell: step(kettle, i), draw: solid(SOLIDS.pot, kettle.held, PROPS_SHEET.scale, { roll: i * half, tip: .12 * Math.sin(i * half) }) })),
];
/** The stone at rest, and as it turns over in its flight and comes round to where it began. */
export const STONES: readonly Thing[] = [
  { on: 'rest', cell: lying.at, draw: solid(SOLIDS.slab, lying.held, REST_SHEET.scale, { spin: .5 }) },
  ...Array.from({ length: flying.views }, (_, i): Thing => {
    const turn = i * TURN / flying.views;
    return { on: 'props', cell: step(flying, i), draw: stone({ spin: .5 + .5 * Math.sin(turn), tip: turn, roll: .26 * Math.sin(turn) }) };
  }),
];
export const LEAVES: readonly Thing[] = [
  ...Array.from({ length: leaves.count }, (_, i): Thing => {
    const cell: Cell = [leaves.at[0], leaves.at[1] + i * leaves.at[3], leaves.at[2], leaves.at[3]];
    return { on: 'rest', cell, draw: within((brush, wide, high) => { leaf(brush, wide, high, i); }, cell) };
  }),
  { cell: lump.at, draw: within(bump, lump.at) }, { on: 'props', cell: paper.at, draw: within(charm, paper.at) },
];
const whole = ({ at: [left, top, wide, high] }: Readonly<{ at: Cell }>, columns: number, rows: number): Cell => [left, top, wide * columns, high * rows];
const [crumbs, stones] = [whole(crumb, 2, 3), whole(loose, 3, 1)];
/** What the stone leaves behind and what it stirs up. */
export const SMALL: readonly Thing[] = [
  { on: 'rest', cell: lump.at, rooted: true, draw: within(bump, lump.at) }, { on: 'rest', cell: bank.at, soil: true, draw: within(heap, bank.at) },
  { on: 'rest', cell: crumbs, soil: true, draw: within(clods, crumbs) }, { on: 'rest', cell: stones, draw: within(pebbles, stones) },
];
