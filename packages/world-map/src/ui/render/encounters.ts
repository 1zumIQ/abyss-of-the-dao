import type { Point } from '@daoyuan/world-map/atlas';
import { PASS as WESTERN_PASS } from '../art/caravan';
import { SPAN } from '../art/cranes';
import { ENCOUNTER_IDS, type EncounterId, type TargetId } from '../art/encounters';
import { PERCH } from '../art/falling-isle';
import { GHOSTS } from '../art/ghosts';
import { middleOf, under, type Window } from '../art/ground';
import { MARKET } from '../art/market';
import { PEAK_ROOT } from '../art/peak';
import { BRIDGE } from '../art/wedding';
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
import { STAR } from '../life/dunes';
import { EXPLOSION_COURSE } from '../life/explosion';
import { FALLS_COURSE } from '../life/falls';
import { FEATHER_COURSE } from '../life/feather';
import { LANDING } from '../life/ferry';
import { BANK } from '../life/fishing';
import { CLIFF, createWalk } from '../life/footprints';
import { createAttempts } from '../life/fox';
import { createStone } from '../life/ginseng';
import { GOURD_COURSE } from '../life/gourd';
import { HUNDRED_COURSE } from '../life/hundred';
import { KUN_COURSE } from '../life/kun';
import { createLogin } from '../life/link';
import { createKnocks } from '../life/monk';
import { createLake } from '../life/moons';
import { BEND } from '../life/peaches';
import { LEDGE } from '../life/practice';
import { createTeasing } from '../life/rabbit';
import { SHED_COURSE } from '../life/shed';
import { PASS as SAND_PASS } from '../life/skiff';
import type { Stay } from '../life/stay';
import { createPilgrimage } from '../life/suns';
import { SUNSET_COURSE } from '../life/sunset';
import { GROVE } from '../life/tails';
import { TENTH_COURSE } from '../life/tenth';
import { createRidges } from '../life/veins';
import { WEB_COURSE } from '../life/web';
import { FORD } from '../life/woodcutter';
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
import type { Palette } from './painter';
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

/** The ground around a spot, or beside one from which a scene needs its room. */
const beside = ([x, y]: Point, east: number, north: number, half: number): Window => [x + east, y + north, half];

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
    ghosts: { sight: beside(middleOf(under(GHOSTS.way)), 0, 4, 30), mount: createGhosts },
    dunes: { sight: beside(STAR, 0, 10, 42), mount: createSandbank },
    practice: { sight: beside(LEDGE, -22, 3, 36), mount: createPractice },
    woodcutter: { sight: beside(FORD, 0, 16, 32), mount: createWoodcutter },
    caravan: { sight: beside(WESTERN_PASS, 0, 0, 30), mount: createCaravan },
    isle: { sight: beside(PERCH, 0, -8, 38), mount: createFallingIsle },
    peaches: { sight: beside(BEND, 0, 1, 26), mount: createPeaches },
    market: { sight: beside(middleOf(MARKET), 0, 0, 24), still: true, mount: createMarket },
    wedding: { sight: beside(middleOf(BRIDGE), 0, 0, 24), mount: createWedding },
    peak: { sight: beside(PEAK_ROOT, 0, 4, 50), mount: createMountain },
    cranes: { sight: beside(middleOf(SPAN), 0, 0, 34), mount: createCranes },
    fishing: { sight: beside(BANK, 5, 0, 22), mount: createFishing },
    skiff: { sight: beside(SAND_PASS, 0, 14, 60), mount: createSkiff },
    tails: { sight: beside(GROVE, 0, 20, 52), mount: createTails },
    ferry: { sight: beside(LANDING, -7, -3, 26), mount: createFerry },
    footprints: { sight: beside(CLIFF, 80, 5, 90), mount: (palette) => createFootprints(palette, walk) },
    veins: { ...ridges, mount: (palette) => createVeins(palette, ridges.lights) },
    city: { course: CITY_COURSE, still: true, mount: createCity },
    monk: { ...createKnocks(), still: true, mount: createMonk },
    dragon: { course: DRAGON_COURSE, mount: createDragon },
    kun: { course: KUN_COURSE, still: true, mount: createKun },
    deer: { course: DEER_COURSE, mount: createDeer },
    army: { course: ARMY_COURSE, mount: createArmy },
    alchemy: { course: ALCHEMY_COURSE, still: true, mount: createAlchemy },
    web: { course: WEB_COURSE, mount: createWeb },
    moons: { course: lake.course, part: lake.part, press: lake.press, still: true, mount: (palette) => createMoons(palette, lake) },
    tenth: { course: TENTH_COURSE, mount: createTenth },
    sunset: { course: SUNSET_COURSE, still: true, mount: createSunset },
    fox: { ...createAttempts(), still: true, mount: createFox },
    rabbit: { ...rabbit, still: true, mount: (palette) => createRabbit(palette, rabbit.reaction) },
    shed: { course: SHED_COURSE, still: true, mount: createShed },
    falls: { course: FALLS_COURSE, mount: createFalls },
    hundred: { course: HUNDRED_COURSE, mount: createHundred },
    bargain: { course: BARGAIN_COURSE, still: true, mount: createBargain },
    bottle: { course: BOTTLE_COURSE, still: true, mount: createBottle },
    feather: { course: FEATHER_COURSE, still: true, mount: createFeather },
    ape: { course: APE_COURSE, still: true, mount: createApe },
    desk: { course: DESK_COURSE, still: true, mount: createDesk },
    chest: { course: CHEST_COURSE, still: true, mount: createChest },
    explosion: { course: EXPLOSION_COURSE, mount: createExplosion },
    ginseng: { ...stone, still: true, mount: (palette) => createGinseng(palette, stone.story) },
    gourd: { course: GOURD_COURSE, still: true, mount: createGourd },
    suns: { ...pilgrimage, still: true, mount: (palette) => createSuns(palette, pilgrimage.story) },
    duel: { course: DUEL_COURSE, mount: createDuel },
    // Not a copy, which would stay as it is now: the login changes with the reader.
    link: Object.assign(login, { mount: (palette: Palette) => createLink(palette, login) }),
  } satisfies Readonly<Record<TargetId, Encounter> & Record<Exclude<EncounterId, TargetId>, Encounter & Readonly<{ sight: Window }>>>;
}
export type Encounters = ReturnType<typeof createEncounters>;

export const entriesOf = (encounters: Encounters) => ENCOUNTER_IDS.map((id): [EncounterId, Encounter] => [id, encounters[id]]);
