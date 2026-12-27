import { DISTANCES, isPlace, LOCATIONS, type Point } from '@daoyuan/world-map/atlas';
import { LABEL } from './contract';
import { atOnce, type Device, type Mesh, type Texture } from './device';
import { createEased, EASE, type Eased } from './eased';
import type { Frame, Sign, Signage } from './look';
import { gridOf, QUAD } from './meshes';
import { lengthOf } from './pipelines';
import type { Draw } from './recorder';

/** The names as the page has drawn them, all on one sheet: each with some room around it for its shadow, and those of places in heavier letters as well, for the chosen one. */
export type Lettering = Readonly<{
  sheet: ImageBitmap;
  /** Pixels of the sheet to a CSS pixel. */
  ratio: number;
  /** The north-west corner of each, in pixels of the sheet, and the room around it, in CSS pixels. */
  cells: ReadonlyMap<string, Readonly<{ x: number; y: number; room: number }>>;
}>;
export const heavier = (id: string) => `${id} heavier`;

type Colour = readonly [red: number, green: number, blue: number];
const colour = (red: number, green: number, blue: number): Colour => [red / 255, green / 255, blue / 255];
const [CREAM, GOLD, ACCENT] = [colour(247, 240, 222), colour(243, 220, 157), colour(228, 200, 120)];
const [PARCHMENT, HOLLOW, INK, ACCENT_INK] = [colour(240, 227, 191), colour(11, 15, 24), colour(9, 13, 20), colour(21, 17, 10)];

/** What a mark looks like: its colour, its border, the dark rim, how dark that is and the golden one, its shadow's blur, spread, strength and shift, and the line around it. */
type Look = Readonly<{ fill: Colour; rims: readonly [border: number, dark: number, darkness: number, golden: number]; shade: readonly [blur: number, spread: number, strength: number, shift: number]; line: number }>;
const LOOKS = {
  recorded: { fill: PARCHMENT, rims: [0, 1.5, 1, 0], shade: [2.5, 1, 0.6, 1], line: 0 },
  unrecorded: { fill: HOLLOW, rims: [1.5, 1.5, 1, 0], shade: [2.5, 1, 0.6, 1], line: 0 },
  /** Without its name it is a quiet point, which grows into its mark once the map is close enough. */
  quiet: { fill: CREAM, rims: [0, 1.5, 0.45, 0], shade: [0, 0, 0, 0], line: 0 },
  chosen: { fill: ACCENT, rims: [0, 1.25, 1, 2.25], shade: [0, 0, 0, 0], line: 0 },
  /** The inscription names the place already, so its mark is only that, ringed. */
  told: { fill: ACCENT, rims: [0, 1, 1, 0], shade: [3, 2, 0.7, 0], line: 4 },
} as const satisfies Readonly<Record<string, Look>>;
/** Half the side of a mark, and of one on a phone, in CSS pixels. */
const HALF = { wide: 4.5, small: 3.5 };
/** The size of a quiet point, of one that is pointed at, and of the chosen one on a minimap and at full screen, in shares of a mark. */
const SIZES = { quiet: 0.45, pointed: 1.45, chosen: 1.6, told: 1.5 };

/** In how many CSS pixels a name that is being written thins out, how far beyond its end that goes, and how far it comes with it. */
const [THINS, BEYOND, COMES] = [32, 32, 8];
/** An edge of that kind that is nowhere on a name any more. */
const WRITTEN = 10_000;
/** How dark the shadow of an inscription is wide, and how high where that lies along the bottom, in CSS pixels. */
const SCRIM = { wide: 942, high: 544 };

const [NAMES, MARKS, RULES] = (['name', 'mark', 'rule'] as const).map(lengthOf);

/** How a sign has come to look as it does, so that it changes as smoothly as the rest of the page. */
type Course = Readonly<Record<'shown' | 'size' | 'strength' | 'red' | 'green' | 'blue' | 'name' | 'offset' | 'label' | 'rim' | 'opened', Eased>> & {
  /** Since when its name is written, and since when the sheen passes over it. */
  written: number | null;
  gleams: number | null;
};
const courseOf = (): Course => ({
  shown: createEased(), size: createEased(), strength: createEased(), red: createEased(), green: createEased(), blue: createEased(),
  name: createEased(), offset: createEased(), label: createEased(), rim: createEased(), opened: createEased(), written: null, gleams: null,
});

/** Rows that are filled anew for every frame. */
function createRows(length: number) {
  let [list, end] = [new Float32Array(length * 64), 0];
  return {
    empty() { end = 0; },
    add(...values: readonly number[]) {
      if (end + length > list.length) {
        const larger = new Float32Array(list.length * 2);
        larger.set(list);
        list = larger;
      }
      list.set(values, end);
      end += length;
    },
    get filled() { return list.subarray(0, end); },
  };
}

export type Signs = Readonly<{
  /** Takes the names as the page has drawn them. */
  letter(lettering: Lettering): void;
  /** Draws what stands over the painting: the dark under an inscription, the recorded distances, the marks and the names. */
  paint(draw: Draw, frame: Frame): void;
}>;

