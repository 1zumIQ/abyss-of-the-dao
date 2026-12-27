export type Triple = readonly [east: number, south: number, up: number];

/** A billow of dust. Lengths are pixels of the canvas and times seconds. */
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
  /** How deep its lobes are, and how soft its edge is at first. `wet` is how much of it is spray. */
  uneven: number;
  soft: number;
  /** How far it is torn into streaks from the beginning. In the end every one is. */
  wisp: number;
  wet: number;
  /** From 0 to 1, for all in which billows differ. */
  luck: number;
}>;
/** The dust of a film, as `dust.py` writes it down. */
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
  billows: readonly Billow[];
}>;
