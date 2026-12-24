import { SHEETS } from './art/index';
import type { View } from './camera';
import { program, type Program } from './graphics';
import type { Point } from './living';
import { eased, PAINTED, poseOf, wakeOf, type Piece, type Pose, type Sheet } from './movement';
import { BAND, OUTLINE, PAINT, PIECE, RING, STILL } from './shaders/cutouts';

/** The frame the pieces are drawn into, `ratio` pixels of it to a CSS pixel. */
type Shot = Readonly<{ view: View; width: number; height: number; ratio: number; clock: number }>;
/** The maps of the window a sheet was cut out of, and how far they have come in. */
type Home = Readonly<{ picture: WebGLTexture; at: Sheet['at']; opacity: number }>;
/** What lies on one sheet, laid out for a moment: the ground behind the pieces, the wheels and the pieces themselves. */
type Laid = Readonly<{
  picture: WebGLTexture;
  home?: Home;
  opacity: number;
  /** How far everything has come from the painted pose to the one it moves in, so that nothing jumps when a sheet comes in or goes. */
  settled: number;
  /** Seconds since the sheet came in. */
  age: number;
  sheet: Sheet;
  grounds: readonly number[][];
  pieces: readonly number[][];
  /** Those of the pieces that stand before water and mist. */
  solid: readonly number[][];
}>;

export type Cutouts = Readonly<{
  /** Works out where everything on a sheet is at a moment. */
  lay(sheet: Sheet, state: Omit<Laid, 'sheet' | 'grounds' | 'pieces' | 'solid'>, shot: Shot): Laid;
  /** Paints them over the tiles. */
  paint(laid: readonly Laid[], shot: Shot): void;
  /** Writes into the maps that the paint of a piece holds still, wherever it is now, and takes its lamps and leaves along. */
  hold(laid: readonly Laid[], shot: Shot): void;
  /** Draws the outlines of what is solid, wherever it is now. */
  stand(laid: readonly Laid[], shot: Shot): void;
}>;

/** Pixels of a sheet to an 亿里: as many as the closest tiles have. */
const SHEET_SCALE = 10.24;
/**
 * What a row is to the maps, by the number its shader takes: the bare ground of a wheel, running water and wakes, open water a boat has left,
 * something solid, a boat with its lamps, what lies behind other things, where the maps go on as if they had never stood there, a spirit that is hardly there,
 * and an isle, which stands in the mist with its foot.
 */
const LAYER = { ground: 0, runs: 1, water: 2, solid: 3, boat: 4, behind: 5, ghost: 6, isle: 7 } as const;
const SOLID: ReadonlySet<number> = new Set([LAYER.solid, LAYER.boat, LAYER.isle]);
/** How the mesh of a piece gives way, by the number its shader takes: at its free end, held at its hinge, at both wings, or as a whole, as far as the wind swings it. */
const MANNER = { bends: 0, stretches: 1, wings: 2, swings: 3 } as const;
/** Radians of the waves that lie between a hinge and a free end: a spirit bends in one long wave. */
const WAVES = { cloth: 7, spirit: 4.5 } as const;
/** How many pixels of the sheet the lamps of a boat shine beyond it. */
const HALO = 26;
/** Cells of a mesh: fine enough for a piece to bend, and for a wheel to look round. */
const [BENDS, ROUND] = [[14, 14], [96, 1]] as const;
/** Vectors of four numbers that a piece and a stretch of a wheel hand to their shaders. */
const [PIECE_PARTS, RING_PARTS] = [7, 3];

