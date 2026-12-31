import { bytesOf, compute, kernelsOf } from '../../kit/gpu';
import { FINER, type Print } from './artist';
import { groupsOf, partOf, type Film } from './film';
import source from './shaders/pack.wgsl?raw';

/** Where the shader looks for what it is given. */
const BINDINGS = {
  packing: 0, sheet: 1, first: 2, between: 3, second: 4, told: 5, moves: 6, outMoves: 7, close: 8, wide: 9, far: 10,
} as const;
/** How far the way of the water spreads beyond its outline: a little, more, and most, in map units. */
const SPREADS = [8, 24, 95] as const;

/** Red, green and blue of each pixel, without the cover, which a sheet has not. */
function coloursOf(pixels: Uint8Array) {
  const count = pixels.length / 4;
  const colours = new Uint8Array(count * 3);
  for (let pixel = 0; pixel < count; pixel += 1) {
    colours[pixel * 3] = pixels[pixel * 4];
    colours[pixel * 3 + 1] = pixels[pixel * 4 + 1];
    colours[pixel * 3 + 2] = pixels[pixel * 4 + 2];
  }
  return colours;
}

/** Writes pictures down as the sheets of a film. */
export function packerOf(gpu: GPUDevice, film: Film) {
  const [colour, cover, within, east, south, shown] = (
    ['colour', 'cover', 'within', 'east', 'south', 'shown'] as const).map((part) => partOf(film, part));
  const [, , width, height] = colour;
  const [, , across, down] = east;
  const packing = gpu.createBuffer({ size: 144, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  gpu.queue.writeBuffer(packing, 0, new Float32Array([
    ...film.plain.map((value) => value / 255), width / film.ground[2],
    width / across, height / down, FINER, film.edge, film.reach,
  ]));
  gpu.queue.writeBuffer(packing, 48, new Uint32Array([colour, cover, within, east, south, shown].flat()));

  const { STORAGE_BINDING, TEXTURE_BINDING, COPY_SRC } = GPUTextureUsage;
  const paper = (pixels: readonly number[]) => (
    gpu.createTexture({ size: [...pixels], format: 'rgba8unorm', usage: STORAGE_BINDING | COPY_SRC }));
  const sheet = paper(film.size);
  const [moves, spare, close, wide, far] = [1, 2, 3, 4, 5].map(() => gpu.createTexture({
    size: [across, down], format: 'rgba32float', usage: STORAGE_BINDING | TEXTURE_BINDING,
  }));

  const kernel = kernelsOf(gpu, source, BINDINGS);
  const [packColours, packCover, gatherMoves, settleMoves, seekMoves, packMoves, packShown] = [
    'packColours', 'packCover', 'gatherMoves', 'settleMoves', 'seekMoves', 'packMoves', 'packShown',
  ].map((name) => kernel(name));
  const spreads = [close, wide, far].map((to, index) => {
    const reaches = SPREADS[index];
    return { to, aside: kernel('spreadMoves', { reaches }), downwards: kernel('spreadMoves', { reaches, down: 1 }) };
  });
  const [picture, cells] = [groupsOf(colour), groupsOf(east)];

  return {
    /** The sheet of a picture. It also tells how the water gets to the next one, which is seen best half-way. */
    pack: async (first: Print, between: Print, second: Print) => {
      const seen = { first: first.colours, between: between.colours, second: second.colours };
      compute(gpu, (pass) => {
        packColours(pass, { packing, sheet, first: first.colours }, picture);
        packCover(pass, { packing, sheet, first: first.colours, told: first.facts }, groupsOf(cover));
        gatherMoves(pass, { packing, told: between.facts, outMoves: moves }, cells);
        for (const { to, aside, downwards } of spreads) {
          aside(pass, { packing, moves, outMoves: spare }, cells);
          downwards(pass, { packing, moves: spare, outMoves: to }, cells);
        }
        settleMoves(pass, { packing, close, wide, far, outMoves: spare }, cells);
        seekMoves(pass, { packing, ...seen, moves: spare, outMoves: moves }, cells);
        packMoves(pass, { packing, sheet, moves }, cells);
        packShown(pass, { packing, sheet, ...seen, moves }, groupsOf(shown));
      });
      return coloursOf(await bytesOf(gpu, sheet));
    },
    /** A picture on the plain sea, as a file to look at. */
    show: async ({ colours }: Print) => {
      const onSea = paper([width, height]);
      compute(gpu, (pass) => { packColours(pass, { packing, sheet: onSea, first: colours }, picture); });
      const pixels = new ImageData(new Uint8ClampedArray(await bytesOf(gpu, onSea)), width);
      onSea.destroy();
      const canvas = new OffscreenCanvas(width, height);
      canvas.getContext('2d')?.putImageData(pixels, 0, 0);
      return new Uint8Array(await (await canvas.convertToBlob()).arrayBuffer());
    },
  };
}
