import { RISE, TILT } from '@daoyuan/world-map/ui/tooling';
import { compute, kernelsOf } from '../../kit/gpu';
import breach from './breach';
import { BRUSHES } from './brushes';
import dive from './dive';
import { DEPTH, drawingsOf, heldBy } from './drawings';
import { groupsOf, partOf, type Film, type Rectangle } from './film';
import {
  brushNumbers, darkNumbers, dropNumbers, fanNumbers, NUMBERS, puffNumbers, ringNumbers, type Fan,
} from './forms';
import { momentsOf, type Moment } from './sea';
import common from './shaders/common.wgsl?raw';
import finish from './shaders/finish.wgsl?raw';
import foamed from './shaders/foam.wgsl?raw';
import sheets from './shaders/sheets.wgsl?raw';
import strands from './shaders/strands.wgsl?raw';
import surface from './shaders/surface.wgsl?raw';
import { constants, SIZES } from './sizes';

/**
 * A picture. For each pixel the colour of the water and how much it covers; and how many of the fine pixels it goes in
 * the time that a picture is shown, how much of it is before the Kun, and how much of it is there at all.
 */
export type Print = Readonly<{ colours: GPUTexture; facts: GPUTexture }>;

/** A picture is drawn so many times finer than it is shown. */
export const FINER = 2;
/** How far foam melts together, close to it and farther off, and how far the shadow of a wave reaches, in map units. */
const SOFT = { close: 1.7, wide: 4.6, shade: 11 } as const;
/** The place of the drops behind the Kun and of those before it among the waves. */
const SPRAY = [900, 3000] as const;

const { ACROSS, ALONG, BENDS, CLAWS, GRAINS, HEADS, KINDS, MOST_DROPS, MOST_STROKES, MOST_WAVES } = SIZES;
/** Where the shaders look for what they are given. */
const BINDINGS = {
  scene: 0, fans: 1, coast: 2,
  outFlats: 3, flats: 4, outGrids: 5, grids: 6,
  brushes: 7,
  outBeads: 8, beads: 9, drops: 10,
  darks: 11, rings: 12, puffs: 13, picture: 14, facts: 15,
  outParts: 16, layer: 17, body: 18, bodyFacts: 19, bodyDepth: 20, foam: 21, foamFacts: 22,
  close: 23, wide: 24, shade: 25, sharp: 26, out: 27, outColours: 28, outFacts: 29,
} as const;

