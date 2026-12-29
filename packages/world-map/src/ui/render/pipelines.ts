import { MOST_SWELLS } from '../art/deer';
import { CASTS, RINGS } from '../art/ginseng';
import { MOST_LIGHTS } from '../life/duel';
import { BANKS } from '../life/dunes';
import { MOST_BURNS } from '../life/explosion';
import { MOST_BILLOWS } from '../life/explosion-fire';
import { MIRRORED } from '../life/explosion-spell';
import { MOST_JOINTS } from '../life/explosion-strands';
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
  /**
   * A weapon of the duel: its middle in 亿里, which way its point shows and how far it has turned about its length; how far it leans out of the picture, where its middle lies along it, how far off it is in the haze and how much of it
   * shows; its cell on the sheet; the middle of the ring that it comes out of, which way it does and how hot it still is from that, or 0 without a ring; then how far its end is drawn out by its speed, and 1 for gold.
   */
  arm: [4, 4, 4, 4, 2],
  /** A ring of the duel: its middle, half its width and how far off it is; which way it faces, how far it is open, how far something pushes through it and the seconds since something shot out of it; a number of its own, and how far its ripples have been driven on. */
  gate: [4, 4, 2],
  /** Dust of the duel: where it comes up, half its width and when; how long it lasts, a number of its own, which painted form it is, and below 0 if that is turned round. */
  billow: [4, 4],
  /** A sword of the ranks: where it comes out of the ground, how long it is and how far off; when it comes and when it goes home, and its place in the air; two chance numbers, and how far its way bends. */
  rank: [4, 4, 3],
  /** A far stroke of the duel: where it sets out and where it ends; when it gets there, how long it is on its way, whether it is gold, silver or the glint where both meet, and how large. */
  exchange: [4, 4],
  /** Position of a corner in the fall, its paint on the cutout sheet and either stone lighting or a twist of silk. */
  shard: [4, 2],
  /** The three corners of a fold, its paper colour and the side carrying the seal. */
  paper: [4, 2, 4],
  /** Where fire on an edge of bone is from its origin, in 亿里, and which spot of its picture is there; then how late it catches, how near its end is, and how many 亿里 the picture is wide. */
  flame: [4, 3],
  /** Where a seed is shaken off, when, and how large it is, then four chance numbers. */
  pollen: [4, 4],
  /** A billow of the explosion: its middle on the picture, how near to us and its radius, in 亿里; around which way it rolls, how far it has, a chance number and how much of it is gone; how hot it is, 1 for the ball of light by which it all begins and 0 for all else, how much light falls on it from the heart of the fire and how much of it shows. */
  puff: [4, 4, 4],
  /** A tongue of its flames: where it is rooted, how near to us and how long, in 亿里; which way it sets out and how far it bends, in radians, how wide it is and how much of it has torn off; how hot it is, a chance number, how much it sways and by how much of its lean it straightens up again. */
  tongue: [4, 4, 4],
  /** A stream that the spell draws in: from which side it comes, in radians, how far away it begins and how high it flies, in 亿里, and how far around it goes; how soon it falls towards the middle, whether it falls all the way, half its width and a chance number; how far its head has come and its tail has followed, how brightly it shines and how blue it is. */
  stream: [4, 4, 4],
  /** A stone that it throws out: where it sets out and how fast, both as seen, in 亿里 and seconds; its size, for how long it has flown, a chance number and how much of it is gone. */
  stone: [4, 4],
  /** A petal of the lotus: which way it lies, how long and how wide it is and how far from the heart it begins; how far it is raised at its foot and at its tip, how hollow it is and a chance number; how high its foot is and how far in its whorl. */
  petal: [4, 4, 2],
  /** A spot on the line in which the shaft cuts the foothills, in 亿里 from where it strikes, how far along that is, from -1 to 1, and on which side of the line. */
  cut: [4],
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
  /** A leaf of the root: where it grows in pixels, which way it sets out and how far it curls, then its length and half its width, which of the two it is and how much of it shows. */
  rootLeaf: [4, 4],
  /** A puff of dust: where it comes out and how far it goes, to the right and up in map units, then how wide it gets, its row and column on the sheet, and how late it is. */
  rootPuff: [4, 4],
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
  /** Where a blade or a plume of silver grass grows, in pixels, its length and width in 亿里, how far it leans at its root and bends on its way up, a number of its own and whether it is a blade (0), a plume (1) or turf (2), then the light on it, how deep in the clump it stands, how dark it stands before a light behind it and how far it has turned to light. */
  reed: [4, 4, 4],
  /** A length of cord in 亿里: both ends, each followed by the handle by which it leaves it, then how far along the cord it begins, how long it is, half its width, and whether it is the shadow of one. */
  cord: [4, 4, 4],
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

