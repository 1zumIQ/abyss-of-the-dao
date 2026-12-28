import { FINEST_LEVEL, scaleOf } from '../art/scroll';
import { eased, PAINTED, poseOf, wakeOf, type Piece, type Pose, type Sheet } from '../life/movement';
import { LAYER, MANNER } from './contract';
import type { Device, Texture } from './device';
import type { Frame, Look } from './look';
import { gridOf, joined } from './meshes';
import { lengthOf, type Numbers } from './pipelines';
import type { Area, Draw } from './recorder';

/** The maps of the window a sheet was cut out of, and how far they have come in. */
type Home = Readonly<{ texture: Texture }> & Pick<Numbers<'window'>, 'area' | 'opacity'>;
type State = Readonly<{
  sheet: Sheet;
  texture: Texture;
  home?: Home;
  opacity: number;
  /** How far everything has come from the painted pose to the one it moves in, so that nothing jumps when a sheet comes in or goes. */
  settled: number;
  /** Seconds since the sheet came in. */
  age: number;
  /** Pixels of feathered edge to keep the rolling mist from carrying a second image of the piece. */
  fringe?: number;
}>;
/** A picture on a sheet, and what it is to the maps. With `ground` it is the ground behind its piece. */
type Part = Readonly<{ piece: Piece; ground?: Piece['ground']; layer: number }>;
/** A scene can pose several pieces together, including wisps that disperse. */
type Placement = Pose & Readonly<{ shown?: number }>;
/** A sheet row by row: what lies behind the pieces, the wakes of the boats, then the pieces themselves. It is kept, and its lists are filled anew for every frame. */
type Table = Readonly<{
  behind: readonly Part[];
  boats: readonly Readonly<{ boat: Piece; wake: NonNullable<Sheet['wake']> }>[];
  parts: readonly Part[];
  both: Float32Array;
  /** The two halves of `both`: what is painted under the wheels, and the pieces. */
  grounds: Float32Array;
  pieces: Float32Array;
  /** Those of the pieces that stand before water and mist. */
  solid: Float32Array;
}>;
/** What of a sheet moves only with the view: where the ground behind its pieces is, and its wheels with their rings. */
type Still = Readonly<{ look: Look; behind: readonly Area[]; wheels: readonly Readonly<{ wheel: NonNullable<Sheet['wheels']>[number]; stream: Float32Array; area: Area }>[] }>;
/** What lies on one sheet, laid out for a moment. */
export type Laid = State & Pick<Table, 'both' | 'grounds' | 'pieces' | 'solid'> & Pick<Still, 'wheels'> & Readonly<{
  /** Where all of it is on the canvas, with some room around it. */
  within: readonly Area[];
}>;

export type Cutouts = Readonly<{
  /** Works out where everything on a sheet is at a moment. */
  lay(state: State, frame: Pick<Frame, 'look' | 'clock'>, place?: (piece: Piece) => Placement): Laid;
  /** Paints them over the tiles. */
  paint(draw: Draw, laid: readonly Laid[], frame: Pick<Frame, 'clock'>): void;
  /** Writes into the maps that the paint of a piece holds still, wherever it is now, and takes its lamps and leaves along. */
  hold(draw: Draw, laid: readonly Laid[]): void;
  /** Draws the outlines of what is solid, wherever it is now. */
  stand(draw: Draw, laid: readonly Laid[]): void;
}>;

/** Pixels of a sheet to an 亿里: as many as the closest tiles have. */
const SHEET_SCALE = scaleOf(FINEST_LEVEL);
const SOLID: ReadonlySet<number> = new Set([LAYER.solid, LAYER.boat, LAYER.isle]);
/** Radians of the waves that lie between a hinge and a free end: a spirit bends in one long wave. */
const WAVES = { cloth: 7, spirit: 4.5 } as const;
/** How many pixels of the sheet the lamps of a boat shine beyond it. */
const HALO = 26;
/** Cells of a mesh: fine enough for a piece to bend, and for a wheel to look round. */
const [BENDS, ROUND] = [[14, 14], [96, 1]] as const;
/** What is not drawn beyond its picture, and takes nothing along from the maps of its window. */
const ALONE = { window: [0, 0, 1], halo: 0, awake: 0 } as const;

