import { ALCHEMY } from './alchemy';
import { APE } from './ape';
import { BARED, BARED_SIZE, GLIMPSED, GLIMPSED_SIZE } from './army';
import { BARGAIN, STREET_SCALE } from './bargain';
import { BOTTLE } from './bottle';
import { CHEST, CHEST_SHEET } from './chest';
import { CITY, CITY_SHEET } from './city';
import { LANDS, LANDS_SIZE, STANDING_SCALE, STANDS_ON } from './deer';
import { DESK } from './desk';
import { DRAGON, EMBERS_SHEET, FIRES, GLOW_WIDTH, sheetOf } from './dragon';
import { ARMS, BARE, DUSK, DUSK_SIZE, DUST, SKY, STROKES } from './duel';
import { EXPLOSION } from './explosion';
import { CELS } from './explosion-cels';
import { FILMS, type FilmId } from './films';
import { FOX } from './fox';
import { DUST_SHEET, GINSENG, PROPS_SHEET, REST_SHEET, ROOT_SHEET } from './ginseng';
import { GOURD, GOURD_SHEET } from './gourd';
import type { Keeping, Picture } from './index';
import { KUN, KUN_DEEP, KUN_SHEET } from './kun';
import { LAMPS, LIGHT_SPAN } from './market';
import { MONK, MONK_SHEET } from './monk';
import { CARP_LENGTH, CARP_SHEET } from './moons';
import { RABBIT_SHEET } from './rabbit';
import { SHED } from './shed';
import { AVATAR, SUNS, SUNS_SHEET } from './suns';
import { SUNSET } from './sunset';
import { TENTH } from './tenth';
import { BRIDGE_SCALE, WEDDING_SHEET } from './wedding';

/** What the wonders show and wake with, loaded apart from the painting. */
const files = import.meta.glob<string>('./wonders/*.{avif,webp}', { eager: true, import: 'default', query: '?url&no-inline' });
const pictureOf = (name: string, keeping: Keeping, kind = 'avif'): Picture => ({ key: `wonders/${name}`, url: files[`./wonders/${name}.${kind}`], keeping });
/** One that can be loaded smaller, with how many pixels it is wide and how many 亿里 it covers with them. */
export type Sized = Picture & Readonly<{ width: number; units: number }>;
const across = (name: string, keeping: Keeping, width: number, units: number): Sized => ({ ...pictureOf(name, keeping), width, units });
const wideOf = ([west, , east]: readonly number[]) => east - west;

const { cub: { grid: [acrossCub], size: [cubWidth], pixels: [cubPixels] }, hand: { grid: [acrossHand], size: [handWidth], pixels: [handPixels] } } = APE;
export const APE_PICTURES = {
  cub: across('ape', 'exact', acrossCub * cubPixels, acrossCub * cubWidth / APE.scale),
  hand: across('ape-hand', 'exact', acrossHand * handPixels, acrossHand * handWidth / APE.scale),
} as const;

export const FALLS_ROCK = pictureOf('falls', 'exact', 'webp');
export const FEATHER_PICTURES = {
  bend: pictureOf('feather-bend', 'packed'), abyss: pictureOf('feather-abyss', 'packed'), sage: pictureOf('feather-sage', 'exact'),
} as const;

const fingers = DESK.hand.width * DESK.hand.columns;
export const DESK_PICTURES = {
  table: across('desk', 'exact', DESK.width, DESK.width * DESK.pineWidth / DESK.sheet.pine[2]),
  hand: across('desk-hand', 'exact', fingers * DESK.hand.density, fingers / DESK.scale),
} as const;
export const BOTTLE_PICTURES = {
  house: across('bottle-house', 'exact', BOTTLE.resting, wideOf(BOTTLE.shore)),
  glass: across('bottle-glass', 'exact', BOTTLE.glass.width / 2, BOTTLE.glass.width / BOTTLE.glass.scale),
  answer: across('bottle-answer', 'exact', 2 * BOTTLE.cell, 2 * wideOf(BOTTLE.lamp.area)),
} as const;

const folds = TENTH.sheet.columns * TENTH.sheet.cell;
export const TENTH_PICTURES = {
  room: across('tenth', 'exact', TENTH.tile.side * TENTH.tile.scale, wideOf(TENTH.body)),
  curtain: across('tenth-curtain', 'exact', folds * TENTH.tile.scale, folds * wideOf(TENTH.body) / TENTH.tile.side),
} as const;

