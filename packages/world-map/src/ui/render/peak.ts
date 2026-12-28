import type { Point } from '@daoyuan/world-map/atlas';
import { around, holds, overlap } from '../art/ground';
import type { Picture } from '../art/index';
import { onPeak, PEAK, PEAK_ROOT } from '../art/peak';
import { PEAK_PICTURE } from '../art/pictures';
import { depthIn } from '../art/sites';
import { PAINTED, type Piece, type Sheet } from '../life/movement';
import { createPeak, visiblePeak, type Peak } from '../life/peak';
import { smooth } from '../math';
import type { Cutouts } from './cutouts';
import type { Drag, Encounter } from './encounter';
import type { Frame } from './look';
import type { Pictures } from './pictures';

const { clearing, hips, pixels, leg: [left, top, w, h], root: [cx, cy] } = PEAK;
const by = (x: number, y: number): Point => [x / pixels, -y / pixels];
const piece = (sheet: Piece['sheet'], x: number, y: number, hinge = PEAK_ROOT): Piece => ({
  kind: 'front', sheet, at: onPeak(x, y), hinge, end: [hinge[0], hinge[1] - 1],
});
const veil = (sheet: Piece['sheet'], y: number): Piece => ({ ...piece(sheet, cx - sheet[2] / 2, y, onPeak(cx, y)), runs: true });
const valley = piece(PEAK.valley, clearing[0], clearing[1]);
const body = piece(PEAK.rock, clearing[0], clearing[1]);
const legs = hips.map(([x, y], i) => piece([left + w * i, top, w, h], x - w / 2, y - 24, onPeak(x, y)));
const shadow = veil(PEAK.shade, 407);
const bank = veil(PEAK.bank, 334);
const curl = veil(PEAK.wisp, 361);
const sheet: Sheet = { at: [...PEAK_ROOT, 48], pieces: [valley, shadow, ...legs, body, bank, curl] };
const reach = around(sheet.at);

/** Opposite pairs step together. A planted sole holds while its shoulder swings over it. */
function place({ x, y, tilt, stand, stride, cloud, feet, amount }: Peak) {
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
  const raised = smooth(stand / .39);
  const stretch = smooth((stand - .65) / .3);
  const shows = 1 - smooth((cloud - .58) / .36);
  return (part: Piece) => {
    if (part === valley) return { ...PAINTED, shown: smooth((amount - .38) / .53) };
    if (part === body) return { ...PAINTED, move: by(x, y), tilt, shown: shows };
    if (part === shadow) return { ...PAINTED, move: by(x, y + stand * 72), shown: .66 * raised * shows };
    if (part === bank) return {
      ...PAINTED, move: by(x * .65, y * .4 + 77 * stand - 205 * cloud),
      wide: 1 + cloud * .78, shown: .82 - .55 * stand + .18 * cloud,
    };
    if (part === curl) return {
      ...PAINTED, move: by(x + 38 * Math.sin(stride * Math.PI) - 48 * cloud, y + 83 * stand - 117 * cloud),
      shown: .62 - .27 * stand + .35 * cloud,
    };

    const i = legs.indexOf(part);
    const [u, v] = hips[i];
    const side = u < cx ? -1 : 1;
    const roll = (u - cx) * sin;
    const [dx, dy] = feet[i === 0 || i === 3 ? 1 : 0];
    const across = stand * side * (i < 2 ? 3 : 15) + dx;
    const down = 42 + (i < 2 ? 44 : 60) * raised + 44 * stretch + roll + dy;
    return {
      ...PAINTED,
      move: by(x + (u - cx) * (cos - 1) + (v - cy) * sin, y - roll + (v - cy) * (cos - 1)),
      tilt: Math.atan2(across, down), wide: Math.hypot(across, down) / 110,
      shown: smooth(stand / .24) * shows,
    };
  };
}

export function createMountain(cutouts: Cutouts, show: Pictures['show']) {
  const peak = createPeak();
  let near = false;
  let visible = false;
  let pose: Peak | undefined;
  return {
    needs({ look, passing }: Frame): readonly Picture[] {
      near = !passing && overlap(look.ground, reach) && visiblePeak(look.view.scale, look.ratio);
      return near ? [PEAK_PICTURE] : [];
    },
    lay(frame: Frame) {
      const ink = near ? show(PEAK_PICTURE, frame.now) : undefined;
      pose = peak.at(frame.clock, frame.held);
      visible = !!ink && (!pose || pose.cloud < .68);
      if (!ink || !pose) return undefined;
      return cutouts.lay({ sheet, texture: ink.texture, age: 0, settled: 1, opacity: pose.amount, fringe: 16 }, frame, place(pose));
    },
    /** Invert the last painted rigid motion, so that the pines answer even in mid-step. */
    under([east, north]: Point, room: number) {
      if (!visible) return undefined;
      const dx = (east - PEAK_ROOT[0]) * pixels - (pose?.x ?? 0);
      const dy = (PEAK_ROOT[1] - north) * pixels - (pose?.y ?? 0);
      const [c, s] = [Math.cos(pose?.tilt ?? 0), Math.sin(pose?.tilt ?? 0)];
      return depthIn(PEAK.outline, [cx + dx * c - dy * s, cy + dy * c + dx * s]) >= -room * pixels ? { tap: peak.tap } : undefined;
    },
    drag({ first, by: [x, y], ground, scale, ratio, clock }: Drag) {
      if (visiblePeak(scale, ratio) && holds(ground, PEAK_ROOT)) peak.drag(first, x, y, scale, clock);
    },
  } satisfies Encounter;
}