const PIECE_LENGTH = lengthOf('piece');
/** Where the fours of a row begin, after its picture on the sheet: its place on the canvas, its hinge and the way to its end, how far it has moved and leans, how it bends, what it is to the maps, and how it gives way. */
const [PLACE, HELD, MOVED, BENT, MEANS, GIVES] = [4, 8, 12, 16, 20, 24];

const layerOf = ({ kind, runs }: Piece) => (runs || kind === 'chain' ? LAYER.runs : kind === 'boat' ? LAYER.boat : kind === 'ghost' ? LAYER.ghost : kind === 'isle' ? LAYER.isle : LAYER.solid);
const mannerOf = ({ kind }: Piece) => (kind === 'chain' ? MANNER.stretches : kind === 'bird' ? MANNER.wings : kind === 'hanging' ? MANNER.swings : MANNER.bends);

const rowsFor = (length: number) => new Float32Array(length * PIECE_LENGTH);

function tableOf({ pieces, wake }: Sheet): Table {
  // The ground behind every piece comes first: one may stand where another was painted.
  const behind = pieces.flatMap((piece): Part[] => {
    if (piece.kind === 'ground') return [{ piece, layer: LAYER.ground }];
    return piece.ground ? [{ piece, ground: piece.ground, layer: piece.runs ? LAYER.runs : piece.kind === 'boat' ? LAYER.water : LAYER.behind }] : [];
  });
  const boats = wake ? pieces.filter(({ course }) => course).map((boat) => ({ boat, wake })) : [];
  const parts = pieces.filter(({ kind }) => kind !== 'ground').map((piece) => ({ piece, layer: layerOf(piece) }));
  const split = behind.length + boats.length;
  const both = rowsFor(split + parts.length);
  return {
    behind, boats, parts, both, grounds: both.subarray(0, split * PIECE_LENGTH), pieces: both.subarray(split * PIECE_LENGTH),
    solid: rowsFor(parts.filter(({ layer }) => SOLID.has(layer)).length),
  };
}

/** Writes four numbers of a row. Rows are written for every piece in every frame, so nothing in them is packed into a list or unpacked from one. */
function put(list: Float32Array, at: number, a: number, b: number, c: number, d: number) {
  list[at] = a;
  list[at + 1] = b;
  list[at + 2] = c;
  list[at + 3] = d;
}

/** Writes the row of a part in a pose, and says where on the canvas that is. */
function layPart(list: Float32Array, at: number, { scale, on }: Look, { piece, ground, layer }: Part, { move, tilt, root, tip, wave, phase, swell, wide, shown = 1 }: Placement): Area {
  const { kind, sheet, hinge, end, flat = 1 } = piece;
  const size = scale / SHEET_SCALE;
  const smaller = ground ? ground[2] : 1;
  const corner = on(piece.at);
  const held = on(hinge);
  put(list, at, ground ? ground[0] : sheet[0], ground ? ground[1] : sheet[1], sheet[2] / smaller, sheet[3] / smaller);
  put(list, at + PLACE, corner[0], corner[1], sheet[2] * size, sheet[3] * size);
  put(list, at + HELD, held[0], held[1], (end[0] - hinge[0]) * scale, (end[1] - hinge[1]) * scale);
  put(list, at + MOVED, move[0] * scale, move[1] * scale, tilt, flat);
  put(list, at + BENT, root, tip, wave, phase);
  put(list, at + MEANS, hinge[0], hinge[1], layer, shown);
  put(list, at + GIVES, mannerOf(piece), wide, swell * scale, kind === 'ghost' ? WAVES.spirit : WAVES.cloth);
  return areaOf(list, at);
}

