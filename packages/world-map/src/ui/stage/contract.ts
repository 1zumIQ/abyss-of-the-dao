import type { Point } from '@daoyuan/world-map/atlas';
import type { EncounterId } from '../art/encounters';
import type { Lettering } from '../render/lettering';
import type { Sign } from '../render/look';
import type { Size } from './labels';
import type { Course, Overlays } from './overlays';

/** What the page knows of the locations: how many live at each, and which are chosen. */
export type Choice = Readonly<{ people: ReadonlyMap<string, number>; chosen: ReadonlySet<string> }>;

/** The layout the stage comes to rest in: its size, what lies over it, and the labels of the names. */
export type Layout = Readonly<{ size: Size; overlays: Overlays; labels: ReadonlyMap<string, Size>; course: Course | null }>;

/** What the page asks of the map. Points and distances are in CSS pixels on the stage, from its north-west corner. */
export type Orders = Readonly<{
  arrange(layout: Layout): void;
  letter(lettering: Lettering): void;
  /** Hears who lives where and what is chosen, whenever that changes. */
  heed(choice: Choice): void;
  /** Flies to a location, or to the whole mortal world. */
  visit(id: string | null): void;
  /** Stays where the view is, on no location. */
  release(): void;
  ascend(): void;
  /** Only a single pointer drags. Pinch centres and keys also pan. */
  pan(x: number, y: number, drag?: 'start' | 'move'): void;
  glide(x: number, y: number): void;
  /** Zooms about a point, or about the middle: at once for a pinch, eased for a wheel or a button. */
  zoom(factor: number, about?: Point, eased?: boolean): void;
  /** Zooms at once to a nearness between 0 and 1. */
  approach(nearness: number): void;
  /** A hand held down can disturb the market or the dunes without pointing at a place. */
  hover(at: Point | null, held?: boolean): void;
  /** Points at a location that the reader has come to in another way, or lets go of what was pointed at. The mouse does not point until it moves again. */
  point(id: string | null): void;
  /** The map decides whether a second click belongs to the picture or zooms. A finger needs more room than the mouse. */
  press(at: Point, finger: boolean, clicks?: number): void;
}>;

/** Where the button of a location belongs while the map rests: on its mark or its land's name, with the middle of its name so far beside. */
export type Spot = Readonly<Pick<Sign, 'x' | 'y' | 'offset' | 'named' | 'present'>>;

/** What the map tells the page. */
export type Reports = Readonly<{
  /** There is something to see. */
  onReady(): void;
  /** Whether nothing moves by itself: the reader asked for it, or no graphics card paints it. */
  onStill(still: boolean): void;
  /** There are no graphics here, neither at the beginning nor any more. */
  onBare(): void;
  /** What the reader sees, or will once a flight ends: how near, from 0 to 1, whether it is the immortal realm, and whether the chosen place's land is out of sight. */
  onSight(sight: Readonly<{ nearness: number; immortal: boolean; away: boolean }>): void;
  /** Where every mark and name lies. */
  onSpots(spots: ReadonlyMap<string, Spot>): void;
  /** Whether a click where the mouse rests would choose something, or let go of what is chosen by its mark or name. */
  onOpen(open: boolean): void;
  /** What was pressed: a location, by its mark or name or only where it is painted, or ground that stands for nothing. */
  onPress(id: string | null, bySign: boolean): void;
  /** A wonder was woken whose land will never be again as it was. */
  onChanged(id: EncounterId): void;
}>;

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

/** What the map begins with. `changed` are the wonders whose land the reader has seen change. */
export type Beginning = Readonly<{ canvas: HTMLCanvasElement | OffscreenCanvas; ratio: number; still: boolean; changed: readonly EncounterId[] }>;