/** The floating room over the time, intensity and lamplight of its strokes. */
export const HUNDRED_PICTURE = pictureOf('hundred', 'exact');
const stall = BARGAIN.stall.grid[0] * BARGAIN.cell[0];
export const BARGAIN_PICTURES = {
  stall: across('bargain-stall', 'exact', stall, stall / STREET_SCALE), chase: across('bargain', 'exact', BARGAIN.chase.density * stall, stall / STREET_SCALE),
} as const;

export const ALCHEMY_PICTURES = {
  house: across('alchemy-house', 'exact', ALCHEMY.resting, wideOf(ALCHEMY.body)),
  action: across('alchemy', 'exact', 2 * ALCHEMY.sheet.width, 2 * ALCHEMY.sheet.width * wideOf(ALCHEMY.body) / ALCHEMY.wide),
} as const;

/** The four seated poses come first. */
export const FOX_PICTURES = {
  cub: across('fox-cub', 'exact', 2 * FOX.sheet.cell, 2 * FOX.sheet.cell / FOX.scale),
  action: across('fox', 'exact', FOX.sheet.columns * FOX.sheet.cell, FOX.sheet.columns * FOX.sheet.cell / FOX.scale),
} as const;

const wideSheet = (name: string, { grid: [acrossSheet] }: Readonly<{ grid: readonly number[] }>, cell: number) => across(name, 'exact', acrossSheet * cell, acrossSheet * cell / CHEST_SHEET.scale);
const plot = (name: string, ground: readonly number[], scale: number) => across(name, 'packed', wideOf(ground) * scale, wideOf(ground));
/** The ridge on which 苏灿灿 waits and the ledge under her feet, what a quiet map shows of her, all the drawings of her scene, and what is known of the crater in which that ends. */
export const EXPLOSION_PICTURES = {
  ridge: plot('explosion-ridge', EXPLOSION.ridge, EXPLOSION.fine.ridge), ledge: plot('explosion-ledge', EXPLOSION.ledge, EXPLOSION.fine.ledge),
  waits: across('explosion-waits', 'exact', CELS.rest[0], CELS.rest[0] / CELS.fine), acts: across('explosion', 'exact', CELS.acts[0], CELS.acts[0] / CELS.fine),
  crater: across('explosion-crater', 'apart', EXPLOSION.cooling.size[0], wideOf(EXPLOSION.cooling.ground)),
} as const;

/** What shows of the chest at rest, the ground it stands on, and all the drawings of the scene. */
export const CHEST_PICTURES = {
  quiet: wideSheet('chest-quiet', CHEST_SHEET.quiet, CHEST_SHEET.coffer.cell[0]), bed: across('chest-bed', 'packed', 1152, wideOf(CHEST.bed)),
  coffer: wideSheet('chest', CHEST_SHEET.coffer, CHEST_SHEET.coffer.cell[0]), people: wideSheet('chest-sisters', CHEST_SHEET.people, CHEST_SHEET.people.cell[0]),
} as const;

const rootSheet = ROOT_SHEET.cell[0] * ROOT_SHEET.grid[0];
/** What lies on the shore at rest, the root in the first visit and in the three after that, and all else that flies. */
export const GINSENG_PICTURES = {
  /** The shore from afar and close up, and the land around it for whoever comes closer than the tiles are made for. They are packed in blocks of four pixels, so each has to stay whole when it is halved. */
  far: across('ginseng-far', 'packed', 480, wideOf(GINSENG.bank)), bank: across('ginseng-bank', 'packed', wideOf(GINSENG.bank) * GINSENG.fine, wideOf(GINSENG.bank)),
  land: across('ginseng-land', 'packed', 2016, wideOf(GINSENG.land)),
  /** What of that land is water, mist and leaves. */
  lie: across('ginseng-lie', 'apart', 1536, wideOf(GINSENG.land)), rest: across('ginseng-rest', 'exact', REST_SHEET.size[0], REST_SHEET.size[0] / REST_SHEET.scale),
  first: across('ginseng', 'exact', rootSheet, rootSheet / ROOT_SHEET.scale), later: across('ginseng-later', 'exact', rootSheet, rootSheet / ROOT_SHEET.scale),
  props: across('ginseng-props', 'exact', PROPS_SHEET.size[0], PROPS_SHEET.size[0] / PROPS_SHEET.scale),
  /** A puff of dust is about six map units wide. */
  dust: across('ginseng-dust', 'exact', DUST_SHEET.cell[0] * DUST_SHEET.grid[0], 6 * DUST_SHEET.grid[0]),
} as const;