/** Writes the row of what a boat draws behind it, and says where on the canvas that is. */
function layWake(list: Float32Array, at: number, { scale, on }: Look, { boat, wake }: Table['boats'][number], { age, settled }: State): Area {
  const [left, top, width, height] = wake;
  const { move, tilt, length, shown } = wakeOf(boat, age);
  const [size, [x, y]] = [length * scale, on(boat.hinge)];
  const high = (size * height) / width;
  put(list, at, left, top, width, height);
  put(list, at + PLACE, x, y + high * 0.375, size, high);
  put(list, at + HELD, x, y, size, 0);
  put(list, at + MOVED, move[0] * scale * settled, move[1] * scale * settled, tilt, 1);
  put(list, at + BENT, 0, 0, 0, 0);
  put(list, at + MEANS, boat.hinge[0], boat.hinge[1], LAYER.runs, shown * settled);
  put(list, at + GIVES, MANNER.bends, 1, 0, 0);
  return areaOf(list, at);
}

/** Where the piece of a row may be on the canvas: its picture turned as the shader turns it, and as much room around that as it may bend. */
function areaOf(list: Float32Array, at: number): Area {
  const width = list[at + PLACE + 2];
  const x = list[at + HELD];
  const y = list[at + HELD + 1];
  const reach = Math.hypot(list[at + HELD + 2], list[at + HELD + 3]);
  const alongEast = list[at + HELD + 2] / reach;
  const alongNorth = list[at + HELD + 3] / reach;
  const east = list[at + MOVED];
  const north = list[at + MOVED + 1];
  const cos = Math.cos(list[at + MOVED + 2]);
  const sin = Math.sin(list[at + MOVED + 2]);
  const flat = list[at + MOVED + 3];
  let west = Infinity;
  let south = Infinity;
  let eastern = -Infinity;
  let northern = -Infinity;
  let farthest = 0;
  for (let corner = 0; corner < 4; corner += 1) {
    const offEast = list[at + PLACE] + (corner % 2) * width - x;
    const offNorth = list[at + PLACE + 1] - (corner >> 1) * list[at + PLACE + 3] - y;
    const along = offEast * alongEast + offNorth * alongNorth;
    const across = (offNorth * alongEast - offEast * alongNorth) / flat;
    const toEnd = along * cos - across * sin;
    const aside = (along * sin + across * cos) * flat;
    const turnedEast = x + toEnd * alongEast - aside * alongNorth;
    const turnedNorth = y + toEnd * alongNorth + aside * alongEast;
    west = Math.min(west, turnedEast);
    south = Math.min(south, turnedNorth);
    eastern = Math.max(eastern, turnedEast);
    northern = Math.max(northern, turnedNorth);
    farthest = Math.max(farthest, Math.hypot(along, across));
  }
  const layer = list[at + MEANS + 2];
  const halo = layer === LAYER.boat || layer === LAYER.water ? (HALO * width) / list[at + 2] : 0;
  const turns = Math.max(Math.abs(list[at + BENT]), Math.abs(list[at + BENT + 1])) + Math.abs(list[at + GIVES + 1] - 1);
  // Waves lift it by a thirtieth of its length at most.
  const bends = halo + farthest * turns + Math.abs(list[at + GIVES + 2]) + (reach * list[at + BENT + 2]) / 30 + 1;
  // What stretches stays where it is held.
  const goes = list[at + GIVES] === MANNER.stretches ? 0 : 1;
  return [
    west + Math.min(east, east * goes) - bends, south + Math.min(north, north * goes) - bends,
    eastern + Math.max(east, east * goes) + bends, northern + Math.max(north, north * goes) + bends,
  ];
}

/** The wheels of a sheet in a view: the stretches between their rings, and where they are on the canvas. */
const wheelsOf = ({ wheels = [] }: Sheet, { scale, on }: Look): Still['wheels'] => wheels.map((wheel) => {
  const rings = wheel.rings.map(([east, north, halfWidth, halfHeight, tilt, row]) => ({ lies: [...on([east, north]), halfWidth * scale, halfHeight * scale], tilt, row }));
  const [x, y, halfWidth, halfHeight] = rings[rings.length - 1].lies;
  const reach = Math.max(halfWidth, halfHeight) + 1;
  return {
    wheel, area: [x - reach, y - reach, x + reach, y + reach],
    stream: joined(rings.slice(1).map((outer, index) => [...rings[index].lies, ...outer.lies, rings[index].tilt, outer.tilt, rings[index].row, outer.row])),
  };
});

