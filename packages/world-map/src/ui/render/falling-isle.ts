import type { Extent, Point } from '@daoyuan/world-map/atlas';
import { LANTERN, LIP, PERCH, RIM, SHARDS, SPRAY, STEP, STONE } from '../art/falling-isle';
import { holds } from '../art/ground';
import { fallAt, turnAbout } from '../life/falling-isle';
import type { Piece } from '../life/movement';
import { mix, smooth } from '../math';
import { createBrush, type Stroke } from './brush';
import type { Laid } from './cutouts';
import type { Mesh } from './device';
import type { Drawing } from './encounter';
import type { Palette } from './painter';
import type { Draw } from './recorder';
import { inSight, type WalkFrame } from './walkers';

type Turn = ReturnType<typeof turnAbout>;
type Fall = ReturnType<typeof fallAt>;
type Sheet = Pick<Laid, 'sheet' | 'texture' | 'settled'>;
type Mark = (spot: Point, u: number, v: number, twist?: number) => void;
const knotAt = (at: Turn) => at(-1.57, 5.28);

/** The rock in depth, from its splintered root to the lantern. Join each strip to the last with two repeated ends. */
function stones({ island, chips, hurry }: Fall, at: Turn, clock: number) {
  const all: number[] = [];
  function strip(paint: (mark: Mark) => void, piece?: Piece['sheet'], light = 1) {
    const [left, top] = piece ?? [0, 0];
    const start = all.length;
    const silk = Number(piece === undefined);
    paint(([x, y], u, v, value = light) => {
      if (all.length === start) all.push(x, y, left + u, top + v, value, silk);
      all.push(x, y, left + u, top + v, value, silk);
    });
    all.push(...all.slice(-6));
  }

  for (const [i, { x, y, angle, size }] of chips.entries()) {
    const piece = STONE.chips[i % STONE.chips.length];
    const [, , w, h] = piece;
    const corner = turnAbout(x, y, angle);
    const [rx, ry] = [size * .5, size * .5 * h / w];
    strip((mark) => {
      mark(corner(-rx, ry), 0, 0);
      mark(corner(-rx, -ry), 0, h);
      mark(corner(rx, ry), w, 0);
      mark(corner(rx, -ry), w, h);
    }, piece, .94 + .14 * Math.cos(angle));
  }
  const sun = Math.cos(island.roll - .36);
  const across = (u: number) => (u - 218) * .032;
  strip((mark) => {
    for (const [u, , x, y, z] of RIM) {
      mark(at(across(u), 1.2, z), x, y);
      mark(at(across(u) * .68, -5.5, z * .51), x, Math.min(STONE.cliff[3] - 3, y + 165));
    }
  }, STONE.cliff, 1.08 - .2 * sun);
  strip((mark) => {
    for (const [u, v, , , z] of RIM) {
      mark(at(across(u), 1.2, z - v * .082), u, 0);
      mark(at(across(u), 1.2, z), u, v);
    }
  }, STONE.paving, .76 + .24 * sun);
  strip((mark) => {
    for (const [left, y, right] of LANTERN) {
      const up = 1.17 + (209 - y) * .051;
      mark(at(-1.6 + (left - 137) * .049, up), left, y);
      mark(at(-1.6 + (right - 137) * .049, up), right, y);
    }
  }, STONE.roof, .92 + .08 * sun);
  // One continuous piece of cloth per tail. Its two edges approach where the breeze turns it edge-on.
  for (const short of [true, false]) {
    const count = 28;
    const step = (short ? 6.43 : 9.54) / count;
    let [x, y] = knotAt(at);
    strip((mark) => {
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const phase = 4.16 * clock - t * 8.61 + (short ? 1.42 : 0);
        const breeze = .51 * Math.sin(phase) + .21 * Math.sin(phase * 1.47 + 1.2);
        const angle = .34 + 1.26 * hurry - (short ? .31 : 0) + breeze * (.76 + .48 * t) - t * .81;
        const [c, s] = [Math.cos(angle), Math.sin(angle)];
        const twist = Math.sin(phase - .69);
        const width = (short ? .28 : .5) * (1 - t ** 3.5) * (.33 + .67 * Math.abs(twist));
        mark([x - s * width, y + c * width], t, 1, twist);
        mark([x + s * width, y - c * width], t, -1, twist);
        x += step * c;
        y += step * s;
      }
    });
  }
  return Float32Array.from(all);
}

