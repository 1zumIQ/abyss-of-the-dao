import { ENCOUNTER_IDS, type EncounterId } from '../art/encounters';
import { ALCHEMY_COURSE } from '../life/alchemy';
import { APE_COURSE } from '../life/ape';
import { ARMY_COURSE } from '../life/army';
import { BARGAIN_COURSE } from '../life/bargain';
import { BOTTLE_COURSE } from '../life/bottle';
import { CHEST_COURSE } from '../life/chest';
import { CITY_COURSE } from '../life/city';
import { DEER_COURSE } from '../life/deer';
import { DESK_COURSE } from '../life/desk';
import { DRAGON_COURSE } from '../life/dragon';
import { DUEL_COURSE } from '../life/duel';
import { EXPLOSION_COURSE } from '../life/explosion';
import { FALLS_COURSE } from '../life/falls';
import { FEATHER_COURSE } from '../life/feather';
import { createWalk } from '../life/footprints';
import { createAttempts } from '../life/fox';
import { createStone } from '../life/ginseng';
import { GOURD_COURSE } from '../life/gourd';
import { HUNDRED_COURSE } from '../life/hundred';
import { KUN_COURSE } from '../life/kun';
import { createLogin } from '../life/link';
import { createKnocks } from '../life/monk';
import { createLake } from '../life/moons';
import { createTeasing } from '../life/rabbit';
import type { Stay } from '../life/stay';
import { SHED_COURSE } from '../life/shed';
import { createPilgrimage } from '../life/suns';
import { SUNSET_COURSE } from '../life/sunset';
import { TENTH_COURSE } from '../life/tenth';
import { createRidges } from '../life/veins';
import { WEB_COURSE } from '../life/web';
import { createAlchemy } from './alchemy';
import { createApe } from './ape';
import { createArmy } from './army';
import { createBargain } from './bargain';
import { createBottle } from './bottle';
import { createCaravan } from './caravan';
import { createChest } from './chest';
import { createCity } from './city';
import { createCranes } from './cranes';
import { createDeer } from './deer';
import { createDesk } from './desk';
import { createDragon } from './dragon';
import { createDuel } from './duel';
import { createSandbank } from './dunes';
import type { Encounter } from './encounter';
import { createExplosion } from './explosion';
import { createFallingIsle } from './falling-isle';
import { createFalls } from './falls';
import { createFeather } from './feather';
import { createFerry } from './ferry';
import { createFishing } from './fishing';
import { createFootprints } from './footprints';
import { createFox } from './fox';
import { createGhosts } from './ghosts';
import { createGinseng } from './ginseng';
import { createGourd } from './gourd';
import { createHundred } from './hundred';
import { createKun } from './kun';
import { createLink } from './link';
import { createMarket } from './market';
import { createMonk } from './monk';
import { createMoons } from './moons';
import { createPeaches } from './peaches';
import { createMountain } from './peak';
import { createPractice } from './practice';
import { createRabbit } from './rabbit';
import { createShed } from './shed';
import { createSkiff } from './skiff';
import { createSuns } from './suns';
import { createSunset } from './sunset';
import { createTails } from './tails';
import { createTenth } from './tenth';
import { createVeins } from './veins';
import { createWeb } from './web';
import { createWedding } from './wedding';
import { createWoodcutter } from './woodcutter';

