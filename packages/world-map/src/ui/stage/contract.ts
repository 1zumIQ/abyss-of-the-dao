import type { Point } from '@daoyuan/world-map/atlas';
import * as z from 'zod/mini';
import { ENCOUNTER_IDS, TARGET_IDS } from '../art/encounters';
import { STAYS, type Stay } from '../life/stay';
import { bitmap } from '../render/bitmap';

const number = z.number();
const flag = z.boolean();
const id = z.string();
const location = z.nullable(id);
const encounter = z.enum(ENCOUNTER_IDS);
const point = z.readonly(z.tuple([number, number])) satisfies z.ZodMiniType<Point>;
const position = { x: number, y: number };
const dimensions = { width: number, height: number };
const size = z.object(dimensions);
const box = z.object({ ...position, ...dimensions });
const fallbackWoken = z.readonly(z.array(z.enum(TARGET_IDS)));

/** A map worker owns the transferred canvas. The same map can run directly on an HTML canvas. */
export const beginning = z.object({
  canvas: z.custom<OffscreenCanvas>((value) => value instanceof OffscreenCanvas),
  still: flag,
});
export type WorkerBeginning = Readonly<z.output<typeof beginning>>;
export type Beginning = Omit<WorkerBeginning, 'canvas'> & Readonly<{
  canvas: HTMLCanvasElement | WorkerBeginning['canvas'];
  fallbackWoken?: z.output<typeof fallbackWoken>;
  /** How the reader stood with the login on the map that this one goes on from. */
  stay?: Stay;
}>;

/** Layout at rest, with `ratio` pixels of the canvas to a CSS pixel, and the page's progress through a resize from the previous layout. */
const layout = z.object({
  size, ratio: number, labels: z.readonly(z.map(id, size)),
  /** What lies over it. `chart` is whether the star chart or details cover it. */
  overlays: z.object({ mini: flag, tools: z.readonly(z.array(box)), tale: z.nullable(box), chart: flag }),
  course: z.nullable(z.object({ from: size, begun: number, milliseconds: number, shares: z.readonly(z.array(number)) })),
});
const choice = z.object({ people: z.readonly(z.map(id, number)), chosen: z.readonly(z.set(id)) });
const lettering = z.object({
  sheet: bitmap,
  ratio: number, cells: z.readonly(z.map(id, z.object({ ...position, room: number }))),
});
/**
 * All that the login says in one of the reader's languages: the texts, and a sheet on which the page has written those that the login cannot draw by itself. Its red channel tells what the letters cover, and a cell
 * where a text lies on it, in pixels from its north-west corner.
 */
const legend = z.object({ sheet: bitmap, lines: z.readonly(z.map(id, id)), cells: z.readonly(z.map(id, box)) });
const spot = z.object({ ...position, offset: number, named: flag, present: flag });
export type Layout = Readonly<z.output<typeof layout>>;
export type Choice = Readonly<z.output<typeof choice>>;
export type Lettering = Readonly<z.output<typeof lettering>>;
export type Legend = Readonly<z.output<typeof legend>>;
export type Spot = Readonly<z.output<typeof spot>>;

/** Calls are sent as [method, ...arguments]. Select the argument schema once by name, even for frequent pointer events. */
type Arguments = Readonly<Record<string, z.ZodMiniType<unknown[]>>>;
type Methods<Of extends Arguments> = { readonly [Name in keyof Of]: (...values: z.output<Of[Name]>) => void };

function receiver<Of extends Arguments>(args: Of) {
  const method = z.keyof(z.object(args));
  return (to: Methods<Of>, message: unknown) => {
    if (!Array.isArray(message)) throw new TypeError('Expected a map call');
    const name = method.parse(message[0]);
    to[name](...args[name].parse(message.slice(1)));
  };
}

/** What the page asks of the map. Points and distances are in CSS pixels from the stage's north-west corner. */
const orders = {
  inspect: z.tuple([z.custom<MessagePort>((value) => value instanceof MessagePort)]),
  arrange: z.tuple([layout]),
  letter: z.tuple([lettering]),
  legend: z.tuple([legend]),
  heed: z.tuple([choice]),
  visit: z.tuple([location]),
  /** Goes to where an encounter can be met. */
  seek: z.tuple([encounter]),
  release: z.tuple([]),
  ascend: z.tuple([]),
  pan: z.tuple([number, number, z.optional(z.enum(['start', 'move']))]),
  glide: z.tuple([number, number]),
  zoom: z.tuple([number, z.optional(point), z.optional(flag)]),
  approach: z.tuple([number]),
  hover: z.tuple([z.nullable(point), z.optional(flag)]),
  point: z.tuple([location]),
  press: z.tuple([point, flag, z.optional(number)]),
  /** Touches the rift with a key, while the reader is held to it. */
  touch: z.tuple([]),
  /** Shows the way to the rift from a point of the stage. */
  beckon: z.tuple([point]),
  /** There are no graphics any more, so the rift is out of reach. */
  strand: z.tuple([]),
  /** A finger or the mouse goes down alone, and later lifts off again or is lost: to a second finger, to another window or beyond the edge of the picture. */
  grasp: z.tuple([point, flag]),
  loosen: z.tuple([flag]),
  /** The page has been out of sight for a while. */
  doze: z.tuple([]),
};
export type Orders = Methods<typeof orders>;
export const receiveOrder = receiver(orders);

/** What the map tells the page. A press can mean a location, its sign or empty ground. */
const reports = {
  onReady: z.tuple([]),
  onStill: z.tuple([flag]),
  onBare: z.tuple([fallbackWoken]),
  /** `rift` is whether that is in sight and near enough to be touched. */
  onSight: z.tuple([z.object({ nearness: number, immortal: flag, away: flag, rift: flag })]),
  onSpots: z.tuple([z.readonly(z.map(id, spot))]),
  onOpen: z.tuple([flag]),
  onPress: z.tuple([location, flag]),
  onStay: z.tuple([z.enum(STAYS)]),
  /** Whether a shot has the camera or a scene covers the map, over which the page then lays nothing. */
  onShowing: z.tuple([flag]),
  /** An encounter was found for the first time on this map. */
  onFind: z.tuple([encounter]),
};
export type Reports = Methods<typeof reports>;
export const receiveReport = receiver(reports);

/** The calls of an interface as messages, for the two sides may live on different threads. */
export type Call<Of> = { [Name in keyof Of]: Of[Name] extends (...values: infer Values) => void ? readonly [name: Name, ...values: Values] : never }[keyof Of];
/** Makes a call that came as a message. */
export function carryOut<Of extends object>(to: Of, [name, ...values]: Call<Of>): void {
  (to[name as keyof Of] as (...values: readonly unknown[]) => void)(...values);
}
/** Gives an interface whose calls go out as messages. */
export const sending = <Of extends object>(send: (call: Call<Of>) => void): Of => new Proxy({} as Of, {
  get: (_, name) => (...values: readonly unknown[]) => { send([name, ...values] as unknown as Call<Of>); },
});
