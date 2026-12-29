import { MOST_SWELLS } from '../art/deer';
import { BANKS } from '../life/dunes';
import { SPINE } from '../life/kun';
import type { Patch } from '../life/living';
import { CARP_JOINTS } from '../life/moons';
import { WEB_ROWS } from '../life/web';
import { DIAL_RINGS, JOINTS, MOST_COVERS, MOST_EFFECTS, MOST_FLASHES, MOST_RESTING } from './contract';

/**
 * What every way of drawing paints on, how its paint meets what is there, and what it reads. The layers hand over exactly
 * this, the shaders find it under the same names, and every graphics API lays its buffers and bindings out from it.
 */

/** How many numbers go under a name: up to four, or a list of so many times four. */
type Size = 1 | 2 | 3 | 4 | Readonly<{ rows: number }>;
export type Sizes = Readonly<Record<string, Size>>;
export type Values<Names extends Sizes> = Readonly<{ [Name in keyof Names]: Names[Name] extends 1 ? number : readonly number[] | Float32Array }>;

const [DARK, NOTHING] = [[0.026, 0.045, 0.078, 1], [0, 0, 0, 0]] as const;

/** A picture that a pass paints and later ones read. `fine` has more than eight bits a channel where the device can. `levels` is how many coarser ones are made of it after each pass, as many as shaders read. */
export type Plane = Readonly<{ format: 'colour' | 'grey' | 'fine'; levels?: number; /** What it holds before anything is painted. */ clear: readonly [red: number, green: number, blue: number, alpha: number] }>;
type Target = Readonly<{ /** How many times as large as the canvas. */ scale: number; planes: Readonly<Record<string, Plane>> }>;

/** What a pass paints on: pictures for later passes, the names in the order in which shaders write them, or the canvas. */
export const TARGETS = {
  /** The painting as it lies on the screen, with what was cut out of it where that is now. */
  ground: { scale: 1, planes: { scene: { format: 'colour', levels: 8, clear: DARK } } },
  /** How the paint moves, what hangs in the air, and what else is alive. The maps are soft at their edges, so half the pixels show them as well. In the first one every channel at its middle means that nothing moves; in the others nothing does where they are empty. */
  maps: { scale: 1 / 2, planes: { motion: { format: 'colour', clear: [128 / 255, 128 / 255, 0.5, 0] }, air: { format: 'colour', clear: NOTHING }, things: { format: 'colour', clear: NOTHING } } },
  /** What stands before water and mist is outlined to the pixel. */
  fronts: { scale: 1, planes: { front: { format: 'grey', clear: NOTHING } } },
  /** Mist is softer than all of them, and so is the way it heaves. Its thinnest traces keep their hue only in finer steps than eight bits have. */
  mist: { scale: 1 / 4, planes: { haze: { format: 'fine', levels: 6, clear: NOTHING }, heaves: { format: 'fine', clear: NOTHING } } },
  canvas: { scale: 1, planes: {} },
  /** What lies over the painting is drawn onto the canvas itself, which has all its pixels even while the painting makes do with fewer. */
  signs: { scale: 1, planes: {} },
} as const satisfies Readonly<Record<string, Target>>;
export type TargetName = keyof typeof TARGETS;
export type PlaneName = { [Name in TargetName]: keyof (typeof TARGETS)[Name]['planes'] }[TargetName];

