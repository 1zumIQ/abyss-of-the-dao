export type Triple = readonly [east: number, south: number, up: number];
type Colour = readonly [red: number, green: number, blue: number];

/** A billow of dust or snow. Lengths are pixels of the canvas on which the film was planned, and times seconds. */
export type Billow = Readonly<{
  born: number;
  lives: number;
  at: Triple;
  /** How fast it sets out, how fast it moves in the end, and in what time the one turns into the other. */
  push: Triple;
  drift: Triple;
  held: number;
  /** Its radius at first and when it has burst open, and in what time it does. It goes on growing slowly after that. */
  size: readonly [from: number, to: number, within: number];
  /** How much longer than that it is along each axis. */
  stretch: Triple;
  /** By how much it turns over, in radians. */
  rolls: number;
  /** How well its middle hides what lies behind it: 1 lets a third of that through, and 2 a seventh. */
  thick: number;
  /** How deep its lobes are, and how soft its edge is at first. `wet` is how much of it is of the other kind (`tones`). */
  uneven: number;
  soft: number;
  /** How far it is torn into streaks from the beginning. In the end every one is. */
  wisp: number;
  wet: number;
  /** From 0 to 1, for all in which billows differ. */
  luck: number;
}>;
/** How they look in the shade, between and in the light. */
type Tones = readonly [shade: Colour, between: Colour, light: Colour];
/** All billows of a film, as a program of its wonder writes them down (`clouds.json`). */
export type Plan = Readonly<{
  frames: number;
  size: readonly [width: number, height: number];
  /** Where the canvas begins on the film, and how many pixels of that one of its own takes. */
  corner: readonly [left: number, top: number];
  fine: number;
  /** So much of a step to the south, and of one upwards, shows on the picture. */
  tilt: readonly [south: number, up: number];
  /** `lines.f16` tells ground lines as shares of so many pixels of the canvas. */
  lines: number;
  /** In how many layers they lie one behind the other, and the ground lines of the farthest and the nearest. */
  deep: readonly [layers: number, farthest: number, nearest: number];
  /** The way to the light. */
  sun: Triple;
  /** How large the forms are by which their light goes: twice as large for clouds that are twice as large. */
  forms: number;
  /** Where they touch the body they get thin, so far before it, so that no line shows where they meet. */
  near: number;
  /** From how much light on they are no longer in the deepest shade, and from how much on they are brightest. */
  light: readonly [darkest: number, lightest: number];
  tones: Readonly<{ dry: Tones; wet: Tones }>;
  /** Of what colour their shadow on the ground is. */
  shadow: Colour;
  /** So much of the body may be behind them at most. */
  hides: number;
  billows: readonly Billow[];
}>;
