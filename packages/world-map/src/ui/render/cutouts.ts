import { FINEST_LEVEL, scaleOf } from '../art/index';
import { eased, PAINTED, poseOf, wakeOf, type Piece, type Pose, type Sheet } from '../life/movement';
import { LAYER, MANNER } from './contract';
import type { Device, Texture } from './device';
import { windowOf, type Frame } from './look';
import { gridOf } from './meshes';
import { lengthOf, type Numbers } from './pipelines';
import type { Area, Draw } from './recorder';

/** The maps of the window a sheet was cut out of, and how far they have come in. */
type Home = Readonly<{ texture: Texture; at: Sheet['at']; opacity: number }>;
type State = Readonly<{
  sheet: Sheet;
  texture: Texture;
  home?: Home;
  opacity: number;
  /** How far everything has come from the painted pose to the one it moves in, so that nothing jumps when a sheet comes in or goes. */
  settled: number;
  /** Seconds since the sheet came in. */
  age: number;
}>;
/** What lies on one sheet, laid out for a moment: the ground behind the pieces, then the pieces themselves. */
type Laid = State & Readonly<{
  grounds: Float32Array;
  pieces: Float32Array;
  both: Float32Array;
  /** Those of the pieces that stand before water and mist. */
  solid: Float32Array;
  /** Where all of it is on the canvas, with some room around it. */
  within: readonly Area[];
}>;