/** The numbers of a vertex or an instance, attribute by attribute. */
export const ROWS = {
  /** A corner of the unit square, or of a grid over it. */
  corner: [2],
  /** A corner of a stone and the light on its face. Below, its place in the finished wall, slope, fall and turn. */
  block: [4],
  course: [4, 3],
  /** The ends of a street, its bend, starting distance and pace, then the traveller, height and gait. */
  street: [4, 4, 3],
  /** Where sand lifts from a dune and the length and height of the veil it makes. */
  crest: [4],
  /** The rectangle of a light or a porter, its column and row, how much shows and how warm it is. */
  market: [4, 4],
  /** Feet and the direction across a drawing, its sheet column and row, opacity and light, then the direction down it. */
  wedding: [4, 4, 2],
  /** Feet on the bank, size and opacity, then row and fractional step on the sheet. */
  ghost: [4, 2],
  /** Which surface of a fish a grid carries, in painting order. */
  fin: [1],
  /** The middle of a coin and half its width in pixels, then how wide its face is turned to us, or 0 for its shadow, how far it has rolled, how it shines and how much of it shows. */
  coin: [4, 4],
  /** Two sections across a skin, their rectangle on the sheet and their heights and opacities. */
  fold: [4, 4, 4, 4],
  /** A moon's middle and radius in pixels, how much shows, how broken it is, how far it has risen, when the fish takes it and the handles of its arc. */
  moon: [4, 3, 4],
  /** A bead of water shed by the carp: position, velocity, release time and size. */
  bead: [4, 2],
  /** Joint, pose, point on the skin, then release time, speed and signed width of a ribbon of water. */
  runoff: [4, 4, 4, 4],
  /** Where a ribbon lies and which way it runs, then what its shader reads along it. */
  ribbon: [4, 4],
  /** Two knots of the web, the bow between them, weight and seed, then their indices in the table of travel distances. */
  thread: [4, 4, 2],
  /** Where a bolt lies and the way across it, then its side, how much of the bolt has struck before here, and its width beside the main channel. */
  stroke: [4, 3],
  /** Ends of one brush stroke, radii, bend and softness, then colour and opacity. */
  brush: [4, 4, 4],
  /** The spine of a fox tail, then width, light, grain and how far it has dispersed. */
  tail: [4, 3, 3],
  /** Position of a corner in the fall, its paint on the cutout sheet and either stone lighting or a twist of silk. */
  shard: [4, 2],
  /** The three corners of a fold, its paper colour and the side carrying the seal. */
  paper: [4, 2, 4],
  /** Where fire on an edge of bone is from its origin, in 亿里, and which spot of its picture is there; then how late it catches, how near its end is, and how many 亿里 the picture is wide. */
  flame: [4, 3],
  /** Where a seed is shaken off, when, and how large it is, then four chance numbers. */
  pollen: [4, 4],
  /** Where a star is, its width, and a number of its own. */
  star: [4],
  /** The way of a bar from the middle, how far off the way of the reader it lies, half its breadth as an angle and a number of its own, then where it begins and ends, its hue and where its two sides meet. */
  bar: [4, 4],
  /** Where a disc is, its radius and how far it has turned, then a number of its own, how green it is, how far its rings have opened and how strongly it answers, and last how hollow it is, how much of it its dark heart takes, and whether it lies flat on another without a shadow. */
  disc: [4, 4, 3],
  /** The middle and half the size of a plate, its colour, then that of its rim and the radius of its corners. */
  plate: [4, 4, 4],
  /** The foot of a letter, its height and its number in the face, then its colour. */
  letter: [4, 4],
  /** Offset from the cliff, tilt and time of contact. */
  footprint: [4],
  /** Where a place is in pixels, the size of its star and its breath, and its colour. */
  beacon: [4, 3],
  /** A spot of the wall in the glacier, in 亿里, and how far within the gap it lies: 0 on the line around that, and 1 where that no longer matters. */
  brink: [3],
  /** Four chance numbers from which the whole flight of a mote follows. */
  seed: [4],
  piece: [4, 4, 4, 4, 4, 4, 4],
  /** Two rings of a wheel, and how they are tilted and which rows of its band lie on them. */
  stretch: [4, 4, 4],
  /** A diamond: its middle in pixels, how many of them a CSS pixel has and how much of it shows, its colour and half its side, then in CSS pixels its border, the dark rim around it, how dark that is and the golden one beyond, its shadow's blur, spread, strength and shift, and last the line around all of it, or 0 without one. */
  mark: [4, 4, 4, 4, 1],
  /**
   * A name: the middle of its label as that of a diamond, half the label, the room its lettering has around that, all in CSS pixels, and on which side of its mark it
   * stands, or 0 where it opens from its middle; its north-west corner on the sheet and the step of a CSS pixel there; its colour and the strength of its shadow; the
   * colour of the label; how much shows of the label's rim, how far the name is written, over how many CSS pixels that thins out, and the strength of the sheen and where it is.
   */
  name: [4, 4, 4, 4, 4, 4, 1],
  /** A recorded distance in pixels: both ends of a line, or the middle and the radius of a circle; then whether it is a circle. */
  rule: [4, 1],
  /** A rectangle by its south-west and its north-east corner, as shares of the canvas. What rests is drawn through one that is all of it, or through those in which something moves over it. */
  area: [4],
} as const;
export type RowName = keyof typeof ROWS;

/** What every shader reads of a frame. */
export const FRAME = {
  /** Where the middle of the canvas is, and how many 亿里 a pixel has. */
  camera: 3,
  /** The level of the painting that has as many pixels as the canvas. */
  level: 1,
  /** The size of the canvas, and how many of its pixels one of the painting stands for. */
  pixels: 2, grain: 2,
  time: 1,
  /** Pixels of the canvas to a CSS pixel. */
  ratio: 1,
  /** Pixels in an 亿里. */
  scale: 1,
  /** 0 for a reader who wants nothing to move. */
  alive: 1,
  /** How dark it is around the deer that rises, and how far names and marks have stepped aside for a reader who watches that, both from 0 to 1. */
  dusk: 1, hushed: 1,
  /** Canvas pixels for a pixel of detail on the ground, and the level its patterns are drawn at. */
  detail: 1, patternLevel: 1,
} as const;

type TextureName =
  | PlaneName
  /** What a pipeline draws, and the maps of the window it was painted in or what else is known of it. */
  | 'picture' | 'home' | 'curtain' | 'hand'
  /** Four fields of soft noise that repeat, one per channel. */
  | 'grainMap'
  /** Where water, fire and mist may move, as far as it can be told from afar, and how far the coast is. */
  | 'regions' | 'sea'
  /** The names as the page has drawn them: how much their letters cover in red, and their shadow in green. */
  | 'letters';
