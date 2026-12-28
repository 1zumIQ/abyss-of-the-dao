'use client';

/** What the programs in `tooling` have to know of the painting and of the wonders whose art they make. The map itself takes nothing from here. */
export { BARED, BARED_SIZE, FALL_SCALE, FALLS_ON, GAP, GLIMPSED, GLIMPSED_SIZE } from './art/army';
export { CITY, CITY_SHEET } from './art/city';
export { EYES, FILMED, FILMED_SCALE, LANDS, LANDS_SIZE, SCENES, STANDING_SCALE, STANDS_ON, SWELLS } from './art/deer';
export { DRAGON, EMBERS_SHEET, FIRE_LIGHT, FIRE_REACH, FIRES, GLOW_WIDTH, sheetOf } from './art/dragon';
export { FILMS, FRAMES_A_SECOND, SHEETS } from './art/films';
export { KUN, KUN_DEEP, KUN_SHEET, RISE, TILT, WATER_EDGE, WATER_GROUND, WATER_REACH } from './art/kun';
export { TIMES } from './art/lands';
export { CHANGED_MOTION, MAP_PIXELS, MOTION, OUTLINE_PIXELS, SEA_SHORE, WINDOW_SHORE } from './art/motion';
export { FINEST_LEVEL, ORIGIN, SCROLL, TILE_FADES, TILE_OVERLAP, TILE_PIXELS, TILE_UNITS, WALL, WHOLE_LEVEL } from './art/scroll';
export { SITES, WANDERER_SIZE } from './art/sites';
export { VEIN_PASSES, VEIN_WALLS, VEINS } from './art/veins';
export { WONDERS } from './art/wonders';
export { FALL, FALL_FROM } from './life/army';
export { CITY_TIME } from './life/city';
export { TREMBLES } from './life/deer';
export { ASIDE, UPON } from './life/dragon';
export { BREACH, SOUND, WATERS } from './life/kun';
export { clamp, mix, smooth, TURN } from './math';
export { WINDOW_EDGE } from './render/contract';
