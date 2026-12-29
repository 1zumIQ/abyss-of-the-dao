import { CELL_HEIGHT, type Legend, type Said } from '../art/legend';
import { isDrawn, setLine } from '../art/login-type';
import { ANSWER, clearedAt, createBars, FOUND, foundAt, HEART, LOGIN_TIME, panelAt, REACH, ROW, stageAt, titleAt, travelled } from '../life/login';
import { mix, smooth } from '../math';
import { atOnce, type Device, type Texture } from './device';
import type { Encounter } from './encounter';
import type { Look } from './look';
import { QUAD, WHOLE } from './meshes';
import type { Draw } from './recorder';

const { senses, language, folds, ends } = LOGIN_TIME;
/** In the order in which they are found. */
const SENSES = ['touch', 'sight', 'hearing', 'taste', 'smell'] as const satisfies readonly Said[];
/** What the login says in its own language, whatever the reader's is. The senses are in the order in which they are found. */
export const SPOKEN = { title: 'Link Start', senses: ['Touch', 'Sight', 'Hearing', 'Taste', 'Smell'], agreed: 'OK', language: 'Language', login: 'Log in', bound: 'Destination' } as const;
/** The air between two of its letters and between its words, and how far the gap between these lies from its middle, in heights of a capital. */
const [AIR, WORDS] = [.365, .8] as const;
const GAP = (() => {
  const [whole, first] = [setLine(SPOKEN.title, AIR, WORDS), setLine(SPOKEN.title.split(' ')[0], AIR)];
  return (first.long + whole.letters[4].at - whole.long) / 2;
})();

type Ink = readonly [red: number, green: number, blue: number];
const [NAVY, WIRE, DEEP, CLOUD, WHITE, GREEN]: readonly Ink[] = [[.039, .176, .42], [.28, .58, .88], [.043, .34, .66], [.72, .87, .98], [1, 1, 1], [.047, .502, .25]];
/** The colour of a plate and that of its rim. */
const PLATE = {
  panel: [.055, .376, .71, .039, .275, .533], tab: [.09, .51, .808, .055, .40, .67], shared: [.043, .27, .647, .039, .235, .56], open: [.09, .47, .79, .09, .47, .79],
  pale: [.90, .955, .99, .74, .87, .96], mint: [.863, 1, .914, .56, .86, .68], border: [.318, .6, .882, .318, .6, .882], cloud: [.36, .60, .85, .36, .60, .85],
} as const satisfies Readonly<Record<string, readonly number[]>>;
/** How high a line of the page's signs is that look as large as the drawn face with capitals of 1. */
const SIGN = 1.4 * CELL_HEIGHT;
/** A strip that no letter leaves. */
const OPEN = [0, 9] as const;
/** How much of a line lies west of the place where it is written. */
const SHIFT = { left: 0, middle: .5, right: 1 } as const;
/** How long each kind of thing that comes later is tried out, and a place that lies beyond the corners of every screen. */
const [TRIED, BEYOND] = [.05, 9] as const;

/** What the first frames of it are drawn with, and then the rest. */
export const LOGIN_FIRST = ['loginVoid', 'loginLetters'] as const;
export const LOGIN_PIPELINES = ['loginBars', 'loginDiscs', 'loginPlates', 'legend'] as const;
/** From this second on it needs all of them. Until then the first ones will do, and the title can stand a little longer. */
export const LOGIN_READY_BY = .4;

/**
 * Draws the login over the whole canvas, from the title at the end of the rift until all of it has folded into one level line. Nothing of it was ever painted: bars, rings, plates and letters are worked out for every
 * frame from the seconds since the title stands and the shape of the canvas.
 */