type Layout = Readonly<{
  on: TargetName;
  /** How paint meets what is there: `over` it, `mixed` by an alpha that is not multiplied in yet, the `brightest` of both, in its place, or as light, which `lifts` what is there by that share of itself. */
  blend: 'over' | 'mixed' | 'brightest' | 'replace' | 'lifts';
  vertices: RowName;
  instances?: RowName;
  textures: readonly TextureName[];
  numbers: Sizes;
}>;

/** A picture on a rectangle of the canvas: its corner and its size, in pixels. */
const PICTURE = { vertices: 'corner', textures: ['picture'], numbers: { area: 4, opacity: 1 } } as const;
/** The restored city and its time sheet share the same ground. */
const CITY = { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture', 'home', 'grainMap'], numbers: { area: 4, since: 1, wind: 1, arrival: 1, opacity: 1 } } as const;
/** `halo` is how many pixels of the sheet a boat and the water it left are drawn beyond their pictures, `awake` how far the maps of the window have come in, and `window` its north-west corner and size in pixels. */
const PIECE = { vertices: 'corner', instances: 'piece', numbers: { window: 3, opacity: 1, halo: 1, awake: 1 } } as const;

/** What every living layer is drawn with, so that nothing has to be bound anew between two of them. */
const LIVING = { on: 'canvas', blend: 'over', textures: ['grainMap', 'scene', 'air', 'front'] } as const;
const INK = { hue: 3, amount: 1, second: 3, strength: 1, seed: 1 } as const;
/** A layer that also reads a picture of its own. */
const WITH_PICTURE = { ...LIVING, textures: [...LIVING.textures, 'picture'] } as const;
/** The middle and half the size of a rectangle in pixels, and the cosine and the sine of its tilt. */
const PANEL_NUMBERS = { ...INK, area: 4, lean: 2 } as const;
/** `surge` is how many seconds ago the source of a layer sent out light and how strongly, `level` how bright that is just now over its rest. */
const PATCH = { ...LIVING, vertices: 'corner', numbers: { ...PANEL_NUMBERS, surge: 2, speed: 1, level: 1 } } as const;
/** Where a ribbon begins and half its width, in pixels. */
const RIBBON_NUMBERS = { ...INK, origin: 2, reach: 1 } as const;
const RIBBON = { ...LIVING, vertices: 'ribbon' } as const;
/** A painted line and how far the lights on it have run. `loose` is 1 where water or fire moves its paint, and `surges` says when its source sent out the last two lights and how strongly; without one they run in a row. */
const RUNNING_NUMBERS = { ...RIBBON_NUMBERS, width: 1, phase: 1, gap: 1, tail: 1, speed: 1, loose: 1, surges: 4 } as const;
/** Something that flies: its length in pixels where it is now, and its way on the screen. */
const FLYING = { ...RIBBON, numbers: { ...RIBBON_NUMBERS, blade: 1, way: 2 } } as const;
/** `time` is the swarm's own, `around` its middle and radius in pixels, where a radius of 0 is the whole screen, `size` a mote's width in canvas pixels and `drawn` the seconds of its way that it draws out. */
const MOTES = { ...LIVING, vertices: 'corner', instances: 'seed', numbers: { ...INK, around: 3, time: 1, pan: 2, speed: 2, size: 1, sway: 1, spin: 1, solid: 1, soft: 1, drawn: 1, shape: 1, sweep: 1 } } as const;

/** What belongs to the leap of the Kun, by the time since the press. */
const SHED = { on: 'signs', blend: 'over', textures: ['grainMap', 'sea'], numbers: { since: 1 } } as const;
/** Both a moon and its thread of light reach the same lip, by its position in pixels and the direction the fish faces. */
const MOON = { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'moon', textures: ['grainMap'], numbers: { lip: 4 } } as const;

/** What can rest on a target, and takes the areas through which it is drawn for its instances. */
const RESTING = { ...PICTURE, instances: 'area' } as const;
/** Leaves an area of a target as it is before anything is painted there. */
const BARE = { blend: 'replace', vertices: 'corner', instances: 'area', textures: [], numbers: {} } as const;

/** How the painting is drawn and all that lives over it, by what is drawn. */
const PAINTED = {
  /** `overlap` is a share of the tile's own square on each side, and `bare` has a bit for each of the nine squares around it without paint of its level. */
  tile: { ...RESTING, on: 'ground', blend: 'over', numbers: { ...PICTURE.numbers, overlap: 1, bare: 1 } },
  piece: { ...PIECE, on: 'ground', blend: 'over', textures: ['picture', 'grainMap'] },
  /** The paint of a wheel and what lies over it, by corner and size in pixels of the sheet, and the turns it has made. */
  wheel: { on: 'ground', blend: 'over', vertices: 'corner', instances: 'stretch', textures: ['picture'], numbers: { band: 4, veil: 4, opacity: 1, turned: 1 } },
  /** `covers` holds the rectangles, by their south-west and north-east corners in pixels, that windows drawn later hide altogether. */
  window: { ...RESTING, on: 'maps', blend: 'mixed', numbers: { ...PICTURE.numbers, covers: { rows: MOST_COVERS } } },
  pieceMaps: { ...PIECE, on: 'maps', blend: 'mixed', textures: ['picture', 'grainMap', 'home'] },
  outline: { ...RESTING, on: 'fronts', blend: 'brightest' },
  pieceOutline: { ...PIECE, on: 'fronts', blend: 'brightest', textures: ['picture', 'grainMap'] },
  bareGround: { ...BARE, on: 'ground' }, bareMaps: { ...BARE, on: 'maps' }, bareFronts: { ...BARE, on: 'fronts' },
  haze: { on: 'mist', blend: 'replace', vertices: 'corner', textures: ['scene', 'motion', 'air', 'front', 'grainMap', 'regions'], numbers: {} },
  scene: {
    on: 'canvas', blend: 'replace', vertices: 'corner', textures: ['scene', 'motion', 'air', 'front', 'grainMap', 'regions', 'things', 'haze', 'heaves', 'sea'],
    numbers: {
      /** The places whose light plays: middle and radius in pixels, and the effect, then colour and strength. */
      place: { rows: MOST_EFFECTS }, tint: { rows: MOST_EFFECTS },
      /** Strikes: middle and radius in pixels, and brightness, then colour. */
      flash: { rows: MOST_FLASHES }, flashHue: { rows: MOST_FLASHES },
      /** Boats that lie still: where, half their length in pixels, and a number of their own. */
      resting: { rows: MOST_RESTING },
      /** How fast the camera zooms, from 0 to 1. */
      rush: 1,
      /** How much the broom under 须弥山 has turned the sand of the western desert. */
      sweep: 1,
      /** The land over the deer: its middle and its half axes in 亿里, then how far that rises with its breath, how much fuller the streams in it run, and how far the wind has fallen silent there. */
      sleeper: 4, breath: 3,
      /** Where the ground swells before the deer breaks through it: the middle and the reach of each swelling in 亿里, and how far all of them are lifted. */
      swells: { rows: MOST_SWELLS }, lifts: 3,
    },
  },
  inset: { ...PICTURE, on: 'canvas', blend: 'over' },
  /** `picture` says where in the square the light falls, `mark` is where the mark of the place stands, in shares of the square, and `come` how far the light has come. */
  spotlight: { on: 'canvas', blend: 'lifts', vertices: 'corner', textures: ['picture', 'scene', 'grainMap'], numbers: { area: 4, mark: 2, come: 1 } },
  beacon: { ...LIVING, vertices: 'corner', instances: 'beacon', numbers: {} },
  /** `up` is 0 where it thins out to the east, and 1 where it does to the north. */
  scrim: { on: 'signs', blend: 'over', vertices: 'corner', textures: [], numbers: { area: 4, amount: 1, up: 1 } },
  rule: { on: 'signs', blend: 'over', vertices: 'corner', instances: 'rule', textures: [], numbers: { amount: 1 } },
  mark: { on: 'signs', blend: 'over', vertices: 'corner', instances: 'mark', textures: [], numbers: {} },
  name: { on: 'signs', blend: 'over', vertices: 'corner', instances: 'name', textures: ['letters'], numbers: {} },
  /** `opened` is how far the clouds before the map have parted, from 0 to 1. */
  veil: { on: 'signs', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { opened: 1 } },

  flame: PATCH, plume: PATCH, column: PATCH, ripples: PATCH, glow: PATCH, sun: PATCH, burn: PATCH, jet: PATCH, cast: PATCH, swell: PATCH, sign: PATCH, soul: PATCH,
  dial: {
    ...LIVING, vertices: 'corner',
    numbers: {
      ...PANEL_NUMBERS,
      /** The middle and the axes of each ring in pixels from the middle of the dial, from the inmost out, then how far it has turned and the light on it. */
      rings: { rows: DIAL_RINGS }, turns: { rows: DIAL_RINGS },
      /** Where a beam stands before the rings: its middle, half its width, its foot and its top. */
      beam: 4,
      surge: 2,
      /** How many runes of light go round on the outermost ring. */
      runes: 1,
    },
  },
  meteor: { ...LIVING, vertices: 'corner', numbers: PANEL_NUMBERS },
  /** `cloudy` is 1 for a bolt that comes out of a cloud. */
  glare: { ...LIVING, vertices: 'corner', numbers: { ...PANEL_NUMBERS, joints: { rows: JOINTS }, cloudy: 1 } },
  trail: { ...RIBBON, numbers: { ...RIBBON_NUMBERS, width: 1, phase: 1, span: 1, line: 1, lights: 1, row: 1, tail: 1, ends: 1 } },
  vein: { ...RIBBON, numbers: { ...RUNNING_NUMBERS, body: 1 } },
  /** `halo` is how far in pixels a light shines around the line, and how strongly. */
  air: { ...RIBBON, numbers: { ...RUNNING_NUMBERS, halo: 2 } },
  halo: { ...RIBBON, numbers: { ...RIBBON_NUMBERS, width: 1, phase: 1 } },
  sword: FLYING, furnace: FLYING,
  fire: { ...RIBBON, numbers: RIBBON_NUMBERS },
  /** `chase` holds the seconds from one post to the next and how many there are, or 0 for stars. */
  star: { ...LIVING, vertices: 'corner', instances: 'star', numbers: { ...INK, origin: 2, chase: 2 } },
  /** `struck` is how much of the bolt has come down. */
  bolt: { ...LIVING, vertices: 'stroke', numbers: { ...INK, origin: 2, width: 1, struck: 1 } },
  spark: MOTES, sheet: MOTES,
  /** `turn` is how far they are on their round and `way` 1 or -1 as they fly it. */
  bird: { ...LIVING, vertices: 'corner', instances: 'seed', numbers: { ...INK, around: 3, squash: 1, turn: 1, way: 1, size: 1 } },
} as const satisfies Readonly<Record<string, Layout> & Record<Exclude<Patch['look'], 'twinkle'>, Layout>>;

/** Snow that is driven over the wall of the glacier. `gust` is how hard, and `parted` holds two spots of the ground, in shares of that, and how far around each of them the wind has let go of it, in 亿里. */
const DRIVEN = { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { area: 4, amount: 1, gust: 1, parted: { rows: 2 } } } as const;

/** What answers in the wall of the glacier once that lies bare: `touched` is the spot from which light set out `since` seconds ago, below 0 while none is under way, and `held` where the pointer is and how much light has gathered there, from 0 to 1. */
const ANSWERS = { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [], numbers: { touched: 2, since: 1, held: 3 } } as const;

/** The drops follow the same curves as the strands, down to the tremor of each knot. */
const RAIN = { on: 'canvas', blend: 'over', vertices: 'corner', numbers: { area: 4, since: 1, bank: 1, damp: 1, amount: 1 } } as const;
const THREAD = { ...RAIN, textures: ['grainMap'], instances: 'thread', numbers: { ...RAIN.numbers, lengths: { rows: WEB_ROWS } } } as const;

const BRUSH = { ...LIVING, vertices: 'corner', instances: 'brush', numbers: { origin: 2, amount: 1 } } as const;

/** The login lies over all of the map, the names included. */
const LOGIN = { on: 'signs', blend: 'over', vertices: 'corner', textures: ['grainMap'] } as const;

/** Close views and wonders. These are first compiled when the reader can see them. */
const ON_DEMAND = {
  /** The two edges of the furrow, and the position of the last star and scale of its tile. */
  dunes: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap', 'scene', 'front', 'picture'], numbers: { area: 4, sky: 3, amount: 1, banks: { rows: BANKS } } },
  practice: { ...BRUSH, numbers: { ...BRUSH.numbers, far: 1 } },
  woodcutter: { ...BRUSH, numbers: { ...BRUSH.numbers, behind: 1 } },
  caravan: { ...BRUSH, numbers: { ...BRUSH.numbers, shade: 1 } },
  shard: { ...WITH_PICTURE, vertices: 'shard', numbers: { origin: 2, amount: 1 } },
  gilt: BRUSH,
  rift: { ...LIVING, vertices: 'corner', numbers: { area: 4, crossing: 1, amount: 1, high: 1 } },
  cranes: { ...BRUSH, numbers: { ...BRUSH.numbers, behind: 1, foot: 3, mist: 1 } },
  ferry: { ...BRUSH, numbers: { ...BRUSH.numbers, waterline: 3, reflected: 1, mist: 1 } },
  riverMist: { ...LIVING, vertices: 'corner', numbers: { area: 4, amount: 1 } },
  fishing: { ...BRUSH, numbers: { ...BRUSH.numbers, water: 1 } },
  skiff: { ...BRUSH, numbers: { ...BRUSH.numbers, keel: 3, cut: 1 } },
  peaches: BRUSH,
  tails: { ...LIVING, vertices: 'corner', instances: 'tail', numbers: BRUSH.numbers },
  /** Foot of the red peak, the two poses and the single light they exchange. */
  ape: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'hand', 'grainMap', 'scene'],
    numbers: { ...PICTURE.numbers, origin: 2, cub: 3, grip: 4, star: 4, mist: 1, light: 1, since: 1 },
  },
  bottle: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap'], numbers: { ...PICTURE.numbers, glass: 3, cork: 4, gaze: 1 } },
  desk: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'home', 'grainMap'],
    numbers: { ...PICTURE.numbers, pen: 4, palm: 4, well: 2, ink: 4, roll: 1, wet: 1, binding: 1, gaze: 1 },
  },
  inkIsland: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap', 'regions'], numbers: { ...PICTURE.numbers, wet: 1, ring: 1, rush: 1 } },
  paperCrane: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'paper', textures: ['grainMap'], numbers: { origin: 2, opacity: 1, lamp: 1 } },
  strokes: { ...BRUSH, textures: ['grainMap'], numbers: { origin: 2 } },
  peachMist: { ...LIVING, vertices: 'corner', numbers: { area: 4, since: 1, amount: 1 } },
  falls: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap', 'front'], numbers: { ...PICTURE.numbers, origin: 2, since: 1, gaze: 1 } },
  /** The heel, length and angle of a quill over a single bend. The steps and the hand lie at different depths. */
  feather: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['grainMap', 'home', 'picture', 'curtain'],
    numbers: { ...PICTURE.numbers, origin: 2, since: 1, gaze: 1, close: 1, quill: 4, grip: 1, roll: 1, visible: 1, depth: 1, descent: 4 },
  },
  spindrift: { ...BRUSH, textures: ['grainMap', 'front'], numbers: { origin: 2 } },
  ghosts: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'ghost', textures: ['picture', 'grainMap', 'motion'], numbers: { opacity: 1 } },
  footprints: { ...LIVING, vertices: 'corner', instances: 'footprint', numbers: { origin: 2, since: 1, amount: 1, beyond: 1, wind: 1 } },
  /** The pose behind the lamp and the light from the window and the valley beyond. */
  tenth: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'curtain', 'grainMap'], numbers: { ...PICTURE.numbers, pose: 1, gaze: 1, flash: 1 } },
  /** The tip of 星辰塔 in pixels and the time since the press. */
  hundred: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'scene', 'grainMap'], numbers: { ...PICTURE.numbers, origin: 2, since: 1 } },
  /** Soles on the street, pitch and size. Both riders pass behind the same tiled ridge. */
  bargain: {
    ...PICTURE, on: 'canvas', blend: 'over',
    numbers: { origin: 2, rider: 4, side: 1, pose: 1, shop: 1, behind: 1, light: 1, bend: 1 },
  },
  glacier: { ...RESTING, on: 'ground', blend: 'over' },
  /** The light held in the ice, the warmth under a pointer and the time since the sun began to set. */
  sunset: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'scene', 'grainMap'], numbers: { ...PICTURE.numbers, held: 1, gaze: 1, since: 1 } },
  /** The roof's translation and rotation, the disciple's footing, elevation and pose, and how far the pointer has stirred the fire. */
  alchemy: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap'], numbers: { ...PICTURE.numbers, roof: 4, disciple: 4, since: 1, gaze: 1 } },
  cinders: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [], numbers: { ...PICTURE.numbers, age: 1 } },
  /** A wave bends all the reflections it reaches. Its centre and radius are in pixels, followed by its age. */
  moon: { ...MOON, textures: ['grainMap', 'scene', 'front'], numbers: { ...MOON.numbers, wave: 4 } }, moonTrail: MOON,
  /** The rings around a broken moon or where the fish crosses the surface. */
  eddy: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap', 'scene', 'front', 'motion'], numbers: { area: 4, age: 1, amount: 1, foam: 1 } },
  shed: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'fold', textures: ['picture', 'grainMap', 'scene', 'front', 'motion'], numbers: { water: 1, shadow: 1, glint: 1, opacity: 1 } },
  spring: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap', 'scene', 'front', 'motion'], numbers: { area: 4, age: 1, calm: 1, amount: 1 } },
  /** Spray thrown out from a crossing, in seconds since the water broke. */
  splash: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: ['grainMap'], numbers: { origin: 2, age: 1, amount: 1, dive: 1 } },
  beads: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'bead', textures: ['grainMap'], numbers: { age: 1, amount: 1 } },
  /** The shoulder in pixels, length, waterline relative to the shoulder, share of the leap, open mouth, light swallowed, and whether it is the reflection. */
  carp: {
    on: 'canvas', blend: 'over', vertices: 'corner', instances: 'fin', textures: ['picture', 'grainMap'],
    numbers: { origin: 2, span: 1, surface: 1, flight: 1, feeding: 1, gulp: 1, mirror: 1, amount: 1, spine: { rows: CARP_JOINTS } },
  },
  /**
   * A drawing of the chest or the sisters: its spot on the ground in pixels, how many of them a pixel of the sheet has, its cell with the spot in that, and its number on the sheet.
   * `turn` is the cosine and the sine by which someone in the air has turned over, `high` how far above the spot that is, `shade` the soft shadow under it, `beside` how far it stands
   * from the paw of the coffer, all in pixels of the sheet, and `warm` how much of the gold light it catches. `home` holds the grass before the paw.
   */
  coffer: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'home'],
    numbers: { foot: 2, unit: 1, cell: 4, grid: 2, pose: 1, turn: 2, high: 1, shade: 4, beside: 1, warm: 1, opacity: 1 },
  },
  gold: { on: 'canvas', blend: 'over', vertices: 'corner', textures: [], numbers: { area: 4, amount: 1 } },
  coins: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'coin', textures: [], numbers: {} },
  turf: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [], numbers: { foot: 2, age: 1, hard: 1, opacity: 1 } },
  market: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'market', textures: ['picture'], numbers: {} },
  wedding: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'wedding', textures: ['picture'], numbers: { origin: 2, opacity: 1 } },
  /** The drawing and its cast shadow on the paving, then the petals shaken loose. */
  fox: { ...PICTURE, on: 'canvas', blend: 'over', numbers: { ...PICTURE.numbers, pose: 4, close: 1, flash: 1 } },
  peach: {
    on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [],
    numbers: { area: 4, opacity: 1, spray: 4, behind: 1, hue: 3, second: 3, solid: 1, shape: 1, soft: 1 },
  },
  /** Light under the mountains and the lamps of the capital above it. */
  veins: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'home', 'grainMap', 'scene', 'things', 'motion'],
    numbers: { ...PICTURE.numbers, crop: 4, axis: 2, age: 1, since: 1, gaze: 1, hint: 1, arrival: 1 },
  },
  city: CITY,
  masonry: { ...CITY, vertices: 'block', instances: 'course' },
  sand: { ...CITY, instances: 'seed' },
  street: { ...CITY, instances: 'street' },
  gate: { ...RESTING, on: 'ground', blend: 'over' },
  /** Two adjacent drawings on a sheet, grid given in columns and rows. */
  poses: { ...PICTURE, on: 'canvas', blend: 'over', numbers: { ...PICTURE.numbers, pose: 1, grid: 2 } },
  leaves: {
    on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [],
    numbers: { origin: 2, pose: 1, gaze: 1, since: 1, opacity: 1, shade: 1 },
  },
  drifts: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'crest', textures: ['grainMap', 'scene', 'front'], numbers: { since: 1, sweep: 1 } },
  /** `area` is where the light lies, by its north-west corner and its size in pixels, `eye` where it comes from, in shares of that, and `crept` how far it has come. */
  lit: { ...WITH_PICTURE, vertices: 'corner', numbers: { amount: 1, area: 4, eye: 2, crept: 1 } },
  /** `age` is how many seconds ago the fire caught, and `burns` how high it burns, from 0 to 1. */
  blaze: { ...WITH_PICTURE, vertices: 'corner', numbers: { amount: 1, area: 4, age: 1, burns: 1 } },
  /** `since` is how many seconds ago a reader woke the wonder. */
  embers: { ...WITH_PICTURE, vertices: 'corner', numbers: { amount: 1, area: 4, since: 1 } },
  flames: { ...WITH_PICTURE, vertices: 'flame', numbers: { amount: 1, origin: 2, since: 1 } },
  /** Its sea: `picture` and `home` are the two pictures of a film between which that is, `share` how far it is on its way to the second. `layer` is 0 for all of the water, over which the Kun is drawn, and 1 for what is before it. */
  water: { on: 'signs', blend: 'over', vertices: 'corner', textures: ['picture', 'home'], numbers: { area: 4, layer: 1, share: 1 } },
  /** Its shadow in the deep, and the separate surfaces of the airborne fish. */
  tide: { on: 'signs', blend: 'over', vertices: 'corner', textures: ['picture', 'grainMap', 'sea'], numbers: { area: 4, age: 1, amount: 1, shade: 1 } },
  runoff: { ...SHED, vertices: 'runoff' },
  flecks: { ...SHED, vertices: 'corner', instances: 'runoff', numbers: { ...SHED.numbers, airborne: 1 } },
  kun: {
    ...SHED, vertices: 'corner', instances: 'fin', textures: ['picture', ...SHED.textures],
    numbers: { origin: 2, span: 1, surface: 1, turns: 4, spine: { rows: SPINE }, since: 1 },
  },
  /** Ice that has got clear so far, from 0 to 1, over what stands behind it. */
  clearing: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture', 'grainMap', 'scene'], numbers: { area: 4, opens: 1 } },
  drift: DRIVEN,
  flakes: { ...DRIVEN, instances: 'seed' },
  /** Light in the ice and on the blades of the host, then loose snow that trickles down over them, and its coarser grains. */
  gleam: { on: 'canvas', blend: 'over', vertices: 'brink', textures: ['scene', 'grainMap'], numbers: ANSWERS.numbers },
  glints: ANSWERS,
  trickle: { ...ANSWERS, textures: ['grainMap'] },
  crumbs: ANSWERS,
  /** Land over the tiles. `by` picks the channel of `home` that says when each spot of it comes, and `since` is how far the scene has gone, from 0 to 1. */
  renewed: { ...RESTING, on: 'ground', blend: 'over', textures: ['picture', 'home'], numbers: { ...PICTURE.numbers, by: 3, since: 1 } },
  /** What was filmed of a wonder and has a cover. The deer as it stands, `loose` how far the wind may move its crown, `shade` how much of its shadow is its own. */
  body: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap'] },
  standing: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap'], numbers: { ...PICTURE.numbers, loose: 1, shade: 1 } },
  /** `eye` is the middle of the lake and half its axes in pixels, and `leans` the cosine and the sine of its tilt. `open` is how far the eye in it is, `looks` how far that looks to the east, and `rung` how many seconds ago the rings set out over it. */
  gaze: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { eye: 4, leans: 2, open: 1, looks: 1, shore: { rows: 3 }, rung: 1 } },
  /** `from_` is the ground they rise from, `spread` the seconds in which all of them have, `wind` how fast that carries them and `lasts` how long they can be seen. */
  flock: { ...LIVING, vertices: 'corner', instances: 'seed', numbers: { hue: 3, amount: 1, origin: 2, wind: 2, from_: 4, since: 1, spread: 1, lasts: 1, size: 1 } },
  /** `valleys` holds six ways that lead away from the deer, four spots each. */
  pollen: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], instances: 'pollen', numbers: { origin: 2, since: 1, amount: 1, valleys: { rows: 12 } } },
  drizzle: { ...RAIN, textures: ['grainMap', 'haze', 'picture'] },
  silk: THREAD, dew: { ...THREAD, textures: ['grainMap', 'scene'] },
  /** The hairline in the wall of heaven: its middle, how far it opens for a pointer that comes near, and whether it holds the reader. */
  hairline: { ...LIVING, vertices: 'corner', textures: ['grainMap', 'scene'], numbers: { area: 4, origin: 2, gaze: 1, held: 1 } },
  /** The way of a spark from the seal, bent over a spot, and how much of it has been flown. */
  guide: { ...LOGIN, textures: [], numbers: { from_: 2, over_: 2, to_: 2, run: 1 } },
  /** The login behind the rift, over all of the map. `source` is where the two ends of the rift are, and `reach` how far the light has come from there, then how high and how long it stands in the middle. `line` is how much there is of the level line of light. */
  bleach: { ...LOGIN, textures: ['scene', 'grainMap'], numbers: { source: 4, reach: 3, line: 1 } },
  /** The middle and the size of a text, its cell on the sheet in shares of that, its ink, and how far from half height it is uncovered. */
  legend: { ...LOGIN, textures: ['picture'], numbers: { area: 4, cell: 4, ink: 4, within: 1 } },
  /** The white in which the reader logs in: how far they have flown, how fast, and how far the line of light at the end has come. */
  loginVoid: { ...LOGIN, numbers: { gone: 1, pace: 1, line: 1, opacity: 1, aside: 1 } },
  /** `cleared` is how far from the middle the white has come back over the bars, and `aside` how far from there the way of the reader begins. */
  loginBars: { ...LOGIN, instances: 'bar', textures: [], numbers: { since: 1, gone: 1, cleared: 1, aside: 1 } },
  /** `squash` is how high all of it still stands as it folds into the horizon, from 1 to 0. */
  loginDiscs: { ...LOGIN, instances: 'disc', textures: [], numbers: { since: 1, squash: 1 } },
  loginPlates: { ...LOGIN, instances: 'plate', textures: [], numbers: {} },
  /** Half the breadth of a stroke in heights of a capital, and the level strip in which letters show: its middle and half its height. */
  loginLetters: { ...LOGIN, instances: 'letter', textures: [], numbers: { weight: 1, window: 2, squash: 1 } },
  /** How far the weft has gone in and the land has taken its ink, and how much light there is on fresh threads. */
  woven: { ...LOGIN, textures: ['scene', 'grainMap', 'sea'], numbers: { weft: 1, ink: 1, lit: 1, line: 1 } },
} as const satisfies Readonly<Record<string, Layout>>;

