import { FRAME, PIPELINES, type Pipeline, type Sizes } from '../pipelines';
import { ALCHEMY, CINDERS, COAL, COURTYARD } from './alchemy';
import { APE } from './ape';
import { CLEARING, CRUMBS, DRIFT as SNOWDRIFT, FLAKE, FLAKES, GLEAM, GLINT, GLINTS, LEDGES, TRICKLE, WALL } from './army';
import { EAVES, RIDER } from './bargain';
import { BOTTLE, CREASES, PAPER } from './bottle';
import { BRUSH } from './brush';
import { CARAVAN } from './caravan';
import { CASH, COFFER, COINS, CRUMB, GOLD, LACQUER, TURF } from './chest';
import { BLOCKS, CITY, GRAINS, MASONRY, SAND, STREET, TRAVELLERS } from './city';
import { CRANES } from './cranes';
import { BAND, OUTLINE, PAINT, PIECE, RING, STILL } from './cutouts';
import { BODY, FLOCK, GAZE, LID, RENEWED, SEED, SEEDS, STANDING } from './deer';
import { DESK, INK_ISLAND } from './desk';
import { BLAZE, EMBERS, FLAME, FLAMES, LIT } from './dragon';
import { AFTERGLOW, ARMS, BARED, BILLOW, BILLOWS, CONTACT, EXCHANGE, EXCHANGES, GATE_OF_GOLD, GATES, GLEAMING, HANGING, HANGS, RANK, RANKS, ROLLING, SPARK_FLIES, SPARKS_FLY, STEEL, STRIKE, SUNDOWN, WAKE, WAKES } from './duel';
import { DUNES } from './dunes';
import { CARPET, CROWN, CURTAIN as LINE_FIRE, CURTAINS, DUST, FIRE as BURNING, PUFFS, ROOM, SPILL, SPILLS, STONE, STONES, TONGUES, TONGUE_FIRE } from './explosion';
import { HEART, HEARTS, JADE, PETALS as LOTUS_PETALS } from './explosion-lotus';
import { POUCH, POUCHES, STRAND, STRANDS as WORN } from './explosion-strands';
import { FIGURE, FIGURES } from './explosion-figure';
import { BLADE, BLADES } from './explosion-sword';
import { EMBER_FLIGHT, EMBER_LIGHT, GLINT as STONE_LIGHT, GLINTS as STONE_STAR, CLEFT, CLEFTS, COOLING, SCORCH, SCUFF, SCUFFS, STEAM, STEAMS, UNEARTHED } from './explosion-traces';
import { BLOOM, BLOOMS, FOCI, FOCUS, MOTE, MOTES, SPIRAL_ARMS, SPIRALS, STREAMER, STREAMERS } from './explosion-streams';
import { CUT_LIGHT, CUTS, FLARE, FLARES, MIRROR, MIRRORS, SEAL, SEALS, SHAFT, SHAFTS, SURGE, SURGES, THREAD as RED_THREAD, THREADS } from './explosion-spell';
import { CLIFF, GILT, RIFT, SHARD } from './falling-isle';
import { FALLS, SPINDRIFT } from './falls';
import { FEATHER } from './feather';
import { FERRY, RIVER_MIST } from './ferry';
import { FISHING } from './fishing';
import { FOOTPRINT, STEPS } from './footprints';
import { CUB, FOX, PETALS } from './fox';
import { BLADE as ROOT_LEAF, CLOD, CRUMBS as CLODS, DUST as ROOT_DUST, FLARE as CHARM_FLARE, FRUIT, PUFF as ROOT_PUFF, ROOT, SHORE, SKIN as BARK, SOLID, THING, VEINS as LEAF_VEINS } from './ginseng';
import { BANDS, BEAST, CALABASHES, COILS, CORD, finer, GAPING, GLIMPSE, PELT, REED, REEDS, SHINE, STARS as GOLD_STARS, STROKED, STRUCK, TURNED, TWIST, UNRAVEL } from './gourd';
import { HUNDRED } from './hundred';
import { DROPLETS, FLECKS, KUN, RUNOFF, SHEEN, SKIN, TIDE, WATER } from './kun';
import { AIR, BOLT, CORE, CURTAIN, DIAL, FIRE, FURNACE, GHOSTS, GLARE, HALO, METEOR, PANEL, PATCHES, RIBBON, SHROUD, SOUL, STAR, STARS, SWORD, TRAIL, VEIN } from './living';
import { BLEACH, GUIDE, GUIDES, HAIRLINE, LEGEND, LEGENDS, WOVEN } from './link';
import { BAR, BARS, DISC, DISCS, LETTER, LETTERS, PLATE, PLATES, VOID } from './login';
import { MARKET, STALLS } from './market';
import { DRIFT, DRIFTS, GATE, LEAF, LEAVES } from './monk';
import { BEADS as DROPS, CARP, EDDY, MOON, MOONLIGHT, SCALES, SILK as MOON_TRAIL, SPLASH, SPRAY, THREAD } from './moons';
import { BIRD, BIRDS, SHEET, SHEETS, SPARK, SPARKS } from './motes';
import { PEACHES, PEACH_MIST } from './peaches';
import { INK } from './practice';
import { MISTS, SCENE, WHOLE } from './scene';
import { FOLD, SHED, SPRING } from './shed';
import { DIAMOND, DIAMONDS, LETTERED, NAMES, RULED, RULES, SCRIM } from './signs';
import { SKIFF } from './skiff';
import { SPOTLIGHT } from './spotlight';
import { ASH, ASHES, DAYLIGHT, FALLING, GILDED, GOLDEN, PILGRIM, SADDLE, SHAFTS as SUNBEAMS, STONES as RUBBLE, SUNLIT } from './suns';
import { SUNSET } from './sunset';
import { FUR, TAILS } from './tails';
import { TENTH } from './tenth';
import { AREA, bareOf, BEACON, GLOW, PICTURE, POSES, RECTANGLE, THROUGH, TILE, UNCOVERED, WINDOW } from './tiles';
import { VEIL } from './veil';
import { VEINS } from './veins';
import { BEADS, DEW, DRIZZLE, SILK, STRANDS } from './web';
import { ROAD, WEDDING } from './wedding';
import { WOODCUTTER } from './woodcutter';

