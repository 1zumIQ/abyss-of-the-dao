import type { Extent } from '@daoyuan/world-map/atlas';
import { studied } from './ground';

/** The span below the twin waterfalls. Traced from the top left of the 1344 by 816 stage at -29,-1116,16. */
export const INK_SCALE = 16;
export const atSpan = studied([-29, -1116], [672, 408], INK_SCALE);
export const SPAN: Extent = [...atSpan(200, 645), ...atSpan(1160, 35)];

/** The gap between the eaves and above the back rail, for presses on a half-hidden wing. */
export const OPEN_AIR = [
  [262, 60], [1081, 60], [1081, 368], [1007, 488], [980, 524], [878, 528], [749, 514],
  [590, 473], [455, 411], [403, 384], [395, 312], [350, 304], [302, 254], [362, 219], [274, 171],
] as const;

/** Out through the lit doorway, down the steps, across the boards and behind the near eaves. */
export const BOARDS = [
  [245, 385], [307, 398], [343, 415], [399, 451], [455, 481], [521, 508],
  [589, 531], [675, 555], [760, 573], [841, 582], [911, 586], [975, 583],
  [1016, 578], [1054, 567], [1125, 548],
] as const;