/** Things cut out of the painting, each on a mesh that can turn, bend and wave. */
export function createCutouts(device: Device, { grainMap, blank }: Readonly<{ grainMap: Texture; /** Stands for the maps of a window that is not loaded: nothing is alive there. */ blank: Texture }>): Cutouts {
  const pieceMesh = device.mesh({ row: 'corner', data: gridOf(...BENDS) }, { row: 'piece' });
  const wheelMesh = device.mesh({ row: 'corner', data: gridOf(...ROUND) }, { row: 'stretch' });
  const kept = new Map<Sheet, Readonly<{ table: Table; still: Still }>>();

  /** What a draw of the pieces of a sheet is made of, whatever it is drawn on. */
  const piecesOf = ({ texture, opacity }: Laid, stream: Float32Array, carried: Omit<Numbers<'piece'>, 'opacity'> = ALONE) => ({ mesh: pieceMesh, stream, numbers: { opacity, ...carried }, textures: { picture: texture, grainMap } });
  /** A sheet that was laid out before. What of it moves only with the view is laid out anew for another view. */
  function keptOf(sheet: Sheet, look: Look) {
    const known = kept.get(sheet);
    if (known?.still.look === look) return known;
    const table = known?.table ?? tableOf(sheet);
    const now = { table, still: { look, behind: table.behind.map((part, index) => layPart(table.both, index * PIECE_LENGTH, look, part, PAINTED)), wheels: wheelsOf(sheet, look) } };
    kept.set(sheet, now);
    return now;
  }

  return {
    lay(state, { look, clock }, place) {
      const { sheet, age, settled } = state;
      const { table: { boats, parts, both, grounds, pieces, solid }, still: { behind, wheels } } = keptOf(sheet, look);
      const within = [...behind];
      for (const boat of boats) within.push(layWake(both, within.length * PIECE_LENGTH, look, boat, state));
      let stands = 0;
      for (const part of parts) {
        const at = within.length * PIECE_LENGTH;
        within.push(layPart(both, at, look, part, place ? place(part.piece) : eased(poseOf(part.piece, clock, age), settled)));
        if (!SOLID.has(part.layer)) continue;
        solid.set(both.subarray(at, at + PIECE_LENGTH), stands);
        stands += PIECE_LENGTH;
      }
      for (const { area } of wheels) within.push(area);
      return { ...state, both, grounds, pieces, solid, wheels, within };
    },
    paint(draw, laid, { clock }) {
      // Without the wheels their bare ground would show.
      if (!device.ready('piece', 'wheel')) return;
      for (const each of laid) {
        draw({ pipeline: 'piece', ...piecesOf(each, each.grounds) });
        for (const { wheel: { sheet: band, veil, turn }, stream } of each.wheels) {
          draw({ pipeline: 'wheel', mesh: wheelMesh, stream, numbers: { opacity: each.opacity, band, veil, turned: ((clock * turn) / 60) % 1 }, textures: { picture: each.texture } });
        }
        draw({ pipeline: 'piece', ...piecesOf(each, each.pieces) });
      }
    },
    hold(draw, laid) {
      for (const each of laid) {
        const { home } = each;
        const pieces = piecesOf(each, each.both, { awake: home?.opacity ?? 0, halo: HALO, window: home?.area.slice(0, 3) ?? ALONE.window });
        draw({ pipeline: 'pieceMaps', ...pieces, textures: { ...pieces.textures, home: home?.texture ?? blank } });
      }
    },
    stand(draw, laid) {
      for (const each of laid) draw({ pipeline: 'pieceOutline', ...piecesOf(each, each.solid, each.fringe ? { ...ALONE, halo: each.fringe } : ALONE) });
    },
  };
}
