/** Tells the programs in Python what the map knows, out of its own code. `facts.py` reads it. */
import { LANDS as REALMS } from '@daoyuan/world-map/atlas';
import * as map from '@daoyuan/world-map/ui/tooling';

console.log(JSON.stringify({
  scroll: {
    bounds: map.SCROLL, west: map.ORIGIN.west, north: map.ORIGIN.north, units: map.TILE_UNITS, pixels: map.TILE_PIXELS, overlap: map.TILE_OVERLAP, fades: map.TILE_FADES,
    finest: map.FINEST_LEVEL, whole: map.WHOLE_LEVEL, wall: map.WALL,
  },
  places: Object.fromEntries(Object.entries(map.SITES).map(([id, { view }]) => [id, view])),
  lands: Object.fromEntries(REALMS.flatMap(({ id, extent }) => (extent ? [[id, extent]] : []))),
  wanderer: map.WANDERER_SIZE,
  windows: map.MOTION, windowEdge: map.WINDOW_EDGE, mapPixels: map.MAP_PIXELS, outlinePixels: map.OUTLINE_PIXELS, shores: { sea: map.SEA_SHORE, window: map.WINDOW_SHORE },
  films: map.FILMS, sheets: map.SHEETS, framesASecond: map.FRAMES_A_SECOND,
  alchemy: map.WONDERS.alchemy,
  chest: { ...map.WONDERS.chest, sheet: map.CHEST_SHEET },
  explosion: { ...map.WONDERS.explosion, windows: map.CHANGED_MOTION.explosion },
  ginseng: { ...map.WONDERS.ginseng, root: map.ROOT_SHEET, rest: map.REST_SHEET, props: map.PROPS_SHEET, dust: map.DUST_SHEET },
  gourd: { ...map.WONDERS.gourd, sheet: map.GOURD_SHEET, sleeper: map.SLEEPER },
  suns: { ...map.WONDERS.suns, sheet: map.SUNS_SHEET, avatar: map.AVATAR, three: map.THREE_SUNS },
  sunset: map.WONDERS.sunset,
  duel: { ...map.WONDERS.duel, heap: map.HEAP, dusk: map.DUSK, duskSize: map.DUSK_SIZE, arms: map.ARMS, bare: map.BARE, dust: map.DUST, sky: map.SKY, strokes: map.STROKES, steel: map.STANDS, gold: map.GOLDEN },
  veins: { ...map.VEINS, passes: map.VEIN_PASSES, walls: map.VEIN_WALLS },
  city: { ...map.CITY, sheet: map.CITY_SHEET, returns: [map.CITY_TIME.first, map.CITY_TIME.last] },
  dragon: {
    ...map.DRAGON, fires: Object.fromEntries(Object.entries(map.FIRES).map(([name, fire]) => [name, { ...fire, sheet: map.sheetOf(fire) }])), light: map.FIRE_LIGHT, reach: map.FIRE_REACH, glowWidth: map.GLOW_WIDTH, embers: map.EMBERS_SHEET, aside: map.ASIDE, upon: map.UPON,
  },
  kun: {
    ...map.KUN, sheet: map.KUN_SHEET, deep: map.KUN_DEEP, crossings: { 'kun-breach': map.BREACH, 'kun-dive': map.SOUND }, begins: map.WATERS, tilt: map.TILT, rise: map.RISE,
    // What the designs of its sea show, which are half as wide again as they are high: the ground that the camera shows then, and where the Kun crosses the sea.
    designs: { leap: { view: map.KUN_COURSE.shot.view(3.3, 1.5).bounds, crossing: map.BREACH }, crown: { view: map.KUN_COURSE.shot.view(10.9, 1.5).bounds, crossing: map.SOUND } },
  },
  times: map.TIMES,
  army: {
    ...map.WONDERS.army, falls: map.FALL, filmedFrom: map.FALL_FROM, film: map.FALLS_ON, filmScale: map.FALL_SCALE, bared: map.BARED, baredSize: map.BARED_SIZE, gap: map.GAP.line, glimpsed: map.GLIMPSED, glimpsedSize: map.GLIMPSED_SIZE,
    windows: map.CHANGED_MOTION.army,
  },
  deer: {
    ...map.WONDERS.deer, scenes: map.SCENES, swells: map.SWELLS, trembles: map.TREMBLES, windows: map.CHANGED_MOTION.deer, eyes: map.EYES,
    filmed: map.FILMED, filmedScale: map.FILMED_SCALE, lands: map.LANDS, landsSize: map.LANDS_SIZE, standsOn: map.STANDS_ON, standingScale: map.STANDING_SCALE,
  },
}));