/** Every way of drawing. A device makes most of them at once. The rest it makes when they are first asked for, since many a reader never comes to a wonder. */
export const PIPELINES = { ...PAINTED, ...ON_DEMAND };
export type Pipeline = keyof typeof PIPELINES;
export const AT_ONCE = Object.keys(PAINTED) as readonly Pipeline[];

/** Where each number goes: as uniform blocks lay them out, twos on even places, threes, fours and lists on every fourth. */
export function placesOf(sizes: Sizes) {
  let end = 0;
  const places = Object.entries(sizes).map(([name, size]) => {
    const [length, step] = typeof size === 'number' ? [size, size === 3 ? 4 : size] : [size.rows * 4, 4];
    const from = Math.ceil(end / step) * step;
    end = from + length;
    return { name, from, length };
  });
  return { places, length: Math.ceil(end / 4) * 4 };
}
export type Places = ReturnType<typeof placesOf>;
/** The places of the numbers of a frame, and of those that each way of drawing brings. */
export const FRAME_PLACES = placesOf(FRAME);
export const PLACES = Object.fromEntries(Object.entries(PIPELINES).map(([name, { numbers }]) => [name, placesOf(numbers)])) as Record<Pipeline, Places>;
/** How many numbers a row has. */
export const lengthOf = (row: RowName) => ROWS[row].reduce<number>((sum, size) => sum + size, 0);

export type Numbers<Name extends Pipeline> = Values<(typeof PIPELINES)[Name]['numbers']>;
export type Reads<Name extends Pipeline> = (typeof PIPELINES)[Name]['textures'][number];