export function createLoginPicture({ mesh, quad, surroundings, device }: Pick<Parameters<Encounter['mount']>[0], 'mesh' | 'quad' | 'surroundings'> & Readonly<{ device: Pick<Device, 'texture'> }>) {
  const corners = { row: 'corner', data: QUAD } as const;
  const [whole, bars, discs, plates, letters] = [
    mesh({ row: 'corner', data: WHOLE }), mesh(corners, { row: 'bar', data: createBars() }), mesh(corners, { row: 'disc' }), mesh(corners, { row: 'plate' }), mesh(corners, { row: 'letter' }),
  ];
  const { grainMap } = surroundings;
  let sheet: Readonly<{ legend: Legend; texture: Texture; width: number; height: number }> | undefined;

  /** The sheet of the page's own letters, on this device. */
  function sheetOf(legend: Legend) {
    if (!legend.sheet) return undefined;
    if (sheet?.legend !== legend) {
      sheet?.texture.release();
      sheet = { legend, texture: atOnce(device.texture(legend.sheet)), width: legend.sheet.width, height: legend.sheet.height };
    }
    return sheet;
  }

  /** A moment of it: what has to be known to draw any part. `squash` is how high all of it still stands. */
  type Scene = Readonly<{ draw: Draw; since: number; wide: number; high: number; squash: number; legend: Legend | undefined }>;
  type Setting = Readonly<{ opacity?: number; weight?: number; air?: number; words?: number; window?: readonly [middle: number, half: number]; from?: keyof typeof SHIFT }>;
  type Spot = readonly [x: number, y: number, high: number];

  /** How long a text is in the drawn face with capitals so high. */
  const longOf = (text: string, high: number, air = .32) => setLine(text, air).long * high;
  /** Writes with the drawn face. `y` is the middle of its capitals and `high` their height. */
  function write({ draw, squash }: Scene, text: string, [x, y, high]: Spot, ink: Ink, { opacity = 1, weight = .075, air = .32, words, window = OPEN, from = 'middle' }: Setting = {}) {
    if (opacity <= 0) return;
    const line = setLine(text, air, words);
    const left = x - line.long * high * SHIFT[from];
    const stream = Float32Array.from(line.letters.flatMap(({ letter, at }) => [left + at * high, y - high / 2, high, letter, ...ink, opacity]));
    draw({ pipeline: 'loginLetters', mesh: letters, stream, numbers: { weight, window, squash }, textures: {} });
  }
  /** Says something in the reader's language: in the drawn face where that has the letters, or as the page has written it, in signs that look as large. */
  function say(scene: Scene, said: Said, spot: Spot, ink: Ink, setting: Setting = {}) {
    const { draw, legend, squash } = scene;
    const text = legend?.lines.get(said);
    if (text !== undefined && isDrawn(text)) {
      write(scene, text, spot, ink, setting);
      return;
    }
    const [cell, written] = [legend?.cells.get(said), legend && sheetOf(legend)];
    const { opacity = 1, window = OPEN, from = 'middle' } = setting;
    if (!cell || !written || opacity <= 0) return;
    const [x, y, high] = spot;
    const tall = high * SIGN;
    const long = tall * cell.width / cell.height;
    draw({
      pipeline: 'legend', mesh: quad, textures: { picture: written.texture },
      numbers: {
        area: [x + long * (.5 - SHIFT[from]), y * squash, long, tall * squash], ink: [...ink, opacity], within: window[1] * squash,
        cell: [cell.x / written.width, cell.y / written.height, cell.width / written.width, cell.height / written.height],
      },
    });
  }

  /** How long something is as it is said, with capitals so high. */
  function spokenOf({ legend }: Scene, said: Said, high: number) {
    const [text, cell] = [legend?.lines.get(said), legend?.cells.get(said)];
    return text !== undefined && isDrawn(text) ? longOf(text, high) : cell ? high * SIGN * cell.width / cell.height : 0;
  }

  type Box = readonly [x: number, y: number, half: number, tall: number];
  /** A plate with the radius of its corners, or a thin line where it is no higher than one. */
  const plate = ({ draw, squash }: Scene, [x, y, half, tall]: Box, [r, g, b, ...rim]: readonly number[], round: number, opacity = 1) => {
    if (opacity > 0 && half > 0) draw({ pipeline: 'loginPlates', mesh: plates, stream: Float32Array.of(x, y * squash, half, Math.max(.0011, tall * squash), r, g, b, opacity, ...rim, round), numbers: {}, textures: {} });
  };
  type Round = Readonly<{ x: number; y: number; radius: number; turned: number; seed: number; green: number; open: number; struck: number; hollow: number; heart: number; flat: number }>;
  const round = ({ draw, since, squash }: Scene, { x, y, radius, turned, seed, green, open, struck, hollow, heart, flat }: Round) => {
    if (radius > .002) draw({ pipeline: 'loginDiscs', mesh: discs, stream: Float32Array.of(x, y, radius, turned, seed, green, open, struck, hollow, heart, flat), numbers: { since, squash }, textures: {} });
  };

  /** The plate on a dark heart with the name of a sense. Once that is found the plate turns green, and the answer joins the name. */
  function name(scene: Scene, sense: number, [x, y, radius]: Spot, answered: boolean, opacity = 1) {
    const [half, tall, high] = [.262 * radius, .076 * radius, .078 * radius];
    const spoken = SPOKEN.senses[sense];
    plate(scene, [x, y, half, tall], answered ? PLATE.mint : PLATE.pale, .017 * radius, opacity);
    // The name keeps the place that it has beside the answer. If it moved, the plate would flicker.
    const long = longOf(spoken, high);
    const [answer, gap] = [longOf(SPOKEN.agreed, high * .62), .045 * radius];
    const left = x - (long + gap + answer) / 2;
    write(scene, spoken, [left, y, high], answered ? GREEN : DEEP, { opacity, from: 'left', weight: .085 });
    if (answered) write(scene, SPOKEN.agreed, [left + long + gap, y - high * .19, high * .62], GREEN, { opacity, from: 'left', weight: .1 });
  }

  function check(scene: Scene) {
    const { since, wide, high } = scene;
    const stage = stageAt(since, wide, high);
    const plain = { seed: 1, green: 0, struck: 0 };
    if (stage) round(scene, { ...stage, ...plain, flat: 0 });
    for (const { sense, x, y, radius, seated, green, struck, hollow } of foundAt(since, wide, high)) {
      round(scene, { x, y, radius, open: 1.12, heart: FOUND, green, struck, turned: 0, seed: sense * 3 + 1, hollow, flat: 0 });
      if (green > 0) write(scene, '✓', [x, y, radius * .58], WHITE, { opacity: green * (1 - hollow), weight: .13 });
      // In the column the reader's own name for it stays beside it, where there is room for that.
      if (wide > .62) say(scene, SENSES[sense], [x - .096, y, .027], green > .5 ? GREEN : DEEP, { opacity: seated, from: 'right', weight: .09 });
    }
    if (!stage?.speaks) return;
    // The heart lies over what comes out from under it.
    round(scene, { ...stage, ...plain, open: HEART, flat: 1 });
    name(scene, stage.sense, [stage.x, stage.y, stage.radius], stage.answered, 1 - stage.hollow);
  }

  /** The language on two short bars, of which the login is made. */
  function panel(scene: Scene) {
    const { since, wide } = scene;
    const { tells, widens, rises, parted, agreed } = panelAt(since);
    const [half, high, bar] = [Math.min(.52, wide * .94), .222, .038];
    const [short, apart] = [Math.min(.172, wide * .36), Math.min(.152, wide * .31)];
    const slides = (1 - tells) * .16;
    // The dark one goes to the middle, as wide as the panel, and parts. Its two borders uncover what is written between them.
    const [x, y, broad, tall] = [mix(-apart - slides, 0, widens), mix(.019, 0, widens), mix(short, half, widens), mix(bar, high, parted)];
    const window = [y, tall] as const;
    plate(scene, [x, y, broad, tall], PLATE.panel, mix(.009, .012, widens), tells);
    if (parted > 0 && parted < 1) for (const side of [-1, 1]) plate(scene, [x, y + side * tall, broad, .0024], PLATE.border, 0);
    const [login, spoken, gap] = [longOf(SPOKEN.login, .032), spokenOf(scene, 'language', .032), .034];
    const tab: Box = [mix(apart + slides, 0, rises), mix(-.019, high + .054, rises), Math.max(short, mix(short, (login + gap + spoken) / 2 + .024, rises)), bar];
    // Where the two bars lie over each other they are darker.
    const [west, east] = [Math.max(x - broad, tab[0] - tab[2]), Math.min(x + broad, tab[0] + tab[2])];
    const [south, north] = [Math.max(y - tall, tab[1] - bar), Math.min(y + tall, tab[1] + bar)];
    const shares: Box | undefined = east > west ? [(west + east) / 2, (south + north) / 2, (east - west) / 2, (north - south) / 2] : undefined;
    write(scene, SPOKEN.language, [x, y, .032], WHITE, { opacity: tells * (1 - smooth(widens * 2.5)) });
    if (parted > 0) content(scene, tall, agreed, window);
    // The tab lies over all of it while it rises. It takes the language along, and the login joins that.
    plate(scene, tab, PLATE.tab, .009, tells);
    if (rises === 0 && shares) plate(scene, shares, PLATE.shared, 0, tells);
    say(scene, 'language', [tab[0] + rises * (login + gap) / 2, tab[1], .032], WHITE, { opacity: tells });
    write(scene, SPOKEN.login, [-(spoken + gap) / 2, tab[1], .032], WHITE, { opacity: smooth((rises - .8) / .2) });
  }

  /** What stands between the borders of the login: where it leads, and the answer that waits for all five. */
  function content(scene: Scene, tall: number, agreed: boolean, window: readonly [number, number]) {
    const reach = Math.min(REACH, scene.wide * .86);
    write(scene, SPOKEN.bound, [0, .168, .024], CLOUD, { window });
    say(scene, 'destination', [0, .054, .118], WHITE, { window });
    if (tall > .07) plate(scene, [0, -.062, reach, .0011], PLATE.cloud, 0);
    if (tall > .17) {
      plate(scene, [reach - ANSWER, ROW, ANSWER, .033], agreed ? PLATE.mint : PLATE.open, .033);
      write(scene, SPOKEN.agreed, [reach - ANSWER, ROW, .031], agreed ? GREEN : CLOUD, { weight: .105 });
    }
  }

  /**
   * Draws one thing of each kind out of sight while the title stands still, on frames of their own. Some drivers make a pipeline only as it first draws, and the page's letters go to the graphics card as they are first
   * needed. Either can take longer than a frame, and would hold up the rings.
   */
  function tryOut(scene: Scene) {
    const turn = Math.floor((scene.since - LOGIN_READY_BY) / TRIED);
    if (turn === 1) round(scene, { x: BEYOND, y: 0, radius: .01, turned: 0, seed: 1, green: 0, open: 0, struck: 0, hollow: 0, heart: 0, flat: 0 });
    if (turn === 2) plate(scene, [BEYOND, 0, .01, .01], PLATE.panel, 0);
    if (turn === 3) say(scene, 'destination', [BEYOND, 0, .01], WHITE);
  }

  return {
    paint(draw: Draw, since: number, { width, height }: Look, legend: Legend | undefined) {
      const least = Math.min(width, height);
      const [wide, high] = [width / least / 2, height / least / 2];
      const gone = travelled(since);
      const { stands, line } = panelAt(since);
      const scene: Scene = { draw, since, wide, high, legend, squash: stands };
      const pace = since < 0 ? smooth(-since) : smooth((since - .3) / .7) * (1 - smooth((since - 2.5) / .5));
      const title = titleAt(since);
      const tall = Math.min(.17, wide * .262);
      const aside = GAP * tall * title.aside;
      draw({ pipeline: 'loginVoid', mesh: whole, textures: { grainMap }, numbers: { gone, pace: .25 + .75 * pace, line, aside } });
      tryOut(scene);
      // The bars are tried out first: none of them is born before the dive.
      if (since >= LOGIN_READY_BY && since < senses) draw({ pipeline: 'loginBars', mesh: bars, numbers: { since, gone, cleared: clearedAt(since), aside }, textures: {} });
      // It grows about its gap, so that both words make room to their side.
      if (title.shown) write(scene, SPOKEN.title, [GAP * tall * (1 - title.scale), 0, tall * title.scale], [mix(NAVY[0], WIRE[0], title.thin), mix(NAVY[1], WIRE[1], title.thin), mix(NAVY[2], WIRE[2], title.thin)], { opacity: title.clear, weight: .066 * title.breadth, air: AIR, words: WORDS });
      if (since >= language && since < ends) panel(scene);
      if (since >= senses && since < folds + .14) check(scene);
    },
  };
}
