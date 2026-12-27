import { RISE, TILT } from '@daoyuan/world-map/ui/tooling';
import { BRUSHES } from './brushes';

const [CLAWS, BEADS, HEADS, PEARLS] = [26, 40, 110, 9];
const GRAINS = CLAWS * BEADS + HEADS;
/** What both the shaders and the programs around them have to know. */
export const SIZES = {
  TILT, RISE,
  /** The strands of a wave, and the points of each. */
  ACROSS: 65, ALONG: 129,
  /** The claws for which a wave has room and the beads of each, the heads of foam on it, and all its beads together. */
  CLAWS, BEADS, HEADS, GRAINS,
  /** The beads of a drop. */
  PEARLS,
  /** How often a stroke bends, the strokes of a brush for which a wave has room, and how many brushes there are. */
  BENDS: 40, MOST_STROKES: 1024, KINDS: BRUSHES.length,
  /** The most waves at once, and the most drops on one side of the Kun: those take the place of the beads of a wave. */
  MOST_WAVES: 96, MOST_DROPS: Math.floor(GRAINS / PEARLS),
} as const;
/** The same for the shaders. It stands before their code. */
export const constants = Object.entries(SIZES).map(([name, value]) => `const ${name} = ${value};\n`).join('');
