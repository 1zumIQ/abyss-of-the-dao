import type { Extent, Point } from '@daoyuan/world-map/atlas';

/** Traced on the 720 by 416 view centred on (-78, -288), with the double eaves on the left.
 * Both the steps and the stone that hides the feet are in pixels of that view, down from its top left. */
export const BRIDGE_SCALE = 16;
export const atBridge = (x: number, y: number): Point => [-78 + (x - 360) / BRIDGE_SCALE, -288 + (208 - y) / BRIDGE_SCALE];
export const BRIDGE: Extent = [...atBridge(130, 340), ...atBridge(593, 60)];

/** From behind the pavilion, up the shallow flight, over the steep arch and into the shadow beside the gold pillar. */
export const BRIDGE_WAY = [
  [84, 260], [146, 273], [198, 283], [238, 292], [275, 304], [310, 311], [334, 303], [364, 282],
  [387, 265], [395, 246], [402, 225], [416, 205], [438, 195], [466, 182], [503, 172], [520, 162],
  [536, 146], [558, 139], [594, 126], [653, 107],
] as const;

/** A row for each stride or gesture, then individual pieces and a tracing of the foreground on the right. */
export const WEDDING_SHEET = {
  cell: 80, foot: 66, steps: 12,
  /** Height of the shaft above a sandal, the drop at rest and the share of the salute spent gathering the feet. */
  shoulder: 26, drop: 3.6, gathered: .35,
  rows: ['bearer', 'companion', 'guide', 'bow', 'elder', 'silk', 'gather', 'stoop', 'climb', 'lead', 'descent', 'canopy'],
  pieces: ['pole', 'shadow', 'gate'],
  mask: { column: 6, x: 136, y: 32, high: 4 },
} as const;

/** Projection of the long side as the road turns away. The curtain and the near rib of the roof share this seam. */
export const chairSide = (turn: number) => ({ x: 9 * turn, y: turn, across: 1 - .5 * turn, rise: -.16 * turn });