export type Cutouts = Readonly<{
  /** Works out where everything on a sheet is at a moment. */
  lay(state: State, frame: Frame): Laid;
  /** Paints them over the tiles. */
  paint(draw: Draw, laid: readonly Laid[], frame: Frame): void;
  /** Writes into the maps that the paint of a piece holds still, wherever it is now, and takes its lamps and leaves along. */
  hold(draw: Draw, laid: readonly Laid[], frame: Frame): void;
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

const layerOf = ({ kind, runs }: Piece) => (runs || kind === 'chain' ? LAYER.runs : kind === 'boat' ? LAYER.boat : kind === 'ghost' ? LAYER.ghost : kind === 'isle' ? LAYER.isle : LAYER.solid);
const mannerOf = ({ kind }: Piece) => (kind === 'chain' ? MANNER.stretches : kind === 'bird' ? MANNER.wings : kind === 'hanging' ? MANNER.swings : MANNER.bends);

/** The numbers of a piece in a pose, or of the ground behind it. */
function rowOf({ look: { scale, on } }: Frame, piece: Piece, ground: Piece['ground'], { move, tilt, root, tip, wave, phase, swell, wide }: Pose, layer: number): readonly number[] {
  const { kind, sheet: [left, top, width, height], at, hinge, end, flat = 1 } = piece;
  const [x, y, smaller] = ground ?? [left, top, 1];
  const [size, corner, from, to] = [scale / SHEET_SCALE, on(at), on(hinge), on(end)];
  return [
    x, y, width / smaller, height / smaller, corner[0], corner[1], width * size, height * size, from[0], from[1], to[0] - from[0], to[1] - from[1],
    move[0] * scale, move[1] * scale, tilt, flat, root, tip, wave, phase, hinge[0], hinge[1], layer, 1,
    mannerOf(piece), wide, swell * scale, kind === 'ghost' ? WAVES.spirit : WAVES.cloth,
  ];
}

/** Where a piece may be on the canvas: its picture turned as the shader turns it, and as much room around that as it may bend. */
function areaOf(row: readonly number[]): Area {
  const [, , cut, , left, top, width, height, x, y, toEndEast, toEndNorth, east, north, tilt, flat, root, tip, wave, , , , layer, , manner, wide, swell] = row;
  const reach = Math.hypot(toEndEast, toEndNorth);
  // This runs for every piece in every frame, so no pair of numbers gets a list of its own.
  const alongEast = toEndEast / reach;
  const alongNorth = toEndNorth / reach;
  const cos = Math.cos(tilt);
  const sin = Math.sin(tilt);
  let west = Infinity;
  let south = Infinity;
  let eastern = -Infinity;
  let northern = -Infinity;
  let farthest = 0;
  for (let corner = 0; corner < 4; corner += 1) {
    const offEast = left + (corner % 2) * width - x;
    const offNorth = top - (corner >> 1) * height - y;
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
  const halo = layer === LAYER.boat || layer === LAYER.water ? (HALO * width) / cut : 0;
  // Waves lift it by a thirtieth of its length at most.
  const bends = halo + farthest * (Math.max(Math.abs(root), Math.abs(tip)) + Math.abs(wide - 1)) + Math.abs(swell) + (reach * wave) / 30 + 1;
  // What stretches stays where it is held.
  const goes = manner === MANNER.stretches ? 0 : 1;
  return [
    west + Math.min(east, east * goes) - bends, south + Math.min(north, north * goes) - bends,
    eastern + Math.max(east, east * goes) + bends, northern + Math.max(north, north * goes) + bends,
  ];
}

/** Rows of pieces as one list for the graphics card. */
function listOf(rows: readonly (readonly number[])[]): Float32Array {
  const list = new Float32Array(rows.length * PIECE_LENGTH);
  for (const [index, row] of rows.entries()) list.set(row, index * PIECE_LENGTH);
  return list;
}

function groundsOf(frame: Frame, piece: Piece): (readonly number[])[] {
  if (piece.kind === 'ground') return [rowOf(frame, piece, undefined, PAINTED, LAYER.ground)];
  return piece.ground ? [rowOf(frame, piece, piece.ground, PAINTED, piece.runs ? LAYER.runs : piece.kind === 'boat' ? LAYER.water : LAYER.behind)] : [];
}

/** Where the wheels of a sheet are on the canvas. */
const wheelsOf = ({ wheels = [] }: Sheet, { look: { scale, on } }: Frame) => wheels.map(({ rings }): Area => {
  const [east, north, halfWidth, halfHeight] = rings[rings.length - 1];
  const [[x, y], reach] = [on([east, north]), Math.max(halfWidth, halfHeight) * scale + 1];
  return [x - reach, y - reach, x + reach, y + reach];
});

/** The numbers of what the boats of a sheet draw behind them. */
function wakesOf({ look: { scale, on } }: Frame, { sheet: { wake, pieces }, age, settled }: State): (readonly number[])[] {
  if (!wake) return [];
  const [, , width, height] = wake;
  return pieces.filter(({ course }) => course).map((boat) => {
    const { move, tilt, length, shown } = wakeOf(boat, age);
    const [size, [x, y]] = [length * scale, on(boat.hinge)];
    const high = (size * height) / width;
    return [...wake, x, y + high * 0.375, size, high, x, y, size, 0, move[0] * scale * settled, move[1] * scale * settled, tilt, 1, 0, 0, 0, 0, ...boat.hinge, LAYER.runs, shown * settled, MANNER.bends, 1, 0, 0];
  });
}

/** Things cut out of the painting, each on a mesh that can turn, bend and wave. */
export function createCutouts(device: Device, { grainMap, blank }: Readonly<{ grainMap: Texture; /** Stands for the maps of a window that is not loaded: nothing is alive there. */ blank: Texture }>): Cutouts {
  const pieceMesh = device.mesh({ row: 'corner', data: gridOf(...BENDS) }, { row: 'piece' });
  const wheelMesh = device.mesh({ row: 'corner', data: gridOf(...ROUND) }, { row: 'stretch' });

  /** What a draw of the pieces of a sheet is made of, whatever it is drawn on. */
  const piecesOf = ({ texture, opacity }: Laid, stream: Float32Array, carried: Omit<Numbers<'piece'>, 'opacity'> = ALONE) => ({ mesh: pieceMesh, stream, numbers: { opacity, ...carried }, textures: { picture: texture, grainMap } });
  const drawWheels = (draw: Draw, { sheet: { wheels = [] }, texture, opacity }: Laid, { look: { scale, on }, clock }: Frame) => {
    const lie = ([east, north, halfWidth, halfHeight]: readonly number[]) => [...on([east, north]), halfWidth * scale, halfHeight * scale];
    for (const { sheet: band, veil, turn, rings } of wheels) {
      const stretches = rings.slice(1).flatMap((outer, index) => {
        const inner = rings[index];
        return [...lie(inner), ...lie(outer), inner[4], outer[4], inner[5], outer[5]];
      });
      draw({ pipeline: 'wheel', mesh: wheelMesh, stream: Float32Array.from(stretches), numbers: { opacity, band, veil, turned: ((clock * turn) / 60) % 1 }, textures: { picture: texture } });
    }
  };

  return {
    lay(state, frame) {
      const { sheet, age, settled } = state;
      // The ground behind every piece comes first: one may stand where another was painted.
      const rows = [...sheet.pieces.flatMap((piece) => groundsOf(frame, piece)), ...wakesOf(frame, state)];
      const split = rows.length * PIECE_LENGTH;
      const solid: (readonly number[])[] = [];
      for (const piece of sheet.pieces) {
        if (piece.kind === 'ground') continue;
        const layer = layerOf(piece);
        const row = rowOf(frame, piece, undefined, eased(poseOf(piece, frame.clock, age), settled), layer);
        rows.push(row);
        if (SOLID.has(layer)) solid.push(row);
      }
      const both = listOf(rows);
      return { ...state, both, within: [...rows.map(areaOf), ...wheelsOf(sheet, frame)], grounds: both.subarray(0, split), pieces: both.subarray(split), solid: listOf(solid) };
    },
    paint(draw, laid, frame) {
      // Without the wheels their bare ground would show.
      if (!device.ready('piece', 'wheel')) return;
      for (const each of laid) {
        draw({ pipeline: 'piece', ...piecesOf(each, each.grounds) });
        drawWheels(draw, each, frame);
        draw({ pipeline: 'piece', ...piecesOf(each, each.pieces) });
      }
    },
    hold(draw, laid, frame) {
      for (const each of laid) {
        const { texture, at, opacity } = each.home ?? { texture: blank, at: each.sheet.at, opacity: 0 };
        const pieces = piecesOf(each, each.both, { awake: opacity, halo: HALO, window: windowOf(frame.look, at).slice(0, 3) });
        draw({ pipeline: 'pieceMaps', ...pieces, textures: { ...pieces.textures, home: texture } });
      }
    },
    stand(draw, laid) {
      for (const each of laid) draw({ pipeline: 'pieceOutline', ...piecesOf(each, each.solid) });
    },
  };
}
