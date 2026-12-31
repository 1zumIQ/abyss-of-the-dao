import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { GraphicsInfo } from '../details/contract';
import type { Keeping } from '../art/index';
import { TARGETS, type Pipeline, type PlaneName, type RowName, type TargetName } from './pipelines';

/**
 * What the map asks of a graphics API. Everything that decides what a frame shows is written against this and knows no API;
 * `webgpu/` and `webgl/` answer it, both from the tables of `pipelines.ts` and with the shaders of `shaders/`.
 *
 * Positions on a target are in pixels of the canvas from its south-west corner, and colours are premultiplied.
 */
export type Device = Readonly<{
  /** The driver took the graphics away, and nothing can be drawn until `begin` is called anew. */
  readonly lost: boolean;
  /** Query the active driver only when the reader opens the details. */
  describe(): GraphicsInfo;
  /** There is no graphics card, so the processor paints every pixel, far too slowly for a picture that moves. */
  readonly software: boolean;
  /** So many bytes apart the numbers of two draws have to begin. */
  alignment: number;
  /** What the passes paint for later ones. They live as long as the device, whatever the size of the canvas. */
  planes: Readonly<Record<PlaneName, Texture>>;
  /** Sizes the canvas, and all that it is painted from: with that share of its pixels along each side while it rests, and while it moves. */
  resize(width: number, height: number, shares: Shares): void;
  /** Gives back all that the painting is made on, until it is sized again. The canvas goes on showing the last frame. */
  strip(): void;
  /** Whether pictures can be taken and pipelines can draw. What does either is made in the background, so asking never waits, and what is asked for the first time is made then. */
  ready(...pipelines: readonly Pipeline[]): boolean;
  /** Whether it is in vain to wait until they are ready. The driver has refused one, which is for good, or shaders that are drawn with on demand could not be loaded. Those are asked for anew after a while. */
  missing(...pipelines: readonly Pipeline[]): boolean;
  /** Takes a picture step by step, each of which leaves a frame room for all else. Of `pairs` only red and green count, and they are never read any coarser. */
  texture(source: ImageBitmap | Pixels, keeping?: Keeping | 'pairs'): Loading;
  /** Makes a texture for the pictures of a film, which is empty until the first of them. */
  screen(width: number, height: number): Screen;
  /** Bytes that a pixel takes in each way of keeping it. */
  bytes: Readonly<Record<Keeping, number>>;
  /** Strips of triangles. With `instances` the mesh is drawn once for each of them. */
  mesh(vertices: Rows, instances?: Rows): Mesh;
  /** Draws a recorded frame, but for the draws whose pipelines are not ready. */
  submit(recording: Recording): void;
}>;

/**
 * Opens a graphics API on a canvas. Calls `begin` with a device, and again with a new one after the driver took the last
 * away, or once without any where there is no such API. A canvas serves one life only.
 */
export type Graphics = (canvas: HTMLCanvasElement | OffscreenCanvas, life: Lifetime, begin: (device: Device | undefined, life: Lifetime) => void) => void;

/** Colours by rows, four bytes each, or one in a grey picture. */
export type Pixels = Readonly<{ width: number; height: number; data: Uint8Array }>;
export type Texture = Readonly<{ release(): void }>;
/**
 * A texture that shows one picture of a film after another, whole or halved to its size. The decoder has left it on the graphics card, and there it stays:
 * as a bitmap it would pass through the processor in Safari, which takes longer than the picture shows. No coarser levels are made of it.
 */
export type Screen = Texture & Readonly<{ show(picture: VideoFrame): void }>;
/** A texture on its way to the graphics card. */
export type Loading = Generator<undefined, Texture, undefined>;
/** Takes something that is made in steps at once, where it is small or nothing shows yet. */
export function atOnce<Made>(steps: Generator<undefined, Made, undefined>): Made {
  for (;;) {
    const { done, value } = steps.next();
    if (done) return value;
  }
}