/** What the vertex and the fragment shader of every pipeline add to what all of them read. */
const STAGES: Readonly<Record<Pipeline, readonly [vertex: string, fragment: string]>> = {
  tile: [THROUGH, TILE], window: [UNCOVERED, WINDOW], outline: [THROUGH, PICTURE], inset: [RECTANGLE, PICTURE], spotlight: [RECTANGLE, SPOTLIGHT],
  bareGround: [AREA, bareOf('ground')], bareMaps: [AREA, bareOf('maps')], bareFronts: [AREA, bareOf('fronts')],
  piece: [PIECE, PAINT], pieceMaps: [PIECE, STILL], pieceOutline: [PIECE, OUTLINE], wheel: [RING, BAND],
  haze: [WHOLE, MISTS], scene: [WHOLE, SCENE], beacon: [BEACON, GLOW],
  scrim: [RECTANGLE, SCRIM], rule: [RULES, RULED], mark: [DIAMONDS, DIAMOND], name: [NAMES, LETTERED], veil: [WHOLE, VEIL],
  flame: [PANEL, PATCHES.flame], plume: [PANEL, PATCHES.plume], column: [PANEL, PATCHES.column], ripples: [PANEL, PATCHES.ripples],
  glow: [PANEL, PATCHES.glow], sun: [PANEL, PATCHES.sun], burn: [PANEL, PATCHES.burn], jet: [PANEL, PATCHES.jet],
  cast: [PANEL, PATCHES.cast], swell: [PANEL, PATCHES.swell], sign: [PANEL, PATCHES.sign], soul: [PANEL, SOUL],
  ghosts: [GHOSTS, SHROUD],
  dial: [PANEL, DIAL], meteor: [PANEL, METEOR], glare: [PANEL, GLARE],
  trail: [RIBBON, TRAIL], vein: [RIBBON, VEIN], air: [RIBBON, AIR], halo: [RIBBON, HALO], sword: [RIBBON, SWORD], furnace: [RIBBON, FURNACE], fire: [CURTAIN, FIRE],
  star: [STARS, STAR], bolt: [BOLT, CORE], spark: [SPARKS, SPARK], sheet: [SHEETS, SHEET], bird: [BIRDS, BIRD],
  dunes: [RECTANGLE, DUNES], footprints: [STEPS, FOOTPRINT], practice: [BRUSH, INK], woodcutter: [BRUSH, WOODCUTTER],
  caravan: [BRUSH, CARAVAN],
  shard: [SHARD, CLIFF], gilt: [BRUSH, GILT], rift: [RECTANGLE, RIFT],
  cranes: [BRUSH, CRANES],
  ferry: [BRUSH, FERRY], riverMist: [RECTANGLE, RIVER_MIST],
  fishing: [BRUSH, FISHING],
  skiff: [BRUSH, SKIFF],
  glacier: [THROUGH, PICTURE], sunset: [RECTANGLE, SUNSET],
  peaches: [BRUSH, PEACHES], peachMist: [RECTANGLE, PEACH_MIST],
  tails: [TAILS, FUR],
  falls: [RECTANGLE, FALLS], spindrift: [BRUSH, SPINDRIFT],
  feather: [RECTANGLE, FEATHER],
  ape: [RECTANGLE, APE],
  bottle: [RECTANGLE, BOTTLE], paperCrane: [CREASES, PAPER],
  desk: [RECTANGLE, DESK], inkIsland: [RECTANGLE, INK_ISLAND],
  strokes: [BRUSH, '@fragment fn fragment(in: Between) -> @location(0) vec4f { return pigment(in); }'],
  saddle: [RECTANGLE, SADDLE], pilgrim: [PILGRIM, GILDED], sunlit: [RECTANGLE, SUNLIT], daylight: [RECTANGLE, DAYLIGHT], shafts: [RECTANGLE, SUNBEAMS], golden: [RECTANGLE, GOLDEN], stones: [FALLING, RUBBLE], ashes: [ASHES, ASH],
  veins: [RECTANGLE, VEINS],
  tenth: [RECTANGLE, TENTH],
  hundred: [RECTANGLE, HUNDRED],
  bargain: [RIDER, EAVES],
  alchemy: [COURTYARD, ALCHEMY], cinders: [CINDERS, COAL],
  shed: [FOLD, SHED], spring: [RECTANGLE, SPRING],
  moon: [MOON, MOONLIGHT], moonTrail: [MOON_TRAIL, THREAD], eddy: [RECTANGLE, EDDY], carp: [CARP, SCALES], splash: [SPLASH, SPRAY], beads: [DROPS, SPRAY],
  city: [RECTANGLE, CITY], masonry: [BLOCKS, MASONRY], sand: [GRAINS, SAND], street: [TRAVELLERS, STREET],
  coffer: [COFFER, LACQUER], gold: [RECTANGLE, GOLD], coins: [COINS, CASH], turf: [TURF, CRUMB],
  puff: [PUFFS, BURNING], crown: [ROOM, CROWN], stone: [STONES, STONE], tongue: [TONGUES, TONGUE_FIRE], dust: [CARPET, DUST], spill: [SPILLS, SPILL], curtain: [CURTAINS, LINE_FIRE],
  lotus: [LOTUS_PETALS, JADE], heart: [HEARTS, HEART], glint: [STONE_STAR, STONE_LIGHT], blade: [BLADES, BLADE], figure: [FIGURES, FIGURE], strand: [WORN, STRAND], pouch: [POUCHES, POUCH], ember: [EMBER_FLIGHT, EMBER_LIGHT], scuff: [SCUFFS, SCUFF], cleft: [CLEFTS, CLEFT], scorch: [THROUGH, SCORCH], unearthed: [THROUGH, UNEARTHED], cooling: [RECTANGLE, COOLING], steam: [STEAMS, STEAM],
  seal: [SEALS, SEAL], spiral: [SPIRALS, SPIRAL_ARMS], stream: [STREAMERS, STREAMER], mote: [MOTES, MOTE], bloom: [BLOOMS, BLOOM], focus: [FOCI, FOCUS], thread: [THREADS, RED_THREAD], shaft: [SHAFTS, SHAFT], cut: [CUTS, CUT_LIGHT], flare: [FLARES, FLARE], surge: [SURGES, SURGE], mirror: [MIRRORS, MIRROR],
  shore: [RECTANGLE, SHORE], root: [ROOT, BARK], rootLeaves: [ROOT_LEAF, LEAF_VEINS], thing: [THING, SOLID], fruit: [RECTANGLE, FRUIT], rootDust: [ROOT_DUST, ROOT_PUFF], clods: [CLODS, CLOD], charmFlare: [RECTANGLE, CHARM_FLARE],
  fineShade: [RECTANGLE, finer('shade')], fineLight: [RECTANGLE, finer('light')],
  calabash: [TURNED, CALABASHES], beast: [BEAST, PELT], unravel: [UNRAVEL, STROKED], coils: [COILS, BANDS], glimpse: [GLIMPSE, GAPING], shine: [RECTANGLE, SHINE], reeds: [REEDS, REED], cord: [CORD, TWIST], goldStars: [GOLD_STARS, STRUCK],
  market: [MARKET, STALLS], wedding: [WEDDING, ROAD],
  gate: [THROUGH, GATE], poses: [RECTANGLE, POSES], leaves: [LEAVES, LEAF], drifts: [DRIFTS, DRIFT],
  fox: [FOX, CUB], peach: [PETALS, SHEET],
  lit: [RECTANGLE, LIT], blaze: [RECTANGLE, BLAZE], embers: [RECTANGLE, EMBERS], flames: [FLAMES, FLAME],
  water: [RECTANGLE, WATER], kun: [KUN, SKIN], tide: [RECTANGLE, TIDE], runoff: [RUNOFF, SHEEN], flecks: [FLECKS, DROPLETS],
  clearing: [RECTANGLE, CLEARING], drift: [RECTANGLE, SNOWDRIFT], flakes: [FLAKES, FLAKE], gleam: [WALL, GLEAM], glints: [GLINTS, GLINT], trickle: [LEDGES, TRICKLE], crumbs: [CRUMBS, FLAKE],
  renewed: [THROUGH, RENEWED], body: [RECTANGLE, BODY], standing: [RECTANGLE, STANDING], gaze: [LID, GAZE], flock: [FLOCK, BIRD], pollen: [SEEDS, SEED],
  drizzle: [RECTANGLE, DRIZZLE], silk: [STRANDS, SILK], dew: [BEADS, DEW],
  hairline: [RECTANGLE, HAIRLINE], guide: [GUIDES, GUIDE], bleach: ['', BLEACH], legend: [LEGENDS, LEGEND], woven: ['', WOVEN],
  loginVoid: [WHOLE, VOID], loginBars: [BARS, BAR], loginDiscs: [DISCS, DISC], loginPlates: [PLATES, PLATE], loginLetters: [LETTERS, LETTER],
  sundown: [RECTANGLE, SUNDOWN], afterglow: [RECTANGLE, AFTERGLOW], arms: [ARMS, STEEL], bared: [THROUGH, BARED],
  gleaming: [RECTANGLE, GLEAMING], gates: [GATES, GATE_OF_GOLD], wakes: [WAKES, WAKE], billows: [BILLOWS, BILLOW], rolling: [RECTANGLE, ROLLING], exchanges: [EXCHANGES, EXCHANGE], ranks: [RANKS, RANK], hanging: [HANGING, HANGS], strike: [STRIKE, CONTACT], scatter: [SPARKS_FLY, SPARK_FLIES],
};