/** How near the land is that hides water, as `coast.py` has worked it out for a ground of the same proportions. */
async function landOf(gpu: GPUDevice, { name, coast, ground: [, , across, down] }: Film) {
  const told = await fetch(coast);
  if (!told.ok) throw new Error(`Nobody knows yet where the land hides this sea: run kun/coast.py ${name} first`);
  const near = new Float32Array(await told.arrayBuffer());
  const width = Math.round(Math.sqrt((near.length * across) / down));
  const size = [width, near.length / width];
  const land = gpu.createTexture({
    size, format: 'r32float', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  gpu.queue.writeTexture({ texture: land }, near, { bytesPerRow: width * 4 }, size);
  return land;
}

/** Draws the sea of one moment as the map sees it: wave over wave, the farthest first. */
export async function artistOf(gpu: GPUDevice, film: Film) {
  const [, , across, down] = partOf(film, 'colour');
  const [width, height] = [across * FINER, down * FINER];
  const everywhere = groupsOf([0, 0, width, height]);
  const momentAt = momentsOf({ breach, dive }[film.name], film.pace);

  // ---- What there is
  const { STORAGE, UNIFORM, COPY_DST, COPY_SRC } = GPUBufferUsage;
  const room = (numbers: number, use = STORAGE) => (
    gpu.createBuffer({ size: numbers * 4, usage: use | COPY_DST | COPY_SRC }));
  const write = (buffer: GPUBuffer, numbers: readonly number[], first = 0) => {
    gpu.queue.writeBuffer(buffer, first * 4, new Float32Array(numbers));
  };
  const [scene, brushes] = [room(NUMBERS.scene, UNIFORM), room(KINDS * NUMBERS.brush, UNIFORM)];
  write(brushes, BRUSHES.flatMap(brushNumbers));
  // The waves now, half a picture before and half a picture later, and their strands: not yet folded, and folded.
  const fans = room(3 * MOST_WAVES * NUMBERS.fan);
  const [flats, grids] = [1, 2].map(() => room(3 * MOST_WAVES * ACROSS * ALONG * 4));
  // The beads of all waves, and those of the drops on both sides of the Kun as if they were two waves more.
  const beads = room((MOST_WAVES + 2) * GRAINS * NUMBERS.bead);
  const drops = room(2 * MOST_DROPS * NUMBERS.drop);
  const parts = room((MOST_WAVES + 2) * 4);
  const layers = Array.from({ length: MOST_WAVES + 2 }, () => room(NUMBERS.layer, UNIFORM));
  // There are always as many of these as the sea has.
  const air = momentAt(film.begins);
  const [darks, rings] = [room(air.darks.length * NUMBERS.dark), room(air.rings.length * NUMBERS.ring)];
  const washes = air.washes.map(({ puffs }) => room(puffs.length * NUMBERS.puff));

  const { RENDER_ATTACHMENT, STORAGE_BINDING, TEXTURE_BINDING } = GPUTextureUsage;
  const canvas = (format: GPUTextureFormat, usage: number) => (
    gpu.createTexture({ size: [width, height], format, usage }));
  const [painted, workedOut] = [RENDER_ATTACHMENT | TEXTURE_BINDING, STORAGE_BINDING | TEXTURE_BINDING];
  // The picture so far, and a wave with its foam before that is laid over it.
  const [picture, facts] = [1, 2].map(() => canvas('rgba16float', STORAGE_BINDING));
  const [body, bodyFacts, foamFacts] = [1, 2, 3].map(() => canvas('rgba16float', painted));
  const foam = canvas('rg16float', painted);
  const [bodyDepth, foamDepth] = [1, 2].map(() => canvas(DEPTH, painted));
  const [outline, spare, close, wide, shade] = [1, 2, 3, 4, 5].map(() => canvas('r16float', workedOut));
  const coast = await landOf(gpu, film);

  // ---- What is done with it
  const source = constants + [common, strands, sheets, foamed, surface, finish].join('\n');
  const kernel = kernelsOf(gpu, source, BINDINGS);
  const [layStrands, foldSheets, makeFoam, drawOutDrops, findParts] = [
    'layStrands', 'foldSheets', 'makeFoam', 'drawOutDrops', 'findParts',
  ].map((name) => kernel(name));
  const [paintSurface, paintMist, findOutline, layOver, show] = [
    'paintSurface', 'paintMist', 'findOutline', 'layOver', 'show',
  ].map((name) => kernel(name));
  const softens = ([
    [foam, close, SOFT.close], [foam, wide, SOFT.wide], [outline, shade, SOFT.shade],
  ] as const).flatMap(([from, to, far]) => [
    { soften: kernel('soften', { far }), sharp: from, out: spare },
    { soften: kernel('soften', { far, down: 1 }), sharp: spare, out: to },
  ]);
  const drawing = drawingsOf(gpu, source, BINDINGS);
  const drawSheet = drawing('sheetCorner', 'paintSheet', [body, bodyFacts], { scene, fans, grids });
  const drawStrokes = drawing('strokeCorner', 'paintStroke', [body, bodyFacts], { scene, fans, grids, brushes }, true);
  const drawCap = drawing('sheetCorner', 'paintCap', [foam, foamFacts], { scene, fans, grids });
  const drawBeads = drawing('beadCorner', 'paintBead', [foam, foamFacts], { scene, beads });

  /** Tells the shaders all that there is at a moment. */
  const tell = (time: number, now: Moment) => {
    write(scene, [width, height, width / film.ground[2], time, ...film.ground, film.pace]);
    now.fans.forEach((all, moment) => { write(fans, all.flatMap(fanNumbers), moment * MOST_WAVES * NUMBERS.fan); });
    const flying = new Float32Array(2 * MOST_DROPS * NUMBERS.drop);
    now.drops.forEach((all, side) => all.forEach((drop, index) => {
      // 0 belongs to nothing, and 1 to the sheet of a wave.
      flying.set(dropNumbers(drop, 2 + side * now.drops[0].length + index), (side * MOST_DROPS + index) * NUMBERS.drop);
    }));
    gpu.queue.writeBuffer(drops, 0, flying);
    write(darks, now.darks.flatMap(darkNumbers));
    write(rings, now.rings.flatMap(ringNumbers));
    now.washes.forEach(({ puffs }, index) => { write(washes[index], puffs.flatMap(puffNumbers)); });
  };
  /** Lays out the strands of so many waves, their foam and the drops, and finds where in the picture each is seen. */
  const shape = async (waves: number) => {
    compute(gpu, (pass) => {
      layStrands(pass, { fans, outFlats: flats }, [1, waves, 3]);
      foldSheets(pass, { fans, flats, outGrids: grids }, [ACROSS, waves, 3]);
      makeFoam(pass, { scene, fans, grids, outBeads: beads }, [Math.ceil((CLAWS + HEADS) / 8), waves]);
      drawOutDrops(pass, { scene, drops, outBeads: beads }, [MOST_DROPS, 2]);
      findParts(pass, { scene, grids, beads, outParts: parts }, [MOST_WAVES + 2, 1]);
    });
    const seen = new Uint32Array(await heldBy(gpu, parts));
    return layers.map((_, own) => [...seen.subarray(own * 4, own * 4 + 4)] as unknown as Rectangle);
  };

  type Pictures = Readonly<{ colours: readonly GPUTexture[]; depth: GPUTexture }>;
  type Draw = (pass: GPURenderPassEncoder) => void;
  /** Draws onto two empty pictures at once, within a part of them. */
  const onto = (work: GPUCommandEncoder, { colours, depth }: Pictures, part: Rectangle, draw: Draw) => {
    const pass = work.beginRenderPass({
      colorAttachments: colours.map((one) => ({ view: one.createView(), loadOp: 'clear', storeOp: 'store' })),
      depthStencilAttachment: {
        view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store',
      },
    });
    pass.setScissorRect(...part);
    draw(pass);
    pass.end();
  };
  const record = (work: GPUCommandEncoder, use: (pass: GPUComputePassEncoder) => void) => {
    const pass = work.beginComputePass();
    use(pass);
    pass.end();
  };
  /**
   * Paints a wave, its body, stroke upon stroke, and its foam, and lays that over the picture. Without a `fan` it is
   * drops, which are foam and nothing else.
   */
  const paint = (work: GPUCommandEncoder, own: number, part: Rectangle, order: number, fan?: Fan) => {
    const strips = [2 * ALONG, ACROSS - 1, 0, own * (ACROSS - 1)] as const;
    onto(work, { colours: [body, bodyFacts], depth: bodyDepth }, part, (pass) => {
      if (!fan) return;
      drawSheet(pass).draw(...strips);
      drawStrokes(pass);
      BRUSHES.forEach(({ many }, kind) => {
        // A wall is as wide as three waves.
        pass.draw(2 * (BENDS + 1), fan.stands === 'as wall' ? 3 * many : many, 0, (own * KINDS + kind) * MOST_STROKES);
      });
    });
    onto(work, { colours: [foam, foamFacts], depth: foamDepth }, part, (pass) => {
      if (fan) drawCap(pass).draw(...strips);
      drawBeads(pass).draw(4, GRAINS, 0, own * GRAINS);
    });

    const layer = layers[own];
    const ends = fan ? [fan.outer[0], fan.outer[3], fan.inner[0], fan.inner[3]] : [];
    const near = ends.reduce((sum, [, north, up]) => sum + (TILT * up - RISE * north) / ends.length, 0);
    gpu.queue.writeBuffer(layer, 0, new Uint32Array(part));
    write(layer, [fan?.hue ?? 0, order >= 1000 ? 1 : 0, near], part.length);
    const groups = groupsOf(part);
    record(work, (pass) => {
      findOutline(pass, { layer, body, foam, out: outline }, groups);
      for (const { soften, sharp, out } of softens) soften(pass, { scene, layer, sharp, out }, groups);
      layOver(pass, {
        scene, coast, layer, picture, facts, body, bodyFacts, bodyDepth, foam, foamFacts, close, wide, shade,
      }, groups);
    });
  };

  return {
    /** Paper for a picture. */
    paper: (): Print => {
      const paper = () => gpu.createTexture({ size: [across, down], format: 'rgba32float', usage: workedOut });
      return { colours: paper(), facts: paper() };
    },
    /** Draws what is seen so many seconds after the press. */
    draw: async (time: number, print: Print) => {
      const now = momentAt(time);
      const waves = now.fans[0];
      if (waves.length > MOST_WAVES || now.drops.some(({ length }) => length > MOST_DROPS)) {
        throw new Error(`There are too many waves or drops after ${time} seconds`);
      }
      tell(time, now);
      const seen = await shape(waves.length);

      const work = gpu.createCommandEncoder();
      record(work, (pass) => { paintSurface(pass, { scene, coast, darks, rings, picture, facts }, everywhere); });
      const layerOf = (own: number, order: number, fan?: Fan) => ({ order, lay: () => {
        if (seen[own][2] > 0) paint(work, own, seen[own], order, fan);
      } });
      const washOf = ({ before, puffs }: Moment['washes'][number], index: number) => ({ order: before, lay: () => {
        if (puffs.every(({ strong }) => strong <= 0)) return;
        record(work, (pass) => { paintMist(pass, { scene, coast, puffs: washes[index], picture }, everywhere); });
      } });
      const all = [
        ...waves.map((fan, own) => layerOf(own, fan.order, fan)), ...now.washes.map(washOf),
        ...SPRAY.map((order, side) => layerOf(MOST_WAVES + side, order)),
      ].sort((one, other) => one.order - other.order);
      for (const { lay } of all) lay();
      record(work, (pass) => {
        const { colours: outColours, facts: outFacts } = print;
        show(pass, { picture, facts, outColours, outFacts }, groupsOf([0, 0, across, down]));
      });
      gpu.queue.submit([work.finish()]);
    },
  };
}