function lantern(stroke: Stroke, at: Turn, { lift, crossing }: Fall) {
  const lamp = at(-1.61, 1.94);
  // The foot of the shrine and the fleck of amber it leaves on the paving.
  stroke(at(-1.88, 1.12), at(.72, 1.17, -.59), .29, .12, 0x22324d, .6, .09, .5);
  stroke(at(-2.76, 1.15), at(-1.39, 1.08), .14, .14, 0x4a5971);
  stroke(at(-1.4, 1.07), at(-.08, 1.28), .14, .13, 0x273752);
  stroke(at(-2.82, 1.25), at(-1.36, 1.15), .068, .044, 0xffebbd);
  stroke(at(-1.77, 1.17, .23), at(-2.13, 1.2, 1.78), .38, .1, 0xffdc92, .46, 0, 1);
  stroke(lamp, lamp, 2.48, 2.48, 0xffb057, .22, 0, 1);
  stroke(lamp, lamp, .93, .93, 0xffe4a5, .61, 0, 1);

  const knot = knotAt(at);
  stroke(at(-1.9, 5.27), knot, .12, .26, 0xb42121);
  stroke(knot, at(-1.29, 5.29), .2, .12, 0xff6128);
  stroke(at(-1.64, 5.42), at(-1.53, 5.08), .08, .056, 0xffda7b);

  // A hair of the painted current stretches to the last tooth of rock, breaks and catches again.
  if (!lift) return;
  const root = at(2.51, -4.49, 1.17);
  const [dx, dy] = crossing > 0 ? STEP : [0, 0];
  const bolt: Point = [7.63 - dx, -10.33 - dy];
  const elbow: Point = [mix(root[0], bolt[0], .4) - .8, mix(root[1], bolt[1], .4) - .31];
  stroke(root, elbow, .89, .43, 0x68bfff, .59 * lift, -.24, 1);
  stroke(root, elbow, .12, .067, 0xd2faff, lift, -.24);
  stroke(elbow, bolt, .08, .027, 0xc8eaff, lift, .6);
  stroke(root, at(1.22, -3.58, 1.49), .103, .018, 0xc7eeff, lift, .18);
  stroke(root, root, 1.37, 1.37, 0x92e1ff, .77 * lift, 0, 1);
  stroke(root, root, .23, .23, 0xeaffff, lift);
}

export function createFallingIsle({ device, quad, surroundings: textures, discover }: Palette) {
  const [east, north] = PERCH;
  const [wide, high] = [17, 10];
  const pit: Extent = [east + SPRAY[0] - wide, north + LIP[1] - high, east + LIP[0] + wide, north + SPRAY[1] + high];
  const returned: Point = [east + STEP[0], north + STEP[1]];
  let begun: number | undefined;
  let brush: ReturnType<typeof createBrush> | undefined;
  let rock: Mesh | undefined;
  return {
    paint(draw: Draw, frame: WalkFrame, laid: readonly Sheet[]) {
      const { look, clock, moving } = frame;
      const near = inSight(frame, pit, 18);
      if (!near) {
        begun = undefined;
        return;
      }
      if (begun === undefined && (moving || !holds(look.ground, PERCH))) return;
      const stone = laid.find(({ sheet }) => sheet.pieces === SHARDS);
      if (!stone || !device.ready('shard', 'gilt', 'rift')) return;
      begun ??= clock;
      brush ??= createBrush(device, 32);
      rock ??= device.mesh({ row: 'shard' });
      const age = clock - begun;
      const pose = fallAt(age);
      const { island: { x, y, roll, pitch }, crossing, caught } = pose;
      if (caught) discover();
      const at = turnAbout(x, y, roll, pitch);
      const amount = near * stone.settled * smooth(age / .56);
      const stream = stones(pose, at, clock);
      lantern(brush.scaled(1), at, pose);
      const gilt = brush.take();
      // Between the first chip and the last tip of silk, show both ends of the very same strip.
      const views = crossing < -1.6 ? [PERCH] : crossing > .65 ? [returned] : [PERCH, returned];
      for (const spot of views) {
        const numbers = { origin: look.on(spot), amount };
        draw({ pipeline: 'shard', mesh: rock, stream, textures: { ...textures, picture: stone.texture }, numbers });
        draw({ pipeline: 'gilt', ...gilt, textures, numbers });
      }
      const [w, h] = [look.scale * wide, look.scale * high];
      for (const [i, edge] of [LIP, SPRAY].entries()) {
        if (!i && (crossing < -1.6 || crossing > 1.2)) continue;
        const [cx, cy] = look.on([east + edge[0], north + edge[1]]);
        draw({ pipeline: 'rift', mesh: quad, textures, numbers: { area: [cx - w, cy - h, w * 2, h * 2], crossing, amount, high: i } });
      }
    },
  } satisfies Drawing;
}
