import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Patch } from '../life/living';

/**
 * What the map asks of a graphics API. Everything that decides what a frame shows is written against this
 * and knows no API; `webgl/` answers it with WebGL 2. Another API is another folder beside it, with its own
 * shaders for every `Pipeline` and the numbers of `contract.ts`.
 *
 * Positions on a target are in its pixels from the south-west corner, and colours are premultiplied.
 */
export type Device = Readonly<{
  /** The driver took the graphics away, and nothing can be drawn until `begin` is called anew. */
  readonly lost: boolean;
  /** Sizes the canvas, and every target with it. */
  resize(width: number, height: number): void;
  /** Whether pipelines can draw. Where the driver compiles in the background, asking never waits for it. */
  ready(...pipelines: readonly Pipeline[]): boolean;
  texture(source: ImageBitmap | Pixels, options?: Readonly<{ grey?: boolean; repeats?: boolean }>): Texture;
  target(scale: number, planes: readonly Plane[]): Target;
  /** Strips of triangles over so many numbers a vertex. With `instances` the mesh is drawn once for each of them. */
  mesh(vertices: Attributes, instances?: Attributes): Mesh;
  pass(pass: Pass, paint: (draw: Draw) => void): void;
}>;

/** Opens a graphics API on a canvas. Calls `begin` with a device, and again with a new one after the driver took the last away; never where the API is missing. */
export type Graphics = (canvas: HTMLCanvasElement, life: Lifetime, begin: (device: Device, life: Lifetime) => void) => void;

/** Every way of drawing, by what it draws. */
export type Pipeline =
  | 'tile' | 'window' | 'picture' | 'beacon' | 'haze' | 'scene'
  | 'piece' | 'pieceMaps' | 'pieceOutline' | 'wheel'
  | Exclude<Patch['look'], 'twinkle'> | 'dial' | 'meteor' | 'glare' | 'soul'
  | 'trail' | 'vein' | 'air' | 'halo' | 'sword' | 'furnace' | 'fire' | 'star' | 'bolt'
  | 'spark' | 'sheet' | 'bird';

/** Colours by rows, four bytes each. */
export type Pixels = Readonly<{ width: number; height: number; data: Uint8Array }>;
export type Texture = Readonly<{ release(): void }>;
/** Lives as long as its device. */
export type Mesh = Readonly<{ kind: 'mesh' }>;

/** Numbers that follow each other attribute by attribute; without `data` every draw brings its own. */
export type Attributes = Readonly<{ sizes: readonly number[]; data?: Float32Array }>;

/** One picture of a target: `fine` has more than eight bits a channel where the device can, and `levels` makes coarser ones of it after each pass. */
export type Plane = Readonly<{ format: 'colour' | 'grey' | 'fine'; levels?: boolean }>;
/** Pictures that a pass paints and later ones read, so many times the size of the canvas. */
export type Target = Readonly<{ textures: readonly Texture[] }>;

export type Pass = Readonly<{
  /** The canvas, where there is none. */
  target?: Target;
  /** How paint meets what is there: `over` it, `mixed` by an alpha that is not multiplied in yet, the `brightest` of both, or in its place. */
  blend: 'over' | 'mixed' | 'brightest' | 'replace';
  /** What each picture of the target holds before; without it the last pass shows through. */
  clear?: readonly (readonly [red: number, green: number, blue: number, alpha: number])[];
}>;

/** Draws a mesh, or nothing while its pipeline is not ready. */
export type Draw = (call: Readonly<{
  pipeline: Pipeline;
  mesh: Mesh;
  /** The numbers the mesh was made without. */
  stream?: Float32Array;
  /** How many of a mesh's instances to draw; all of them unless told. */
  count?: number;
  /** All that the pipeline reads, by the names its shaders give; what it does not read is passed over. */
  uniforms: Readonly<Record<string, number | readonly number[] | Float32Array>>;
  textures?: Readonly<Record<string, Texture>>;
}>) => void;
