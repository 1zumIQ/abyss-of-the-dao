/** Tells the programs in Python what the map knows, out of its own code. `facts.py` reads it. */
import { BREACH, CHANGED_MOTION, CITY, CITY_SHEET, CITY_TIME, DRAGON, EYES, FILMED, FILMS, FINEST_LEVEL, FIRES, FRAMES_A_SECOND, KUN, KUN_SHEET, LANDS, MOTION, ORIGIN, SCENES, SCROLL, SHEETS, SOUND, STANDS_ON, SWELLS, TILE_OVERLAP, TILE_PIXELS, TILE_UNITS, TREMBLES, VEIN_PASSES, VEIN_WALLS, VEINS, WATER_EDGE, WATER_GROUND, WATER_REACH, WATERS, WHOLE_LEVEL, WONDERS } from '@daoyuan/world-map/ui/tooling';

console.log(JSON.stringify({
  scroll: { bounds: SCROLL, west: ORIGIN.west, north: ORIGIN.north, units: TILE_UNITS, pixels: TILE_PIXELS, overlap: TILE_OVERLAP, finest: FINEST_LEVEL, whole: WHOLE_LEVEL },
  windows: MOTION,
  films: FILMS, framesASecond: FRAMES_A_SECOND, sheets: SHEETS,
  veins: { ...VEINS, passes: VEIN_PASSES, walls: VEIN_WALLS },
  city: { ...CITY, sheet: CITY_SHEET, returns: [CITY_TIME.first, CITY_TIME.last] },
  dragon: { ...DRAGON, fires: FIRES },
  kun: { ...KUN, sheet: KUN_SHEET, crossings: { 'kun-breach': BREACH, 'kun-dive': SOUND }, begins: WATERS, reach: WATER_REACH, edge: WATER_EDGE, ground: WATER_GROUND },
  deer: { ...WONDERS.deer, scenes: SCENES, swells: SWELLS, trembles: TREMBLES, windows: CHANGED_MOTION, filmed: FILMED, lands: LANDS, standsOn: STANDS_ON, eyes: EYES },
}));