const tamed = (name: string, { grid: [acrossSheet] }: Readonly<{ grid: readonly number[] }>) => across(name, 'exact', acrossSheet * GOURD_SHEET.cell[0], acrossSheet * GOURD_SHEET.cell[0] / GOURD_SHEET.scale);
const slope = (name: keyof typeof GOURD.beds) => across(`gourd-${name}`, 'packed', Math.round(wideOf(GOURD.beds[name].ground) * GOURD.beds[name].scale), wideOf(GOURD.beds[name].ground));
export const GOURD_PICTURES = {
  quiet: tamed('gourd-quiet', GOURD_SHEET.quiet), play: tamed('gourd', GOURD_SHEET.play), wide: slope('wide'), near: slope('near'), dragon: across('gourd-dragon', 'exact', wideOf(GOURD.dragon.ground) * GOURD.dragon.scale, wideOf(GOURD.dragon.ground)),
} as const;

/** The scales and translucent fins of the carp on a single sheet. */
export const CARP = across('moons-carp', 'exact', CARP_SHEET.width, CARP_LENGTH * CARP_SHEET.width / CARP_SHEET.flank[2]);

const { grid: [columns], side, scale, pixels } = RABBIT_SHEET;
export const RABBIT_PICTURE = across('rabbit', 'exact', columns * pixels, columns * side / scale);
export const SHED_PICTURES = {
  bank: across('shed-bank', 'exact', SHED.bank.width, wideOf(SHED.bounds)), action: pictureOf('shed', 'exact'),
} as const;

/** Four cells across on each sheet. A porter takes at most ten 亿里 of the path. */
export const MARKET_PICTURES = {
  lamps: across('market-lamps', 'exact', 768, LAMPS.length * LIGHT_SPAN), porters: across('market-porters', 'exact', 512, 4 * 10),
} as const;

const procession = WEDDING_SHEET.cell * WEDDING_SHEET.steps;
export const WEDDING_PICTURE = across('wedding', 'exact', procession, procession / BRIDGE_SCALE);
export const PEAK_PICTURE = pictureOf('peak', 'exact');

/** The light in the eyes and in the bones of the dragon, and the fires that were worked out for both. */
export const DRAGON_PICTURES = {
  glow: across('dragon-glow', 'exact', GLOW_WIDTH, wideOf(DRAGON.glow)), eye: across('dragon-eye', 'packed', sheetOf(FIRES.eyes).width, FIRES.eyes.columns * wideOf(DRAGON.fire)),
  embers: across('dragon-embers', 'packed', EMBERS_SHEET.light[0], wideOf(DRAGON.body)), flames: across('dragon-flames', 'packed', sheetOf(FIRES.bones).width, 1440),
} as const;

/** What stands before the red dusk over the sword heap, how much its edges catch of that, and how far it goes; then the weapons of both sides, how far these stand out from their middle, and the ground that eight of them leave bare. */
export const DUEL_PICTURES = {
  dusk: across('duel-dusk', 'apart', DUSK_SIZE[0], wideOf(DUSK)),
  arms: across('duel-arms', 'exact', ARMS.size[0], ARMS.size[0] / ARMS.fine), relief: across('duel-relief', 'grey', ARMS.size[0], ARMS.size[0] / ARMS.fine),
  bare: across('duel-bare', 'exact', BARE.size[0], BARE.size[0] / BARE.fine),
  shafts: across('duel-shafts', 'grey', DUSK_SIZE[0] / 4, wideOf(DUSK)), dust: across('duel-dust', 'grey', DUST.size[0], DUST.size[0] / DUST.fine),
  clouds: across('duel-clouds', 'grey', SKY.size[0], wideOf(SKY.over)), strokes: across('duel-strokes', 'grey', STROKES.size[0], STROKES.size[0] / 11),
} as const;

/** At rest only the small sheet is needed. Red holds the shadow in the deep and green the few glints that reach the surface. */
export const KUN_PICTURES = { deep: across('kun-deep', 'exact', KUN_DEEP[0], wideOf(KUN.body)), body: { ...pictureOf('kun', 'exact'), width: KUN_SHEET.width } } as const satisfies Readonly<Record<string, Picture>>;

/**
 * What the beast under 东极青木域 rises with: the land whose coast has broken and whose lake has run dry, the one it sleeps on but without it, both over all of `LANDS`, and the beast as it stands. `times` says in
 * red, green and blue when each spot of the new land shows while it rises for the first time, lies down, and rises again: the brighter the later.
 */
export const DEER_PICTURES = {
  open: across('deer-open', 'packed', LANDS_SIZE[0], wideOf(LANDS)), asleep: across('deer-asleep', 'packed', LANDS_SIZE[0], wideOf(LANDS)),
  standing: across('deer-standing', 'exact', wideOf(STANDS_ON) * STANDING_SCALE, wideOf(STANDS_ON)), times: pictureOf('deer-times', 'exact', 'webp'),
} as const satisfies Readonly<Record<string, Picture>>;

