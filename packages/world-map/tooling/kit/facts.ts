/** Tells the programs in Python what the map knows, out of its own code. `facts.py` reads it. */
import { LANDS as REALMS } from '@daoyuan/world-map/atlas';
import { BREACH, CHANGED_MOTION, CITY, CITY_SHEET, CITY_TIME, DRAGON, EMBERS_SHEET, EYES, FILMS, FINEST_LEVEL, FIRES, FRAMES_A_SECOND, KUN, KUN_SHEET, LANDS, MOTION, ORIGIN, RISE, SCENES, SCROLL, SITES, SOUND, STANDS_ON, SWELLS, TILE_OVERLAP, TILE_PIXELS, TILE_UNITS, TILT, TREMBLES, VEIN_PASSES, VEIN_WALLS, VEINS, WHOLE_LEVEL, WONDERS } from '@daoyuan/world-map/ui/tooling';

console.log(JSON.stringify({
  scroll: { bounds: SCROLL, west: ORIGIN.west, north: ORIGIN.north, units: TILE_UNITS, pixels: TILE_PIXELS, overlap: TILE_OVERLAP, finest: FINEST_LEVEL, whole: WHOLE_LEVEL },
  places: Object.fromEntries(Object.entries(SITES).map(([id, { view }]) => [id, view])),
  lands: Object.fromEntries(REALMS.flatMap(({ id, extent }) => (extent ? [[id, extent]] : []))),
  windows: MOTION,
  films: FILMS, framesASecond: FRAMES_A_SECOND,
  veins: { ...VEINS, passes: VEIN_PASSES, walls: VEIN_WALLS },
  city: { ...CITY, sheet: CITY_SHEET, returns: [CITY_TIME.first, CITY_TIME.last] },
  dragon: { ...DRAGON, fires: FIRES, embers: EMBERS_SHEET },
  kun: { ...KUN, sheet: KUN_SHEET, crossings: { 'kun-breach': BREACH, 'kun-dive': SOUND }, tilt: TILT, rise: RISE },
  deer: { ...WONDERS.deer, scenes: SCENES, swells: SWELLS, trembles: TREMBLES, windows: CHANGED_MOTION, lands: LANDS, standsOn: STANDS_ON, eyes: EYES },
}));