/** For a reader who wants it `still` everything is there at once. */
export function createSigns(device: Device, square: Mesh, still: boolean): Signs {
  const [marks, names] = [device.mesh({ row: 'corner', data: QUAD }, { row: 'mark' }), device.mesh({ row: 'corner', data: QUAD }, { row: 'name' })];
  const rules = device.mesh({ row: 'corner', data: gridOf(192, 1) }, { row: 'rule' });
  let letters: Readonly<{ texture: Texture; width: number; height: number }> & Omit<Lettering, 'sheet'> | undefined;
  const courses = new Map<string, Course>();
  const [dark, clear] = [createEased(), createEased()];
  let told: Readonly<{ id: string; since: number; rows: readonly (readonly [Point, Point | number])[] }> | null = null;
  let below = false;
  const [nameRows, markRows, ruleRows] = [createRows(NAMES), createRows(MARKS), createRows(RULES)];

  /** How far something has come that takes so long, from 0 to 1. */
  const since = (begun: number, now: number, milliseconds: number) => (still ? 1 : (now - begun) / milliseconds);
  const way = (milliseconds: number, ease: (typeof EASE)[keyof typeof EASE]) => [still ? 0 : milliseconds, ease] as const;
  const WAYS = {
    appears: way(320, EASE.out), springs: way(320, EASE.spring), colours: way(160, EASE.out), moves: way(220, EASE.out),
    comes: way(80, EASE.soft), goes: way(180, EASE.soft), labelled: way(160, EASE.soft), unlabelled: way(180, EASE.leaving),
    landComes: way(260, EASE.soft), landOpens: way(420, EASE.opened), landCloses: way(0, EASE.out), landColours: way(320, EASE.out),
    dims: way(520, EASE.out), clears: way(420, EASE.out),
  };

  /** Where a point of the stage is on the canvas, whose south-east corner is the stage's. */
  const place = ({ look: { ratio, width }, stage }: Frame, x: number, y: number): Point => [width + (x - stage.width) * ratio, (stage.height - y) * ratio];

  function addMark(frame: Frame, sign: Sign, course: Course, { mini, small, grown }: Signage) {
    const { now, look: { ratio } } = frame;
    const { chosen, pointed, named, recorded, open, x, y } = sign;
    const { fill, rims, shade, line } = LOOKS[chosen ? (mini ? 'chosen' : 'told') : !named && !pointed ? 'quiet' : recorded ? 'recorded' : 'unrecorded'];
    const shown = course.shown(Number(sign.present && (!sign.covered || pointed)), now, WAYS.appears);
    const size = course.size(chosen ? SIZES[mini ? 'chosen' : 'told'] : pointed ? SIZES.pointed : named ? SIZES.quiet + (1 - SIZES.quiet) * Math.max(0, grown) : SIZES.quiet, now, WAYS.springs);
    const strength = course.strength(chosen || pointed ? 1 : !open ? 0.5 : named ? 1 : 0.85, now, WAYS.appears);
    const [red, green, blue] = [course.red(fill[0], now, WAYS.colours), course.green(fill[1], now, WAYS.colours), course.blue(fill[2], now, WAYS.colours)];
    // From afar the painting has a light for each place, and only the chosen one keeps its mark.
    if (shown * strength <= 0 || (grown < 0 && !chosen)) return;
    markRows.add(...place(frame, x, y), size * ratio, shown * strength, red, green, blue, small ? HALF.small : HALF.wide, ...rims, ...shade, line);
  }

  function addName(frame: Frame, sign: Sign, course: Course, { mini }: Signage) {
    const { now, look: { ratio } } = frame;
    const { id, land, chosen, pointed, x, y, width, height, scale } = sign;
    const cell = letters?.cells.get(chosen && !land ? heavier(id) : id);
    const named = sign.named && sign.present && cell !== undefined;
    const labelled = !land && (chosen ? mini : pointed);
    const shown = course.name(Number(named), now, named ? land ? WAYS.landComes : WAYS.comes : WAYS.goes);
    const offset = course.offset(sign.offset, now, WAYS.moves);
    const label = course.label(labelled ? 1 : 0, now, labelled ? WAYS.labelled : WAYS.unlabelled);
    // It stays open until it has faded.
    const opened = course.opened(Number(named || shown > 0), now, named ? WAYS.landOpens : WAYS.landCloses);
    const golden = land ? course.red(Number(chosen || (pointed && sign.open)), now, WAYS.landColours) : 0;
    course.written = named && !land ? course.written ?? now : null;
    course.gleams = named && !land && pointed ? course.gleams ?? now + 60 : null;
    const presence = land ? Number(sign.present) * sign.opacity : course.shown(Number(sign.present && (!sign.covered || pointed)), now, WAYS.appears);
    if (!letters || !cell || shown * presence <= 0) return;

    const { side } = sign;
    const own = land ? mixed(CREAM, GOLD, golden) : chosen ? mini ? ACCENT_INK : GOLD : CREAM;
    let [text, aside, edge, thins] = [own, 0, WRITTEN, THINS];
    if (land) {
      // It opens from its middle, as wide as its shadow goes.
      if (opened < 1) [edge, thins] = [(width / 2) * opened, 1 / (scale * ratio)];
    } else if (course.written !== null) {
      const share = since(course.written, now, 300);
      if (share < 1) {
        const come = EASE.written(share);
        [text, aside, edge] = [mixed(GOLD, own, come), -COMES * side * (1 - come), (width + BEYOND) * come + THINS * 0.375];
      }
    }
    const gleam = course.gleams === null ? 1 : since(course.gleams, now, 640);
    const strength = gleam <= 0 || gleam >= 1 ? 0 : gleam < 0.3 ? EASE.sheen(gleam / 0.3) : gleam < 0.6 ? 1 : 1 - EASE.sheen((gleam - 0.6) / 0.4);
    const [step, room] = [letters.ratio, cell.room];
    nameRows.add(
      ...place(frame, x + offset + aside, y), scale * ratio, shown * presence,
      width / 2, height / 2, room, land ? 0 : side,
      cell.x / letters.width, cell.y / letters.height, step / letters.width, step / letters.height,
      ...text, labelled ? 0 : 1,
      ...(chosen ? ACCENT : INK), label * (chosen ? 1 : 0.88),
      label, edge, thins, strength * 0.14,
      side * ((width + LABEL.sheen) * EASE.sheen(gleam) - (width + LABEL.sheen) / 2),
    );
  }

  /** The recorded distances of a place. One known only by its distance gets the circle it lies on. */
  const rulesOf = (id: string) => DISTANCES.filter(({ from, to }) => from === id || to === id).flatMap(({ from, to, distance }) => {
    const [start, end] = [from, to].map((each) => {
      const location = LOCATIONS.get(each);
      return location && isPlace(location) ? location.at : null;
    });
    return end ? [start ? [start, end] as const : [end, distance] as const] : [];
  });

  function paintTold(draw: Draw, { look, now, stage, signage }: Frame) {
    const { told: next } = signage;
    if (next) ({ below } = next);
    if (next?.id !== told?.id) told = next && { id: next.id, since: now, rows: rulesOf(next.id) };
    const amount = dark(Number(next !== null && !next.away), now, WAYS.dims);
    const { width, ratio } = look;
    const [wide, high] = [stage.width * ratio, stage.height * ratio];
    if (amount > 0) {
      const area = below ? [width - wide, 0, wide, Math.min(high, SCRIM.high * ratio)] : [width - wide, 0, Math.min(wide, SCRIM.wide * ratio), high];
      draw({ pipeline: 'scrim', mesh: square, textures: {}, numbers: { area, amount, up: Number(below) } });
    }
    const shown = clear(next?.hideDistances ? 0 : 1, now, WAYS.clears);
    if (!told || shown <= 0) return;
    ruleRows.empty();
    for (const [start, end] of told.rows) ruleRows.add(...look.on(start), ...(typeof end === 'number' ? [end * look.scale, 0, 1] : [...look.on(end), 0]));
    draw({ pipeline: 'rule', mesh: rules, stream: ruleRows.filled, textures: {}, numbers: { amount: shown * EASE.out(since(told.since, now, 500)) } });
  }

  return {
    letter({ sheet, ratio, cells }) {
      letters?.texture.release();
      letters = { texture: atOnce(device.texture(sheet)), width: sheet.width, height: sheet.height, ratio, cells };
    },
    paint(draw, frame) {
      const { signage } = frame;
      paintTold(draw, frame);
      const active = ({ chosen, pointed }: Sign) => chosen || pointed;
      /** Draws some of the signs, all marks below all names. */
      const layer = (of: (sign: Sign) => boolean) => {
        markRows.empty();
        nameRows.empty();
        for (const sign of signage.signs) {
          if (!of(sign)) continue;
          let course = courses.get(sign.id);
          if (!course) {
            course = courseOf();
            courses.set(sign.id, course);
          }
          if (!sign.land) addMark(frame, sign, course, signage);
          addName(frame, sign, course, signage);
        }
        draw({ pipeline: 'mark', mesh: marks, stream: markRows.filled, textures: {}, numbers: {} });
        if (letters) draw({ pipeline: 'name', mesh: names, stream: nameRows.filled, textures: { letters: letters.texture }, numbers: {} });
      };
      // The lands lie under the places, and what the reader has chosen or points at stands over all of them.
      layer((sign) => sign.land && !active(sign));
      layer((sign) => !sign.land && !active(sign));
      layer(active);
    },
  };
}

const mixed = (from: Colour, to: Colour, share: number): Colour => [from[0] + (to[0] - from[0]) * share, from[1] + (to[1] - from[1]) * share, from[2] + (to[2] - from[2]) * share];
