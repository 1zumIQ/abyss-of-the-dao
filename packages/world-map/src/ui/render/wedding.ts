import type { Point } from '@daoyuan/world-map/atlas';
import type { Picture } from '../art/index';
import { WEDDING_PICTURE } from '../art/pictures';
import { atBridge, BRIDGE, BRIDGE_SCALE, chairSide, WEDDING_SHEET } from '../art/wedding';
import { curtainAt, weddingAt } from '../life/wedding';
import { smooth } from '../math';
import { fitted } from './contents';
import type { Device, Mesh } from './device';
import type { Encounter } from './encounter';
import { latest, type Frame, type Look } from './look';
import { QUAD } from './meshes';
import { paintOpacity, type Pictures } from './pictures';
import type { Draw } from './recorder';
import { inSight } from './walkers';

const { rows, steps, pieces, gathered, shoulder } = WEDDING_SHEET;
const origin = atBridge(0, 0);
const away = (x: number) => 1 - .16 * smooth((x - 320) / 240) - .14 * smooth((x - 507) / 61);
const visible = (x: number) => smooth((x - 164) / 49) * smooth((592 - x) / 36);
const stride = (step: number) => (step - Math.floor(step)) * steps;
const stairs = (x: number) => x > 365 && x < 444;

/** A single sheet, including the shadows under the baskets and the railing in front of them. */
function crossing({ front, rear, guide, bow, elder, chair: [x, y] }: ReturnType<typeof weddingAt>, lift: number) {
  const all: number[] = [];
  const put = (at: number, down: number, size: number, column: number, row: number, rise = 0, vertical?: Point) => {
    const shows = visible(at);
    if (!shows) return;
    const light = .2 + .58 * smooth((at - 211) / 74) + .2 * smooth((at - 464) / 42) - .75 * smooth((at - 541) / 38);
    all.push(at, down, size, rise, column, row, shows, light, vertical?.[0] ?? -rise, vertical?.[1] ?? size);
  };
  const load = away(x);
  const slope = smooth((rear.y - front.y - 20) / 40);
  put(562, 144, 1, pieces.indexOf('gate'), rows.length);
  put(x, (front.y + rear.y) / 2, load, pieces.indexOf('shadow'), rows.length);
  const salute = (guide.rest * gathered + bow * (1 - gathered)) * (steps - 1);
  const leader = salute ? 'bow' : stairs(guide.x) ? 'lead' : 'guide';
  put(guide.x - 4 * bow, guide.y - 3 * bow, away(guide.x), salute || stride(guide.step), rows.indexOf(leader));
  // From the foot of the stairs we see the backs of the rear pair and the front pair beyond the box.
  const [dx, dy] = [(6.4 + 3.6 * slope) * load, (4.7 - 2.6 * slope) * load];
  const shoulders = (man: typeof front) => man.y - shoulder * away(man.x) - man.lift;
  const [a, b] = [shoulders(rear), shoulders(front)];
  const pair = (man: typeof front) => {
    const size = away(man.x);
    const column = man.rest ? man.rest * (steps - 1) : stride(man.step);
    put(man.x - dx, man.y - dy, size, column, rows.indexOf(man.rest ? 'stoop' : stairs(man.x) ? 'climb' : 'companion'));
    put(man.x + dx, man.y + dy, size, column, rows.indexOf(man.rest ? 'gather' : stairs(man.x) ? 'climb' : 'bearer'));
  };
  for (const side of [-1, 1]) put(x + dx * side + 4 * slope, (a + b) / 2 + dy * side, (front.x - rear.x) / 56, pieces.indexOf('pole'), rows.length, (b - a) / 56);
  pair(front);
  const turn = Math.max(slope, .78 * smooth((x - 519) / 36));
  const side = chairSide(turn);
  const lean = (rear.lift - front.lift) * .009;
  put(x + side.x * load, y + side.y * load, side.across * load, lift * (steps - 1), rows.indexOf('silk'), side.rise * load + lean, [-lean, load]);
  put(x, y, load, turn * (steps - 1), rows.indexOf('canopy'), lean);
  pair(rear);
  put(elder.x, elder.y, away(elder.x), stride(elder.step), rows.indexOf(stairs(elder.x) ? 'descent' : 'elder'));
  return Float32Array.from(all);
}

export function createWedding(device: Pick<Device, 'mesh' | 'ready'>, show: Pictures['show']) {
  const sheetFor = latest(({ scale }: Look) => fitted(WEDDING_PICTURE, scale));
  let mesh: Mesh | undefined;
  let begun: number | undefined;
  let amount = 0;
  let lifted = -Infinity;
  let chair: Readonly<{ centre: Point; unit: number }> | undefined;
  return {
    needs(frame: Frame): readonly Picture[] {
      amount = inSight(frame, BRIDGE, 6);
      if (!amount) begun = undefined;
      return amount ? [sheetFor(frame.look)] : [];
    },
    /** Only the visible box intercepts a press. The ground around it still belongs to the nine veins. */
    under([east, north]: Point, room: number) {
      if (!chair) return undefined;
      const { centre, unit } = chair;
      if (Math.abs(east - centre[0]) >= 22 * unit + room || Math.abs(north - centre[1]) >= 28 * unit + room) return undefined;
      return { tap(clock: number) { if (!curtainAt(clock - lifted)) lifted = clock; } };
    },
    paint(draw: Draw, { look, now, clock, moving }: Frame) {
      chair = undefined;
      if (!amount || (begun === undefined && moving)) return;
      const sheet = show(WEDDING_PICTURE, now);
      if (!sheet || !device.ready('wedding')) return;
      mesh ??= device.mesh({ row: 'corner', data: QUAD }, { row: 'wedding' });
      begun ??= clock;
      const action = weddingAt(clock - begun);
      const opacity = amount * paintOpacity(now - sheet.since);
      const [x, y] = action.chair;
      if (opacity * visible(x) > .35) {
        const size = away(x);
        chair = { centre: atBridge(x, y - 34 * size), unit: size / BRIDGE_SCALE };
      }
      draw({
        pipeline: 'wedding', mesh, stream: crossing(action, curtainAt(clock - lifted)),
        textures: { picture: sheet.texture }, numbers: { origin: look.on(origin), opacity },
      });
    },
  } satisfies Encounter;
}