/** Things cut out of the painting, each on a mesh that can turn, bend and wave. */
export function createCutouts({ gl, grain }: Readonly<{ gl: WebGL2RenderingContext; grain: WebGLTexture }>): Cutouts {
  const [painted, still, outline, ring] = [program(gl, PIECE, PAINT), program(gl, PIECE, STILL), program(gl, PIECE, OUTLINE), program(gl, RING, BAND)];

  /** A mesh over the unit square, drawn once for every row of numbers. */
  const meshOf = ([columns, rows]: readonly [number, number], parts: number) => {
    const array = gl.createVertexArray();
    gl.bindVertexArray(array);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    const strip = Array.from({ length: rows }, (_, row) => [
      0, row / rows,
      ...Array.from({ length: columns + 1 }, (__, column) => [column / columns, row / rows, column / columns, (row + 1) / rows]).flat(),
      1, (row + 1) / rows,
    ]).flat();
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(strip), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const each = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, each);
    for (let part = 0; part < parts; part += 1) {
      gl.enableVertexAttribArray(part + 1);
      gl.vertexAttribPointer(part + 1, 4, gl.FLOAT, false, parts * 16, part * 16);
      gl.vertexAttribDivisor(part + 1, 1);
    }
    return (rowsOf: readonly number[][]) => {
      gl.bindVertexArray(array);
      gl.bindBuffer(gl.ARRAY_BUFFER, each);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(rowsOf.flat()), gl.STREAM_DRAW);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, strip.length / 2, rowsOf.length);
    };
  };
  const [bending, round] = [meshOf(BENDS, PIECE_PARTS), meshOf(ROUND, RING_PARTS)];
  /** Stands for the maps of a window that is not loaded: nothing is alive there. */
  const nowhere = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, nowhere);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, 1, 1);

  const take = (used: Program, { picture, opacity }: Laid, { width, height, clock }: Shot) => {
    used.use();
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.uniform1i(used.at('picture'), 0);
    gl.uniform1i(used.at('grainMap'), 1);
    gl.uniform1f(used.at('opacity'), opacity);
    gl.uniform2f(used.at('pixels'), width, height);
    gl.uniform1f(used.at('time'), clock);
  };
  const withWind = () => {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, grain);
    gl.activeTexture(gl.TEXTURE0);
  };
  const onScreen = ({ view, width, height, ratio }: Shot) => {
    const scale = view.scale * ratio;
    return { scale, on: ([east, north]: Point): Point => [(east - view.east) * scale + width / 2, (north - view.north) * scale + height / 2] };
  };

  return {
    lay(sheet, state, shot) {
      const { scale, on } = onScreen(shot);
      const row = ({ kind, sheet: [left, top, w, h], at, hinge, end, flat = 1 }: Piece, ground: Piece['ground'], { move, tilt, root, tip, wave, phase, swell, wide }: Pose, layer: number, shown = 1) => {
        const [x, y, smaller] = ground ?? [left, top, 1];
        const [size, from, to] = [scale / SHEET_SCALE, on(hinge), on(end)];
        return [
          x, y, w / smaller, h / smaller, ...on(at), w * size, h * size, ...from, to[0] - from[0], to[1] - from[1],
          move[0] * scale, move[1] * scale, tilt, flat, root, tip, wave, phase, ...hinge, layer, shown,
          kind === 'chain' ? MANNER.stretches : kind === 'bird' ? MANNER.wings : kind === 'hanging' ? MANNER.swings : MANNER.bends, wide, swell * scale, kind === 'ghost' ? WAVES.spirit : WAVES.cloth,
        ];
      };
      const layerOf = ({ kind, runs }: Piece) => (runs || kind === 'chain' ? LAYER.runs : kind === 'boat' ? LAYER.boat : kind === 'ghost' ? LAYER.ghost : kind === 'isle' ? LAYER.isle : LAYER.solid);
      const groundOf = (piece: Piece) => {
        if (piece.kind === 'ground') return [row(piece, undefined, PAINTED, LAYER.ground)];
        return piece.ground ? [row(piece, piece.ground, PAINTED, piece.runs ? LAYER.runs : piece.kind === 'boat' ? LAYER.water : LAYER.behind)] : [];
      };
      const wakes = ({ wake, pieces }: Sheet) => (wake ? pieces.filter(({ course }) => course).map((boat) => {
        const { move, tilt, length, shown } = wakeOf(boat, state.age);
        const [,, w, h] = wake;
        const [size, [x, y]] = [length * scale, on(boat.hinge)];
        return [...wake, x, y + (size * h) / w * 0.375, size, (size * h) / w, x, y, size, 0, move[0] * scale * state.settled, move[1] * scale * state.settled, tilt, 1, 0, 0, 0, 0, ...boat.hinge, LAYER.runs, shown * state.settled, MANNER.bends, 1, 0, 0];
      }) : []);
      const pieces = sheet.pieces.filter(({ kind }) => kind !== 'ground').map((piece) => {
        const layer = layerOf(piece);
        return { layer, laid: row(piece, undefined, eased(poseOf(piece, shot.clock, state.age), state.settled), layer) };
      });
      return {
        ...state, sheet,
        // The ground behind every piece comes first: one may stand where another was painted.
        grounds: [...sheet.pieces.flatMap(groundOf), ...wakes(sheet)],
        pieces: pieces.map(({ laid }) => laid),
        solid: pieces.filter(({ layer }) => SOLID.has(layer)).map(({ laid }) => laid),
      };
    },
    paint(laid, shot) {
      if (laid.length === 0 || !painted.ready() || !ring.ready()) return;
      const { scale, on } = onScreen(shot);
      withWind();
      for (const each of laid) {
        take(painted, each, shot);
        bending(each.grounds);
        for (const { sheet: band, veil, turn, rings } of each.sheet.wheels ?? []) {
          take(ring, each, shot);
          gl.uniform4f(ring.at('band'), ...band);
          gl.uniform4f(ring.at('veil'), ...veil);
          gl.uniform1f(ring.at('turned'), (shot.clock * turn) / 60 % 1);
          const lie = ([east, north, a, b]: readonly number[]) => [...on([east, north]), a * scale, b * scale];
          round(rings.slice(1).map((outer, index) => {
            const inner = rings[index];
            return [...lie(inner), ...lie(outer), inner[4], outer[4], inner[5], outer[5]];
          }));
          take(painted, each, shot);
        }
        bending(each.pieces);
      }
    },
    hold(laid, shot) {
      if (laid.length === 0 || !still.ready()) return;
      const { scale, on } = onScreen(shot);
      withWind();
      for (const each of laid) {
        take(still, each, shot);
        const { picture, at: [east, north, half], opacity } = each.home ?? { picture: nowhere, at: each.sheet.at, opacity: 0 };
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D, picture);
        gl.activeTexture(gl.TEXTURE0);
        gl.uniform1i(still.at('home'), 2);
        gl.uniform1f(still.at('awake'), opacity);
        gl.uniform1f(still.at('halo'), HALO);
        gl.uniform3f(still.at('window'), ...on([east - half, north + half]), half * 2 * scale);
        bending([...each.grounds, ...each.pieces]);
      }
    },
    stand(laid, shot) {
      if (!outline.ready()) return;
      withWind();
      for (const each of laid) {
        if (each.solid.length === 0) continue;
        take(outline, each, shot);
        bending(each.solid);
      }
    },
  };
}

/** Land in the air, which carries what lives on it. */
const ISLES = SHEETS.flatMap(({ pieces }) => pieces).filter(({ kind, runs }) => kind === 'isle' && !runs);

/** How far the land at a spot has carried it. */
export function carriedAt(spot: Point, clock: number): Point {
  const isle = ISLES.find(({ body: [east, north, span] = [0, 0, 0] }) => Math.hypot(spot[0] - east, spot[1] - north) < span / 2);
  return isle ? poseOf({ ...isle, hinge: spot }, clock, 0).move : [0, 0];
}