/** Levels down to a single pixel. */
export const levelsOf = (width: number, height: number) => Math.floor(Math.log2(Math.max(width, height))) + 1;

/** Rows of a picture that go to the graphics card in one step. */
export const STRIP = 256;
/** Lives as long as its device. */
export type Mesh = Readonly<{ kind: 'mesh' }>;
/** Immutable rows can be shared by meshes. Without `data` every draw brings its own. */
export type Rows = Readonly<{ row: RowName; data?: Float32Array }>;

/** A plane has one stable handle per device. Its backing texture belongs to the current canvas size. */
export function createPlanes(): Device['planes'] {
  return Object.fromEntries(Object.values(TARGETS).flatMap(({ planes }) => Object.keys(planes).map((plane) => [plane, { release() {} }]))) as Device['planes'];
}

/** One of each target. */
export const createTargets = <Target>(make: (name: TargetName) => Target) => Object.fromEntries((Object.keys(TARGETS) as TargetName[]).map((name) => [name, make(name)])) as Record<TargetName, Target>;

/**
 * Tells of each frame on an easel whether the mist has to be gathered in it. That is so soft and heaves so slowly that every second frame is enough while the view is `steady`.
 */
export function createMistTurns() {
  let frames = 0;
  return (steady: boolean) => {
    frames = steady ? frames + 1 : 0;
    return frames % 2 === 0;
  };
}

/** The same immutable rows may serve as vertices of one mesh and instances of another.
 * Share their upload on this device without holding onto the CPU copy. */
export function staticBuffers<Buffer>(upload: (data: Float32Array) => Buffer) {
  const buffers = new WeakMap<Float32Array, Buffer>();
  return (data: Float32Array) => {
    const held = buffers.get(data);
    if (held) return held;
    const buffer = upload(data);
    buffers.set(data, buffer);
    return buffer;
  };
}

/** Shares of the canvas's pixels, from 0 to 1. */
export type Shares = Readonly<Record<'resting' | 'moving', number>>;
/** How many pixels a side has that is so many times as long as one of the canvas. */
export const sideOf = (pixels: number, share: number) => Math.ceil(pixels * share);

/** A frame as numbers: all that its draws read lies in one list and all that they bring for their meshes in another, so that each goes to the graphics card in one piece. */
export type Recording = Readonly<{
  /** The numbers of the frame come first. */
  numbers: Float32Array;
  /** The areas come first. */
  streams: Float32Array;
  /** The squares in which something moves over what rests, now or in the last frame: so many rows of `area`. */
  areas: number;
  /** For which of the shares it is recorded. */
  pace: keyof Shares;
  /** How much of the canvas shows, as shares of its sides from its south-east corner. Nothing is painted beyond. */
  seen: readonly [across: number, up: number];
  /** Whether the view and all that rests in it are as they were in the last frame, so that only time has gone by. */
  steady: boolean;
  /** Whether a reader watches something they have woken, which moves with every frame. */
  watched: boolean;
  passes: readonly RecordedPass[];
}>;
/** A part of the streams. */
export type Stream = Readonly<{ from: number; length: number }>;
export type RecordedPass = Readonly<{
  on: TargetName;
  /** What rests, all of it drawn `through` the areas in which it has to be painted, and what is drawn over it. */
  rests: readonly RecordedDraw[];
  through: Stream;
  moves: readonly RecordedDraw[];
  /** Whether what rests is as it was in the last frame. Then the target keeps what it shows but for the areas, and all of it where there are none. */
  resting: boolean;
}>;
export type RecordedDraw = Readonly<{
  pipeline: Pipeline;
  mesh: Mesh;
  /** In the order in which the pipeline names them. */
  textures: readonly Texture[];
  /** Where its own numbers begin. */
  numbers: number;
  stream?: Stream;
  /** How many of a mesh's instances to draw; all of them unless told. */
  count?: number;
}>;
