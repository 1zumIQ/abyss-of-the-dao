import type { Point } from '@daoyuan/world-map/atlas';
import * as z from 'zod/mini';
import { TARGET_IDS } from '../art/encounters';
import { bitmap } from '../render/bitmap';

const number = z.number();
const flag = z.boolean();
const id = z.string();
const location = z.nullable(id);
const point = z.readonly(z.tuple([number, number])) satisfies z.ZodMiniType<Point>;
const position = { x: number, y: number };
const dimensions = { width: number, height: number };
const size = z.object(dimensions);
const box = z.object({ ...position, ...dimensions });
const fallbackWoken = z.readonly(z.array(z.enum(TARGET_IDS)));

/** A map worker owns the transferred canvas. The same map can run directly on an HTML canvas. */
export const beginning = z.object({
  canvas: z.custom<OffscreenCanvas>((value) => value instanceof OffscreenCanvas),
  ratio: number, still: flag,
});
export type WorkerBeginning = Readonly<z.output<typeof beginning>>;
export type Beginning = Omit<WorkerBeginning, 'canvas'> & Readonly<{
  canvas: HTMLCanvasElement | WorkerBeginning['canvas'];
  fallbackWoken?: z.output<typeof fallbackWoken>;
}>;

/** Layout at rest, and the page's progress through a resize from the previous layout. */
const layout = z.object({
  size, labels: z.readonly(z.map(id, size)),
  overlays: z.object({ mini: flag, tools: z.readonly(z.array(box)), tale: z.nullable(box) }),
  course: z.nullable(z.object({ from: size, begun: number, milliseconds: number, shares: z.readonly(z.array(number)) })),
});
const choice = z.object({ people: z.readonly(z.map(id, number)), chosen: z.readonly(z.set(id)) });
const lettering = z.object({
  sheet: bitmap,
  ratio: number, cells: z.readonly(z.map(id, z.object({ ...position, room: number }))),
});
const spot = z.object({ ...position, offset: number, named: flag, present: flag });
export type Layout = Readonly<z.output<typeof layout>>;
export type Choice = Readonly<z.output<typeof choice>>;
export type Lettering = Readonly<z.output<typeof lettering>>;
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
  arrange: z.tuple([layout]),
  letter: z.tuple([lettering]),
  heed: z.tuple([choice]),
  visit: z.tuple([location]),
  release: z.tuple([]),
  ascend: z.tuple([]),
  pan: z.tuple([number, number, z.optional(z.enum(['start', 'move']))]),
  glide: z.tuple([number, number]),
  zoom: z.tuple([number, z.optional(point), z.optional(flag)]),
  approach: z.tuple([number]),
  hover: z.tuple([z.nullable(point), z.optional(flag)]),
  point: z.tuple([location]),
  press: z.tuple([point, flag, z.optional(number)]),
};
export type Orders = Methods<typeof orders>;
export const receiveOrder = receiver(orders);

/** What the map tells the page. A press can mean a location, its sign or empty ground. */
const reports = {
  onReady: z.tuple([]),
  onStill: z.tuple([flag]),
  onBare: z.tuple([fallbackWoken]),
  onSight: z.tuple([z.object({ nearness: number, immortal: flag, away: flag })]),
  onSpots: z.tuple([z.readonly(z.map(id, spot))]),
  onOpen: z.tuple([flag]),
  onPress: z.tuple([location, flag]),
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
