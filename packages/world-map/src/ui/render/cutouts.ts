import type { Point } from '@daoyuan/world-map/atlas';
import { FINEST_LEVEL, scaleOf } from '../art/index';
import { eased, PAINTED, poseOf, wakeOf, type Piece, type Pose, type Sheet } from '../life/movement';
import { LAYER, MANNER } from './contract';
import type { Device, Texture } from './device';
import type { Frame } from './look';
import { gridOf } from './meshes';
import { ROWS, type Numbers } from './pipelines';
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

const PIECE_LENGTH = ROWS.piece.reduce<number>((sum, size) => sum + size, 0);

const layerOf = ({ kind, runs }: Piece) => (runs || kind === 'chain' ? LAYER.runs : kind === 'boat' ? LAYER.boat : kind === 'ghost' ? LAYER.ghost : kind === 'isle' ? LAYER.isle : LAYER.solid);
const mannerOf = ({ kind }: Piece) => (kind === 'chain' ? MANNER.stretches : kind === 'bird' ? MANNER.wings : kind === 'hanging' ? MANNER.swings : MANNER.bends);

/** The numbers of a piece in a pose, or of the ground behind it. */
function rowOf({ look: { scale, on } }: Frame, piece: Piece, ground: Piece['ground'], { move, tilt, root, tip, wave, phase, swell, wide }: Pose, layer: number): readonly number[] {
  const { kind, sheet: [left, top, width, height], at, hinge, end, flat = 1 } = piece;
  const [x, y, smaller] = ground ?? [left, top, 1];
  const [size, from, to] = [scale / SHEET_SCALE, on(hinge), on(end)];
  return [
    x, y, width / smaller, height / smaller, ...on(at), width * size, height * size, ...from, to[0] - from[0], to[1] - from[1],
    move[0] * scale, move[1] * scale, tilt, flat, root, tip, wave, phase, ...hinge, layer, 1,
    mannerOf(piece), wide, swell * scale, kind === 'ghost' ? WAVES.spirit : WAVES.cloth,
  ];
}

/** Where a piece may be on the canvas: its picture turned as the shader turns it, and as much room around that as it may bend. */
function areaOf([, , cut, , left, top, width, height, x, y, toEndEast, toEndNorth, east, north, tilt, flat, root, tip, wave, , , , layer, , manner, wide, swell]: readonly number[]): Area {
  const reach = Math.hypot(toEndEast, toEndNorth);
  const [alongEast, alongNorth, cos, sin] = [toEndEast / reach, toEndNorth / reach, Math.cos(tilt), Math.sin(tilt)];
  const corners = [[left, top], [left + width, top], [left, top - height], [left + width, top - height]].map(([cornerEast, cornerNorth]) => {
    const [offEast, offNorth] = [cornerEast - x, cornerNorth - y];
    const [along, across] = [offEast * alongEast + offNorth * alongNorth, (offNorth * alongEast - offEast * alongNorth) / flat];
    const [toEnd, aside] = [along * cos - across * sin, (along * sin + across * cos) * flat];
    return { east: x + toEnd * alongEast - aside * alongNorth, north: y + toEnd * alongNorth + aside * alongEast, far: Math.hypot(along, across) };
  });
  const halo = layer === LAYER.boat || layer === LAYER.water ? (HALO * width) / cut : 0;
  const farthest = Math.max(...corners.map(({ far }) => far));
  // Waves lift it by a thirtieth of its length at most.
  const bends = halo + farthest * (Math.max(Math.abs(root), Math.abs(tip)) + Math.abs(wide - 1)) + Math.abs(swell) + (reach * wave) / 30 + 1;
  // What stretches stays where it is held.
  const [heldEast, heldNorth] = manner === MANNER.stretches ? [0, 0] : [east, north];
  const [easts, norths] = [corners.map((corner) => corner.east), corners.map((corner) => corner.north)];
  return [
    Math.min(...easts) + Math.min(east, heldEast) - bends, Math.min(...norths) + Math.min(north, heldNorth) - bends,
    Math.max(...easts) + Math.max(east, heldEast) + bends, Math.max(...norths) + Math.max(north, heldNorth) + bends,
  ];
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
      const rows = sheet.pieces.filter(({ kind }) => kind !== 'ground').map((piece) => {
        const layer = layerOf(piece);
        return { layer, row: rowOf(frame, piece, undefined, eased(poseOf(piece, frame.clock, age), settled), layer) };
      });
      // The ground behind every piece comes first: one may stand where another was painted.
      const grounds = [...sheet.pieces.flatMap((piece) => groundsOf(frame, piece)), ...wakesOf(frame, state)];
      const both = Float32Array.from([...grounds, ...rows.map(({ row }) => row)].flat());
      const split = grounds.length * PIECE_LENGTH;
      return {
        ...state, both, within: [...grounds, ...rows.map(({ row }) => row)].map(areaOf).concat(wheelsOf(sheet, frame)), grounds: both.subarray(0, split), pieces: both.subarray(split),
        solid: Float32Array.from(rows.filter(({ layer }) => SOLID.has(layer)).flatMap(({ row }) => row)),
      };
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
      const { scale, on } = frame.look;
      for (const each of laid) {
        const { texture, at: [east, north, half], opacity } = each.home ?? { texture: blank, at: each.sheet.at, opacity: 0 };
        const corner: Point = on([east - half, north + half]);
        const pieces = piecesOf(each, each.both, { awake: opacity, halo: HALO, window: [...corner, half * 2 * scale] });
        draw({ pipeline: 'pieceMaps', ...pieces, textures: { ...pieces.textures, home: texture } });
      }
    },
    stand(draw, laid) {
      for (const each of laid) draw({ pipeline: 'pieceOutline', ...piecesOf(each, each.solid) });
    },
  };
}