/** Textures that go on beyond their edges: four fields of soft noise, one per channel, and round hills that meet in creases, in three sizes. */
export const REPEATING = ['grainMap', 'hills'] as const;
type TextureName =
  | PlaneName | (typeof REPEATING)[number]
  /** What a pipeline draws, and the maps of the window it was painted in or what else is known of it. */
  | 'picture' | 'home' | 'curtain' | 'hand'
  /** How high the land around a blast stands and where the light of that falls on it. */
  | 'relief'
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
    on: 'canvas', blend: 'replace', vertices: 'corner', textures: ['scene', 'motion', 'air', 'front', 'grainMap', 'regions', 'things', 'haze', 'heaves', 'sea', 'relief'],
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
      /** A blast: its spot on the ground, how far its wave has gone, in 亿里, or below 0 how much it draws in before that, and how hard the wave pushes, or 0 while there is none. Then how dark it is around, how high over the ground its light stands, how far away half of that still falls on it, and how hot the air over it is; and the colour of the light, as strong as that is. */
      blast: 4, around: 4, glare: 3,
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
const FINER = { on: 'canvas', vertices: 'corner', textures: ['picture'], numbers: { area: 4, hinge: 2, reach: 2, swell: 1, coarse: 1, opacity: 1 } } as const;
const DUSK_NUMBERS = { area: 4, origin: 2, since: 1 } as const;
/** What flies over the sword heap goes by the seconds since the press alone. */
const DUEL = { on: 'canvas', blend: 'over', textures: ['grainMap'], numbers: { origin: 2, since: 1 } } as const;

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
  /** What burns in the explosion. `heart` is where the light in the crown is, seen from the spot of the blast as they are, `tone` the one of its flat tones that is drawn, and `flows` how clearly flames are seen in it. `ball` is how large the ball of light is by which it begins, in 亿里, how clearly one sees that it cools from its rim, and how wide the shaft has split it from above. */
  puff: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'puff', textures: ['hills'], numbers: { origin: 2, heart: 3, tone: 1, flows: 1, ball: 3 } },
  /** A half of its crown and of the smoke: the rectangle in which that is, in 亿里 from the spot of the blast, how many billows, each in three rows like one of `puff`, how brightly it still burns within, how steep its hills are how many pixels wide the brush is that draws its outline, and how much of it is smoke with torn edges. */
  crown: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['hills', 'grainMap'], numbers: { origin: 2, heart: 3, ball: 3, night: 1, glare: 3, core: 1, steep: 1, edge: 1, torn: 1, count: 1, room: 4, forms: { rows: 3 * MOST_BILLOWS } } },
  /** Stones that it throws out. */
  stone: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'stone', textures: ['hills'], numbers: { origin: 2, night: 1, glare: 3 } },
  /** Its dust on the ground: how far out the front of that is, how high it stands and how far in there is none yet, in 亿里, for how many seconds it has rolled and how much of it is gone. `behind` is 1 for the half of it behind the fire. */
  dust: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['hills', 'grainMap'], numbers: { origin: 2, front: 1, high: 1, hole: 1, age: 1, gone: 1, behind: 1, amount: 1, night: 1, glare: 3 } },
  /** The fire that runs out over the ground from under the ball of light: how far, in 亿里, and for how many seconds. */
  spill: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['hills', 'relief'], numbers: { origin: 2, reach: 1, age: 1 } },
  /** The foot of the fire along the line across the foothills, by the seconds since the blast. */
  curtain: { on: 'canvas', blend: 'over', vertices: 'cut', textures: ['hills', 'grainMap', 'relief'], numbers: { origin: 2, age: 1, night: 1, glare: 3, lies_: 1 } },
  /**
   * What casts the spell and what is seen of its light, all of it from the spot of the blast in 亿里. A seal: how high over that on the picture and how wide it is, how far it has turned, which figure it has, how much of that is alight, how
   * strongly it shines, a jerk that goes through it, how bright what climbs through it makes it, how far it leans, and for how many seconds it has been in pieces. `half_` is 1 for its far half, -1 for the near one and 0 for both, `tall`
   * how high its light stands, and `ground_` 1 if somebody stands in it.
   */
  seal: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, y: 1, wide: 1, turned: 1, style: 1, lit: 1, shine: 1, jerk: 1, pulse: 1, lean: 2, broken: 1, half_: 1, tall: 1, ground_: 1 } },
  /** What the spell draws together. The spiral on the ground: how far in its arms have come and from how far out they are gone again, in 亿里, how far it has turned and how strongly it shows. */
  spiral: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, comes: 1, goes: 1, turned: 1, shine: 1 } },
  /** The streams, and the sparks in them, those behind the tower with `half_` 1 and those before it with -1. Sparks that go up along the ray climb so many 亿里 in `climbs`. */
  stream: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'stream', textures: ['grainMap'], numbers: { origin: 2, half_: 1 } },
  mote: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [], numbers: { origin: 2, age: 1, until: 1, lives: 1, amount: 1, half_: 1, climbs: 1 } },
  /** The light that the tower sheds on the air behind it: how high and how wide that is, in 亿里, how strong, and how much violet is in it where the streams end. */
  bloom: { on: 'canvas', blend: 'over', vertices: 'corner', textures: [], numbers: { origin: 2, high: 1, wide: 1, shine: 1, drawn: 1 } },
  /** Where they all end: how large the star there is, in 亿里, how brightly it burns and how fast it draws in what is around. */
  focus: { on: 'canvas', blend: 'over', vertices: 'corner', textures: [], numbers: { origin: 2, wide: 1, shine: 1, drawn: 1 } },
  /** The thread between two spots, in pixels, how much of it has come and how much of it has gone again, how thick it is in pixels, how strongly it shines, how it trembles, how far it bends, as a share of its length, whether it is white gold and not red, and how much its head blazes as it flies. */
  thread: { on: 'canvas', blend: 'over', vertices: 'corner', textures: [], numbers: { from_: 2, to: 2, head: 1, tail: 1, thick: 1, shine: 1, shaken: 1, bow: 1, gold: 1, blaze: 1 } },
  shaft: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, from_: 1, wide: 1, shine: 1, top: 1 } },
  /** The line through the foothills: how far it has run, how brightly it shines, and how many times as long it is as its spots say. */
  cut: { on: 'canvas', blend: 'over', vertices: 'cut', textures: [], numbers: { origin: 2, ran: 1, shine: 1, long: 1 } },
  flare: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, aura: 1 } },
  surge: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap', 'relief', 'front'], numbers: { origin: 2, gone: 1, strong: 1, high: 1, night: 1, glare: 3 } },
  /** The river: each ring over it by its height, its width and its light, the fire by its strength and the height, the width and the thickness of the crown, and how far the first light has run and how strong that is. */
  mirror: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['motion', 'grainMap'], numbers: { origin: 2, rings: { rows: MIRRORED.length }, fire: 4, ran: 1, streak: 1 } },
  /** Embers from around a spot: how long the oldest have flown and until when new ones come, how long each lives, how far from there they begin and spread, how fast they rise and fall, which way the wind takes them, and how large they are, all in 亿里 and seconds. With `cool` 1 they are specks of the light of the lotus. */
  ember: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [], numbers: { origin: 2, age: 1, until: 1, lives: 1, spread: 2, lift: 1, falls: 1, wind: 2, size: 1, cool: 1, amount: 1 } },
  /** Dust where the sword strikes the ground: how many pixels an 亿里 has in it, how much of its time is gone, how wide and how high it gets, and a chance number. */
  scuff: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, size: 1, age: 1, spread: 2, luck: 1, air: 4, amount: 1 } },
  /** The cleft in which the sword stands, by its middle in pixels and how many of them an 亿里 has. `near` is 1 for the chips that lie before the blade. */
  cleft: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, size: 1, near: 1, air: 4, amount: 1 } },
  /** Burns on a piece of the ground, `ground` by its borders in 亿里 from the spot to which they are told: where each is, how large and how dark, and whether grass has grown over them. */
  scorch: { ...RESTING, on: 'ground', blend: 'over', textures: ['grainMap'], numbers: { ...PICTURE.numbers, ground: 4, marks: { rows: MOST_BURNS }, grown: 1 } },
  /** The land that the explosion leaves: a tile of it, and where the blast is and how far around that the land is new, in 亿里. */
  unearthed: { ...RESTING, on: 'ground', blend: 'over', textures: ['picture', 'grainMap'], numbers: { ...PICTURE.numbers, overlap: 1, bare: 1, blast: 3 } },
  /** The crater in that while it still glows, and the steam where the river falls into it: for how long that has climbed, how much of it there is, how dark it is around and how much the ground glows. */
  cooling: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'grainMap'], numbers: { area: 4, glow: 1 } },
  steam: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['hills', 'grainMap'], numbers: { origin: 2, age: 1, amount: 1, night: 1, glow: 1 } },
  /** The lotus: its foot in pixels and how many of them an 亿里 has in it, how far it is pressed down. `air` is the same for all that stands on the ridge: the light of the fire that gets here, and how deep the dusk is. `rests` is the line along which somebody lies on it, in 亿里 from its foot, and `bears` how much of their weight it has. */
  lotus: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'petal', textures: ['grainMap'], numbers: { origin: 2, size: 1, squash: 1, rests: 4, bears: 1, air: 4, amount: 1 } },
  /** The spirit stone at her feet: its middle in pixels, how many of them an 亿里 has, half the width of the star over it, in 亿里, and how bright that is. */
  glint: { on: 'canvas', blend: 'over', vertices: 'corner', textures: [], numbers: { origin: 2, size: 1, wide: 1, shine: 1, amount: 1 } },
  /** Under the lotus its light and shade on the ground, and with `heart` 1 the pod in the middle of it. */
  heart: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, size: 1, heart: 1, squash: 1, rests: 4, bears: 1, amount: 1 } },
  /** What hangs on her, in 亿里 from her feet, which lie at `origin`: its joints in pairs and how many there are, how wide it is at its root, after that, and at its end as a share of that, of what colour, whether it is cloth and how hard the wind blows. */
  strand: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, size: 1, count: 1, joints: { rows: Math.ceil(MOST_JOINTS / 2) }, wide: 3, hue: 3, cloth: 1, folds: 1, luck: 1, blows: 1, air: 4, amount: 1 } },
  /** A pouch by its middle in pixels, half its size and which way it hangs. */
  pouch: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, down: 2, size: 1, luck: 1, hue: 3, shines: 1, air: 4, amount: 1 } },
  /** Her sword: where she holds it, in pixels, which way it points, how many pixels an 亿里 has in it, how much of its script is alight, how brightly it burns and how far it is sunk into the ground. */
  blade: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { origin: 2, way: 2, size: 1, lit: 1, burn: 1, sunk: 1, air: 4, amount: 1 } },
  /**
   * A drawing of her: the middle between her feet in pixels, how many of these a pixel of her sheet has, how large the whole sheet is, and the box of the drawing in it by its corner and its size; in there that middle, how far to the right
   * of it her heels are, how far she is turned about them, by cosine and sine, her two hands, whether only these are drawn, how much shade there is under her, and which way the fire is.
   */
  figure: {
    on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture'],
    numbers: { origin: 2, unit: 1, sheet: 2, box: 4, foot: 2, heels: 1, turn: 2, hands: 4, only: 1, shade: 1, toward: 2, air: 4, amount: 1 },
  },
  /** Flames, one of the flat tones at a time. With `lies_` 1 they burn along the line across the foothills, and what stands there hides them. */
  tongue: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'tongue', textures: ['hills', 'relief'], numbers: { origin: 2, tone: 1, lies_: 1 } },
  /**
   * The shore by the forest pool, or the land around it. `land` is the north-west corner of the picture from the stone and its size, in map units, and `soft` how broadly it
   * goes over into what lies below. With `only` nothing is shown but what is new there, and `shade` says how much of its light the bank lacks. `casts` are the shadows on it,
   * by their middle from the stone and half their width, and how dark they are.
   */
  shore: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'home', 'grainMap'],
    numbers: {
      ...PICTURE.numbers, land: 4, soft: 1, only: 1, shade: 1, casts: { rows: CASTS },
      /** Rings on the pool, by their middle in the same way, how many seconds old they are and how strong, and how far the ground has shaken what stands on it and the crown over it, to the right and up. */
      rings: { rows: RINGS }, shiver: 1, crown: 2,
      /** How many seconds ago the stone has struck, and how hard. And where the charm goes off, to the right and up, and how strong its light is. */
      thud: 2, flash: 3,
    },
  },
  /** A drawing of the root: where it stands, how many pixels one of the sheet has, how far above the ground its soles are in those, how much of the near edge of the burrow is before it, where it lies on a sheet of such a size and where in that its soles are, and how dark it is under the stone. */
  root: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture'], numbers: { foot: 2, unit: 1, high: 1, edge: 1, box: 4, sole: 2, sheet: 2, dim: 1, glow: 1, opacity: 1 } },
  /** Its leaves. `cell` is the first of them on a sheet of such a size, and the second lies under it. */
  rootLeaves: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'rootLeaf', textures: ['picture'], numbers: { cell: 4, sheet: 2 } },
  /**
   * The stone, the pot and other solid things: where they are `held`, by which spot of their cell, the cosine and the sine by which they lean to the left, and how `tall` they are drawn.
   * Then how much of its light one lacks, how much of one a fire has taken, how far paper bends round what it sticks to, how much the light of the charm reaches one from below or, below
   * 0, from above, and how much of one is under water.
   */
  thing: {
    on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture'],
    numbers: { at: 2, unit: 1, cell: 4, sheet: 2, held: 2, turn: 2, tall: 1, shade: 1, burnt: 1, bow: 1, glow: 1, sunk: 1, opacity: 1 },
  },
  fruit: { on: 'canvas', blend: 'over', vertices: 'corner', textures: [], numbers: { area: 4, roll: 1, deep: 1, opacity: 1 } },
  /** Puffs of dust, or of spray by their `tint`, each along its way. `other` picks other drawings for them from one visit to the next, and `large` scales all of it. */
  rootDust: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'rootPuff', textures: ['picture'], numbers: { foot: 2, age: 1, hard: 1, other: 1, lasts: 1, large: 1, tint: 3, opacity: 1 } },
  charmFlare: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { area: 4, age: 1, opacity: 1 } },
  /** Wet soil that falls from the stone, or is `thrown` up by the root. */
  clods: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: ['picture'], numbers: { foot: 2, age: 1, hard: 1, high: 1, thrown: 1, cell: 4, sheet: 2, opacity: 1 } },
  /** The finer strokes of a picture over something that shows it coarsely: first what is darker in them, then what is lighter. `hinge` is where the flank of a sleeper begins to rise and `reach` how far it goes up from there, both in shares of the area, `swell` how far it is raised, and `coarse` the level of the picture that is as fine as what lies there. */
  fineShade: { ...FINER, blend: 'over' }, fineLight: { ...FINER, blend: 'lifts' },
  /**
   * What the tamer owns, one at a time: `kind` is 0 for the gourd, 1 for its stopper, 2 for the straw hat and 3 for the berry that he laid out. `foot` is the ground under its middle in pixels, `unit` how many of them an 亿里 has, and `high`
   * how far above the ground that middle is. `axis` and `front_` say how it is turned: east, north and up. The gourd can be `shut` by its stopper or `hatted`. `droop` is how far the brim hangs, `glow` the light in
   * the opening, `lamp` that in the bead at its waist, `lift` how far the hat has hopped off it, `hidden` how dark it is under a hat that somebody wears, and `casts` whether it throws a shadow of its own. Nothing of it shows below the height `least` on the canvas, where the grass has its roots.
   */
  calabash: {
    on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'],
    numbers: { foot: 2, unit: 1, high: 1, axis: 3, kind: 1, front_: 3, shut: 1, hatted: 1, droop: 1, glow: 1, lamp: 1, lift: 1, hidden: 1, casts: 1, least: 1, opacity: 1 },
  },
  /**
   * A drawing of the round beast: its spot on the ground in pixels, where it lies on a sheet of such a size, and where in that the spot is. `turn` is the cosine and the sine by which it has turned over in the air
   * and `high` how far above the spot it is, in 亿里. `lit` says from where light falls on it, from the same spot to the right and down, and how strongly. `round` is 0 for the sleeve, which has no ball in
   * it to shade. `casts` is how dark its shadow is, and below 0 there is only that. Drawn once more in `front`, by 1 only the arm shows that
   * reaches over the gourd, by 2 only the tufts that fall over the `brim` of a hat, and by 3
   * those of the mane over the waist of the gourd: the middle of that from the same spot, and how it is tipped.
   */
  beast: {
    on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture', 'grainMap'],
    numbers: { foot: 2, box: 4, sole: 2, sheet: 2, turn: 2, high: 1, casts: 1, lit: 3, round: 1, front_: 1, brim: 3, opacity: 1 },
  },
  /**
   * The same drawing drawn out into strokes that wind themselves into the opening of the gourd. Each instance is a strand of it along the pull: how far beside the middle of the ball that lies and half its width in 亿里, then two
   * chance numbers. `foot`, `box`, `sole`, `sheet`, `turn` and `high` as for the beast, `mouth` is the opening seen from the foot, and `gone` how far all of it has got, from 0 to 1.
   */
  unravel: {
    on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: ['picture', 'grainMap'],
    numbers: { foot: 2, mouth: 2, box: 4, sole: 2, sheet: 2, turn: 2, high: 1, gone: 1, opacity: 1 },
  },
  /** Bands of light out of the opening that wind themselves round what they fetch: the `mouth` in pixels, from there to the middle of that and how wide around it in 亿里, from where to where on their way they are `out`, as shares of that, whether each of them `winds` itself round that, how far they have turned, how often each has raced along there (`flow`, or 0 if they stand), how much of the way those have that pass `before` it, and the deep and the `pale` colour of what they fetch. */
  coils: {
    on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: ['grainMap'],
    numbers: { mouth: 2, reach: 2, out: 2, wide: 1, winds: 1, before: 1, turned: 1, flow: 1, tint: 3, pale: 3, behind: 1, opacity: 1 },
  },
  /** Light that bursts out in the middle of the silver grass: where that is, half the width and height that it can reach, both in pixels, and how far it has come. */
  glimpse: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['grainMap'], numbers: { foot: 2, half_: 2, opens: 1, opacity: 1 } },
  /** Silver grass, which takes the tone of the ground at its roots. */
  reeds: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'reed', textures: ['scene', 'grainMap'], numbers: { opacity: 1 } },
  /** A red silk cord of two strands and its shadow. `least` as for the gourd. */
  cord: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'cord', textures: ['grainMap'], numbers: { origin: 2, least: 1, opacity: 1 } },
  /** Three stars of gold leaf, each with its spot and size, a number of its own, how far it has turned and how much of it has crumbled, in the row of a coin. */
  goldStars: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'coin', textures: ['grainMap'], numbers: {} },
  /** Light on the grass: the paint that lies there, brighter. `from_` is the opening and `reach` the way of the light over the ground, both in pixels. */
  shine: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['scene', 'grainMap'], numbers: { area: 4, from_: 2, reach: 2, amount: 1 } },
  market: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'market', textures: ['picture'], numbers: {} },
  wedding: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'wedding', textures: ['picture'], numbers: { origin: 2, opacity: 1 } },
  /** The drawing and its cast shadow on the paving, then the petals shaken loose. */
  fox: { ...PICTURE, on: 'canvas', blend: 'over', numbers: { ...PICTURE.numbers, pose: 4, close: 1, flash: 1 } },
  peach: {
    on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [],
    numbers: { area: 4, opacity: 1, spray: 4, behind: 1, hue: 3, second: 3, solid: 1, shape: 1, soft: 1 },
  },
  /**
   * The saddle on which the pilgrim stands: for how many seconds the mist has been leaving it and coming back, and which way the wind of a sun blows that, how far to the
   * east he stands, then for each sun whether the drawing that it throws as a shadow is mirrored, how brightly it shines, and the band of light that it sends, as for `daylight`. `cels` says
   * where each of these drawings lies on `home` and where in that he stands, `curtain` says how much the ground faces each sun, and `hand` how far it is out of the mist, how late that leaves it and where
   * melt breaks out.
   */
  saddle: {
    ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'home', 'curtain', 'hand', 'grainMap', 'haze', 'scene', 'front'],
    numbers: { ...PICTURE.numbers, since: 1, parts: 1, closes: 1, wind: 2, east: 1, dusk: 1, casts: { rows: 3 }, cels: { rows: 6 } },
  },
  /** His spot on the saddle in pixels and his drawing, where that lies on a sheet of such a size and where in it he stands, how brightly the middle, the left and the right sun shine on him, how much of his gold he has back, how much light is in his cloak, how high the sun is from which that spreads and how much that shines itself, how much of him is stone, as `home` shows him, and how hot that comes apart, and how high the mist stands around him, from 0 to 1. */
  pilgrim: {
    ...PICTURE, textures: ['picture', 'home', 'grainMap', 'haze', 'scene'], on: 'canvas', blend: 'over',
    numbers: { foot: 2, pose: 1, box: 4, sole: 2, sheet: 2, light: 3, gilt: 1, glow: 1, heart: 2, opacity: 1, stone: 1, warm: 1, mist: 1, dusk: 1 },
  },
  /** A sun by itself: how much of the dark disc lies over it and how far that is from its middle in radii, how brightly its rim burns, how far its rays reach, how it flares, and the glint under a pointer. */
  sunlit: {
    on: 'canvas', blend: 'over', vertices: 'corner', textures: ['scene', 'grainMap'],
    numbers: { area: 4, disc: 2, covers: 1, lit: 1, rays: 1, flare: 1, gaze: 1, seed: 1 },
  },
  /** For each sun how far its light has gone over the land and how much of it there is, then how far the band of light has got that it sends to the pilgrim and how much there is of that. `fire` says how high the melt behind him has climbed and how brightly that shines on the hills. */
  daylight: {
    on: 'canvas', blend: 'over', vertices: 'corner', textures: ['scene', 'motion', 'haze', 'grainMap'],
    numbers: { area: 4, suns: { rows: 3 }, fire: 2, east: 1, dusk: 1 },
  },
  /** The way to each sun, how strongly it shines past the pilgrim, and how far to the east he stands. `from_` and `size` are the ground in map units around his spot. */
  shafts: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['haze', 'grainMap', 'scene'], numbers: { area: 4, from_: 2, size: 2, beams: { rows: 3 } } },
  /** The golden figure, so many seconds after the pilgrim has sat down to think. `home` says when melt gets to each spot, `curtain` has the drawings in which its arms go up, and `heaves` is the one of them that is seen: `box` says where it lies on its sheet, and `sole` where in that the corner of its ground is. */
  golden: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['picture', 'home', 'curtain', 'grainMap', 'haze', 'scene', 'front'], numbers: { ...PICTURE.numbers, since: 1, heaves: 1, box: 4, sole: 2, dusk: 1 } },
  /** The blocks into which it breaks, each by its column and row, or where `lands` is 1 small ones that jump over the saddle, each by a seed. */
  stones: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: ['picture', 'grainMap', 'haze', 'scene', 'front'], numbers: { origin: 2, since: 1, lands: 1, dusk: 1, opacity: 1 } },
  ashes: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: ['grainMap'], numbers: { origin: 2, since: 1, opacity: 1 } },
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
  /** The hairline in the wall of heaven: its middle, how far it opens to each side, in 亿里, how near a pointer is, and whether it holds the reader. */
  hairline: { ...LIVING, vertices: 'corner', textures: ['grainMap', 'scene'], numbers: { area: 4, origin: 2, wide: 1, gaze: 1, held: 1 } },
  /** The way of a spark from the seal, bent over a spot, and how much of it has been flown. */
  guide: { ...LOGIN, textures: [], numbers: { from_: 2, over_: 2, to_: 2, run: 1 } },
  /**
   * The way through the rift. `mouth` is where that lies in the wall and how many 亿里 fit across the shorter side there, or 0 once the wall has left the picture, `centre` the spot to which the reader flies, and `ahead` how
   * far they still have to the wall. `wide` is how far it is torn open.
   */
  passage: { ...LOGIN, numbers: { mouth: 3, centre: 2, ahead: 1, wide: 1 } },
  /** The middle and the size of a text, its cell on the sheet in shares of that, its ink, and how far from half height it is uncovered. */
  legend: { ...LOGIN, textures: ['picture'], numbers: { area: 4, cell: 4, ink: 4, within: 1 } },
  /** The white in which the reader logs in: how far they have flown, how fast, and how far the line of light at the end has come. */
  loginVoid: { ...LOGIN, numbers: { gone: 1, pace: 1, line: 1, aside: 1 } },
  /** `cleared` is how far from the middle the white has come back over the bars, and `aside` how far from there the way of the reader begins. */
  loginBars: { ...LOGIN, instances: 'bar', textures: [], numbers: { since: 1, gone: 1, cleared: 1, aside: 1 } },
  /** `squash` is how high all of it still stands as it folds into the horizon, from 1 to 0. */
  loginDiscs: { ...LOGIN, instances: 'disc', textures: [], numbers: { since: 1, squash: 1 } },
  loginPlates: { ...LOGIN, instances: 'plate', textures: [], numbers: {} },
  /** Half the breadth of a stroke in heights of a capital, and the level strip in which letters show: its middle and half its height. */
  loginLetters: { ...LOGIN, instances: 'letter', textures: [], numbers: { weight: 1, window: 2, squash: 1 } },
  /** How far the weft has gone in and the land has taken its ink, and how much light there is on fresh threads. */
  woven: { ...LOGIN, textures: ['scene', 'grainMap', 'sea'], numbers: { weft: 1, ink: 1, lit: 1, line: 1 } },
  /** The light that slides up the great blade: how far it is, how bright and how much stays behind it, then how it stands on the pommel. */
  gleaming: { ...PICTURE, on: 'canvas', blend: 'over', textures: ['scene'], numbers: { ...PICTURE.numbers, origin: 2, runs: 3, rings: 1 } },
  /** A piece of ground from which a sword has gone, by its corner and size on the sheet. */
  bared: { ...RESTING, on: 'ground', blend: 'over', numbers: { ...PICTURE.numbers, cell: 4 } },
  /**
   * The red dusk over the sword heap: the colours that it lifts, then all that it darkens, with the haze and the gears in it. `origin` is the top of the heap in pixels, `since` the seconds since the press, `gears` how many teeth of
   * them have passed and how far they are sunk in the haze. `lights` holds what shines besides: where, how far around that and how brightly, then `hues` its colours.
   */
  afterglow: { on: 'canvas', blend: 'lifts', vertices: 'corner', textures: ['picture', 'grainMap'], numbers: DUSK_NUMBERS },
  /** `home` is how much of the light gets past the blades into the air, and `curtain` the burning clouds. */
  sundown: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture', 'home', 'curtain', 'grainMap', 'scene', 'air', 'front'], numbers: { ...DUSK_NUMBERS, gears: 2, lights: { rows: MOST_LIGHTS }, hues: { rows: MOST_LIGHTS } } },
  arms: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'arm', textures: ['picture', 'home', 'grainMap', 'front'], numbers: { origin: 2, since: 1, lights: { rows: MOST_LIGHTS }, hues: { rows: MOST_LIGHTS } } },
  /** Of these `picture` holds the strokes of the brush. */
  gates: { ...DUEL, vertices: 'corner', instances: 'gate', textures: ['picture', 'grainMap'] },
  wakes: { ...DUEL, vertices: 'ribbon', textures: ['picture', 'grainMap'] },
  billows: { ...DUEL, vertices: 'corner', instances: 'billow', textures: ['picture', 'grainMap'] },
  /** `blast` is how long ago the two great weapons struck. */
  rolling: { ...DUEL, vertices: 'corner', textures: ['picture', 'grainMap'], numbers: { ...DUEL.numbers, area: 4, blast: 1 } },
  exchanges: { ...DUEL, vertices: 'corner', instances: 'exchange', textures: ['picture'] },
  /** What would be shorter than `least` pixels is left out. */
  ranks: { ...DUEL, vertices: 'corner', instances: 'rank', textures: ['picture', 'grainMap'], numbers: { ...DUEL.numbers, least: 1 } },
  /** `blows` is how far the sand has still to go and `speed` how fast, `blast` how far the ring of dust has come. */
  hanging: { ...DUEL, vertices: 'corner', instances: 'seed', textures: ['picture', 'grainMap'], numbers: { ...DUEL.numbers, blows: 1, speed: 1, blast: 1 } },
  /** Where edge meets edge, along which line and how hard, then how long ago that was, for how many seconds they slide along each other and how far, and in which way they strike, as a place in CLASH_KINDS. */
  strike: { on: 'canvas', blend: 'over', vertices: 'corner', textures: ['picture'], numbers: { origin: 2, strike: 4, goes: 4, kind: 1 } },
  scatter: { on: 'canvas', blend: 'over', vertices: 'corner', instances: 'seed', textures: [], numbers: { origin: 2, strike: 4, goes: 4, kind: 1 } },
} as const satisfies Readonly<Record<string, Layout>>;

/** Every way of drawing. A device makes most of them at once. The rest it makes when they are first asked for, since many a reader never comes to a wonder. */
export const PIPELINES = { ...PAINTED, ...ON_DEMAND };
export type AtOnce = keyof typeof PAINTED;
export type OnDemand = keyof typeof ON_DEMAND;
export type Pipeline = AtOnce | OnDemand;
export const AT_ONCE = Object.keys(PAINTED) as readonly AtOnce[];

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