const structOf = (name: string, sizes: Sizes) => `struct ${name} {\n${Object.entries(sizes).map(([number, size]) => (
  `  ${number}: ${typeof size === 'number' ? size === 1 ? 'f32' : `vec${size}f` : `array<vec4f, ${size.rows}>`},`
)).join('\n')}\n}`;

/**
 * What the shaders of a pipeline read, declared in WGSL. The map counts rows from the south everywhere, as OpenGL does. WebGPU counts
 * them from the north, so there targets are painted upside down, which leaves every row where the map looks for it, and the
 * canvas is painted upright.
 */
export function headOf(pipeline: Pipeline, rowsFrom: 'south' | 'north'): string {
  const { on, textures, numbers } = PIPELINES[pipeline];
  const onCanvas = on === 'canvas' || on === 'signs';
  const [upsideDown, upright] = [rowsFrom === 'north' && !onCanvas, rowsFrom === 'north' && onCanvas];
  return `diagnostic(off, derivative_uniformity);
${structOf('Frame', FRAME)}
@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var clamped: sampler;
@group(0) @binding(2) var tiled: sampler;
${textures.map((name, index) => `@group(1) @binding(${index}) var ${name}: texture_2d<f32>;`).join('\n')}
${Object.keys(numbers).length > 0 ? `${structOf('Its', numbers)}\n@group(2) @binding(0) var<uniform> its: Its;` : ''}

/** Where a pixel of the canvas lies on what is painted on. */
fn clip(pixel: vec2f) -> vec4f { return vec4f((pixel / frame.pixels * 2. - 1.) * vec2f(1., ${upsideDown ? '-1.' : '1.'}), 0., 1.); }
/** The pixel of the canvas that a fragment paints. */
fn pixelOf(position: vec4f) -> vec2f { let spot = position.xy * frame.grain; return ${upright ? 'vec2f(spot.x, frame.pixels.y - spot.y)' : 'spot'}; }
/** What a map holds whose colours are numbers of their own. Where they are packed they stand side by side. */
fn apart(map: texture_2d<f32>, at: vec2f, level: f32) -> vec3f {
  ${rowsFrom === 'north'
    ? 'let q = vec2f(at.x / 3., at.y); let next = vec2f(1. / 3., 0.);\n  return vec3f(textureSampleLevel(map, clamped, q, level).r, textureSampleLevel(map, clamped, q + next, level).r, textureSampleLevel(map, clamped, q + 2. * next, level).r);'
    : 'return textureSampleLevel(map, clamped, at, level).rgb;'}
}
/** The rest of a division, which has the sign of the divisor. */
fn wrapped(value: f32, by: f32) -> f32 { return value - by * floor(value / by); }
fn wrapped2(value: vec2f, by: vec2f) -> vec2f { return value - by * floor(value / by); }`;
}

/** The shaders of a pipeline as one WGSL module. */
export const shadersOf = (pipeline: Pipeline, rowsFrom: 'south' | 'north') => [headOf(pipeline, rowsFrom), ...STAGES[pipeline]].join('\n');
