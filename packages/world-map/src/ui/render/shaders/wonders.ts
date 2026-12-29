import type { OnDemand } from '../pipelines';
import { STAGES as alchemy } from './alchemy';
import { STAGES as ape } from './ape';
import { STAGES as army } from './army';
import { STAGES as bargain } from './bargain';
import { STAGES as bottle } from './bottle';
import { STAGES as brush } from './brush';
import { STAGES as caravan } from './caravan';
import { STAGES as chest } from './chest';
import { STAGES as city } from './city';
import { STAGES as cranes } from './cranes';
import { STAGES as deer } from './deer';
import { STAGES as desk } from './desk';
import { STAGES as dragon } from './dragon';
import { STAGES as duel } from './duel';
import { STAGES as dunes } from './dunes';
import { STAGES as explosion } from './explosion';
import { STAGES as explosionFigure } from './explosion-figure';
import { STAGES as explosionLotus } from './explosion-lotus';
import { STAGES as explosionSpell } from './explosion-spell';
import { STAGES as explosionStrands } from './explosion-strands';
import { STAGES as explosionStreams } from './explosion-streams';
import { STAGES as explosionSword } from './explosion-sword';
import { STAGES as explosionTraces } from './explosion-traces';
import { STAGES as fallingIsle } from './falling-isle';
import { STAGES as falls } from './falls';
import { STAGES as feather } from './feather';
import { STAGES as ferry } from './ferry';
import { STAGES as fishing } from './fishing';
import { STAGES as footprints } from './footprints';
import { STAGES as fox } from './fox';
import { STAGES as ghosts } from './ghosts';
import { STAGES as ginseng } from './ginseng';
import { STAGES as gourd } from './gourd';
import { STAGES as hundred } from './hundred';
import { STAGES as kun } from './kun';
import { STAGES as link } from './link';
import { STAGES as login } from './login';
import { STAGES as market } from './market';
import { STAGES as monk } from './monk';
import { STAGES as moons } from './moons';
import { STAGES as peaches } from './peaches';
import { STAGES as practice } from './practice';
import { STAGES as shed } from './shed';
import { STAGES as skiff } from './skiff';
import { STAGES as suns } from './suns';
import { STAGES as sunset } from './sunset';
import { STAGES as tails } from './tails';
import { STAGES as tenth } from './tenth';
import { STAGES as veins } from './veins';
import { STAGES as web } from './web';
import { STAGES as wedding } from './wedding';
import { STAGES as woodcutter } from './woodcutter';
import type { Stage } from './source';

/** The shaders of all that is only drawn once a reader comes close to it. Only a device takes them from here: whatever the map begins with does without. */
export const WONDERS = {
  ...alchemy, ...ape, ...army, ...bargain, ...bottle, ...brush, ...caravan, ...chest, ...city, ...cranes, ...deer, ...desk, ...dragon, ...duel,
  ...dunes, ...explosion, ...explosionFigure, ...explosionLotus, ...explosionSpell, ...explosionStrands, ...explosionStreams,
  ...explosionSword, ...explosionTraces, ...fallingIsle, ...falls, ...feather, ...ferry, ...fishing, ...footprints, ...fox, ...ghosts,
  ...ginseng, ...gourd, ...hundred, ...kun, ...link, ...login, ...market, ...monk, ...moons, ...peaches, ...practice, ...shed, ...skiff,
  ...suns, ...sunset, ...tails, ...tenth, ...veins, ...web, ...wedding, ...woodcutter,
} satisfies Readonly<Record<OnDemand, Stage>>;