/** What stands behind the ice, as far as one sees it through that, the land that the ice leaves behind, over all of `BARED`, and when each spot of that shows: the brighter the later. */
export const ARMY_PICTURES = {
  glimpse: across('army-glimpse', 'packed', GLIMPSED_SIZE, wideOf(GLIMPSED)), bared: across('army-bared', 'packed', BARED_SIZE[0], wideOf(BARED)), times: pictureOf('army-times', 'grey', 'webp'),
} as const satisfies Readonly<Record<string, Picture>>;

/** The ruins as they lie there, when each stone returns and which shadow it casts, and the city as it was. */
export const CITY_PICTURES = {
  ruins: across('city-ruins', 'exact', CITY_SHEET.width, wideOf(CITY.body)), time: pictureOf('city-time', 'exact'), city: pictureOf('city', 'exact'),
} as const satisfies Readonly<Record<string, Picture>>;

const strip = MONK_SHEET.columns * MONK_SHEET.width;
export const MONK_PICTURES = {
  monk: across('monk', 'exact', strip, strip / MONK_SHEET.scale), gate: across('monk-gate', 'packed', 1536, wideOf(MONK.gate)),
} as const;

export const VEIN_PICTURES = {
  hint: pictureOf('veins-hint', 'apart'),
  /** Red holds the broken seams, green the scattered light and blue the time along each ridge. */
  light: pictureOf('veins', 'apart'),
  /** The nine rock faces nearest the gates, cut out of the middle half of the same ground. */
  stone: pictureOf('veins-stone', 'exact'),
} as const satisfies Readonly<Record<string, Picture>>;

export const WEB_PICTURES = { leg: pictureOf('web-leg', 'exact') } as const;

const poses = (columns: number) => [columns * SUNS_SHEET.cell[0], columns * SUNS_SHEET.cell[0] / SUNS_SHEET.scale] as const;
const figure = (columns: number, scale: number = AVATAR.scale) => [columns * scale * wideOf(AVATAR.ground), columns * wideOf(AVATAR.ground)] as const;
/**
 * The pilgrim as he is found, turned to stone. All the rest comes with the first touch: his drawings, then the saddle with how much of it faces each sun and what of it the
 * mist lets go, and the golden figure with the order in which melt climbs it and the drawings of its arms.
 */
export const SUNS_PICTURES = {
  stone: across('suns-stone', 'exact', ...poses(SUNS_SHEET.stone[0])), pilgrim: across('suns', 'exact', ...poses(SUNS_SHEET.grid[0])),
  saddle: across('suns-saddle', 'packed', SUNS.paint, wideOf(SUNS.bed)), light: across('suns-light', 'apart', SUNS.light, wideOf(SUNS.bed)), form: across('suns-form', 'apart', SUNS.light, wideOf(SUNS.bed)),
  giant: across('suns-giant', 'exact', ...figure(1)), melt: across('suns-melt', 'apart', ...figure(1, AVATAR.scale / 2)),
  arms: across('suns-arms', 'exact', AVATAR.arms.grid[0] * AVATAR.arms.cell[0], AVATAR.arms.grid[0] * wideOf(AVATAR.arms.ground)),
} as const;

/** The ice, and the paths of the last sunlight through it. */
export const SUNSET_PICTURES = {
  ice: across('sunset-ice', 'exact', SUNSET.resting, wideOf(SUNSET.body)),
  light: pictureOf('sunset-light', 'apart'),
} as const;

/** A file of a film, and how large its sheets are. */
export type Print = Readonly<{ url: string; codec: string; width: number; height: number }>;
const printed = import.meta.glob<string>('./wonders/*.mp4', { eager: true, import: 'default', query: '?url&no-inline' });
/**
 * The files of a film, by the way they are packed and the finest first. AV1 comes first: it is the smallest, and every browser that decodes films knows it, but Safari only where the graphics card does. For that one there is HEVC.
 */
export function printsOf(film: FilmId): readonly (readonly Print[])[] {
  const [width, height] = FILMS[film].size;
  const print = (kind: string, codec: string, share = 1): Print => ({ url: printed[`./wonders/${film}${kind}.mp4`], codec, width: width * share, height: height * share });
  return [
    [print('', 'av01.0.12M.08'), print('-small', 'av01.0.08M.08', 1 / 2)],
    [print('-hevc', 'hvc1.1.6.L150.90'), print('-hevc-small', 'hvc1.1.6.L120.90', 1 / 2)],
  ];
}
