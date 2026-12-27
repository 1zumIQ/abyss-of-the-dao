/** Something that burns. Lengths are map units (亿里): x runs to the right, y up and z towards the viewer. */
export type Bed = Readonly<{
  at: Triple;
  /** Round the line of sight, in radians. */
  turn: number;
  /** Half its size along each axis, and how wide its patches are. */
  half: Triple;
  grain: number;
  /** How fast it throws its gas, in a second, and how quickly gas takes on that speed. */
  throws: Triple;
  hold: number;
  fuel: number;
  heat: number;
  /** How unlike its patches are, and how quickly they flare up and die down. */
  uneven: number;
  changes: number;
}>;
export type Triple = readonly [x: number, y: number, z: number];

/** A fire that is worked out in three dimensions and seen from the front. */
export type Fire = Readonly<{
  size: Triple;
  /** Whether it comes round again to the right, so that several of it can burn side by side. */
  round: boolean;
  /** The part that is shown, from left and bottom to right and top, and its pixels. */
  view: readonly [left: number, bottom: number, right: number, top: number];
  picture: readonly [width: number, height: number];
  /** The middle of the socket in which it burns, by which `flames.py` lays it on the skull. */
  socket?: readonly [x: number, y: number];
  /** Each a picture of its own, from this depth to that. The first is what lies in front. */
  layers: readonly (readonly [back: number, front: number])[];
  frames: number;
  seed: number;
  /** How often the pressure is gone over in a step. */
  rounds: number;
  /** Its speed, and how quickly it takes the gas along. */
  wind: Readonly<{ speed: Triple; hold: number }>;
  /** Where none blows: under this line, from left and bottom to right and top, and behind this depth. */
  lee?: readonly [left: number, bottom: number, right: number, top: number];
  lull: number;
  /** How fast heat rises, how fast it is lost, how much faster while it is great, and how fast fuel is used up. */
  lift: number;
  cools: number;
  coolsHot: number;
  burns: number;
  /** The restlessness of the air: how strong, how wide its whirls, how fast they rise, and how much is left in the wind. */
  stir: Readonly<{ strength: number; wide: number; rises: number; inWind: number }>;
  /** How unlike the fuel is from thread to thread. */
  threads: number;
  /** How much of the speed around it each cell takes on. What is finer than two cells would only be fuzz. */
  smooths: number;
  /** It glows where there is so much fuel, and so far around that. The thick of it adds a little. */
  sheet: number;
  sheetWide: number;
  core: number;
  /** The heat at which it begins to glow and that at which it does in full. */
  dark: number;
  fades: number;
  glow: number;
  /** How much it hides what lies behind. */
  cover: number;
  beds: readonly Bed[];
}>;

/** Cells a map unit, pictures a second, and steps in one. */
export const [FINE, PACE, STEPS] = [2, 20, 3];
/** The most beds that a fire may have. The shader is told, for it has to keep room for them. */
export const MOST_BEDS = 20;