/** One map, in paint order. A mount only runs when its device has something to show, including at rest. */
export function createEncounters(stay?: Stay) {
  const walk = createWalk();
  const ridges = createRidges();
  const lake = createLake();
  const rabbit = createTeasing();
  const login = createLogin(stay);
  const stone = createStone();
  const pilgrimage = createPilgrimage();
  return {
    ghosts: { mount: createGhosts },
    dunes: { mount: ({ device, quad, surroundings, show }) => createSandbank(device, quad, surroundings, show) },
    practice: { mount: ({ device, surroundings }) => createPractice(device, surroundings) },
    woodcutter: { mount: ({ device, surroundings }) => createWoodcutter(device, surroundings) },
    caravan: { mount: ({ device, surroundings }) => createCaravan(device, surroundings) },
    isle: { mount: ({ device, quad, surroundings }) => createFallingIsle(device, quad, surroundings) },
    peaches: { mount: ({ device, quad, surroundings }) => createPeaches(device, quad, surroundings) },
    market: { still: true, mount: ({ device, show, still }) => createMarket(device, show, still) },
    wedding: { mount: ({ device, show }) => createWedding(device, show) },
    peak: { mount: ({ cutouts, show }) => createMountain(cutouts, show) },
    cranes: { mount: ({ device, surroundings }) => createCranes(device, surroundings) },
    fishing: { mount: ({ device, surroundings }) => createFishing(device, surroundings) },
    skiff: { mount: ({ device, surroundings }) => createSkiff(device, surroundings) },
    tails: { mount: ({ device, surroundings }) => createTails(device, surroundings) },
    ferry: { mount: ({ device, quad, surroundings }) => createFerry(device, quad, surroundings) },
    footprints: { mount: ({ device, surroundings }) => createFootprints(device, surroundings, walk) },
    veins: { ...ridges, mount: (palette) => createVeins(palette, ridges.lights) },
    city: { course: CITY_COURSE, still: true, mount: createCity },
    monk: { ...createKnocks(), still: true, mount: createMonk },
    dragon: { course: DRAGON_COURSE, mount: createDragon },
    kun: { course: KUN_COURSE, still: true, mount: createKun },
    deer: { course: DEER_COURSE, mount: createDeer },
    army: { course: ARMY_COURSE, mount: createArmy },
    alchemy: { course: ALCHEMY_COURSE, still: true, mount: (palette) => createAlchemy(palette, palette.still) },
    web: { course: WEB_COURSE, mount: createWeb },
    moons: { course: lake.course, part: lake.part, press: lake.press, still: true, mount: (palette) => createMoons(palette, lake) },
    tenth: { course: TENTH_COURSE, mount: (palette) => createTenth(palette, palette.device.ready) },
    sunset: { course: SUNSET_COURSE, still: true, mount: createSunset },
    fox: { ...createAttempts(), still: true, mount: (palette) => createFox(palette, palette.still) },
    rabbit: { ...rabbit, still: true, mount: (palette) => createRabbit(palette, palette.still, rabbit.reaction) },
    shed: { course: SHED_COURSE, still: true, mount: (palette) => createShed(palette, palette.still) },
    falls: { course: FALLS_COURSE, mount: createFalls },
    hundred: { course: HUNDRED_COURSE, mount: createHundred },
    bargain: { course: BARGAIN_COURSE, still: true, mount: (palette) => createBargain(palette, palette.still) },
    bottle: { course: BOTTLE_COURSE, still: true, mount: (palette) => createBottle(palette, palette.still) },
    feather: { course: FEATHER_COURSE, still: true, mount: createFeather },
    ape: { course: APE_COURSE, still: true, mount: (palette) => createApe(palette, palette.still) },
    desk: { course: DESK_COURSE, still: true, mount: (palette) => createDesk(palette, palette.still) },
    chest: { course: CHEST_COURSE, still: true, mount: (palette) => createChest(palette, palette.still) },
    explosion: { course: EXPLOSION_COURSE, mount: createExplosion },
    ginseng: { ...stone, still: true, mount: (palette) => createGinseng(palette, palette.still, stone.story) },
    gourd: { course: GOURD_COURSE, still: true, mount: (palette) => createGourd(palette, palette.still) },
    suns: { ...pilgrimage, still: true, mount: (palette) => createSuns(palette, pilgrimage.story) },
    duel: { course: DUEL_COURSE, mount: createDuel },
    // Not a copy, which would stay as it is now: the login changes with the reader.
    link: Object.assign(login, { mount: (palette: Parameters<Encounter['mount']>[0]) => createLink(palette, login) }),
  } satisfies Readonly<Record<EncounterId, Encounter>>;
}
export type Encounters = ReturnType<typeof createEncounters>;

export const entriesOf = (encounters: Encounters) => ENCOUNTER_IDS.map((id): [EncounterId, Encounter] => [id, encounters[id]]);
