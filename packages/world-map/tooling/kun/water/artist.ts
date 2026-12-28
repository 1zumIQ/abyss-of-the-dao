import { RISE, TILT } from '@daoyuan/world-map/ui/tooling';
import { compute, kernelsOf } from '../../kit/gpu';
import breach from './breach';
import dive from './dive';
import { DEPTH, drawingsOf } from './drawings';
import { groupsOf, partOf, type Film, type Rectangle } from './film';
import { dropNumbers, NUMBERS, poolNumbers, puffNumbers, sheetNumbers } from './forms';
import { momentsOf, SEA_BEFORE, type Group, type Moment } from './sea';
import common from './shaders/common.wgsl?raw';
import dropping from './shaders/drops.wgsl?raw';
import finish from './shaders/finish.wgsl?raw';
import heighten from './shaders/heights.wgsl?raw';
import lighten from './shaders/lights.wgsl?raw';
import sheeting from './shaders/sheets.wgsl?raw';
import surface from './shaders/surface.wgsl?raw';
import { constants, SIZES } from './sizes';

/**
 * A picture. For each pixel the colour of the water and how much it covers; and how many of the fine pixels it goes in
 * the time that a picture is shown, how much of it is before the Kun, and how much of it is there at all.
 */
export type Print = Readonly<{ colours: GPUTexture; facts: GPUTexture }>;

/** A picture is drawn so many times finer than it is shown. */
export const FINER = 2;
/** One sees through water: so many surfaces of a sheet that lie behind one another are painted at the most. */
const DEEP = 3;
/** The shadow that a layer throws on what is behind it, a breath of ink: how far it reaches, in map units, and how dark that of a sheet and that of drops is. */
const SHADE = { far: 13, sheet: 0.32, drops: 0.12 } as const;
/** What has to be free around what is seen of a sheet and of a drop, in map units: for its shadow, and for how far its strands swing. */
const ROOM = 40;

const { ACROSS, ALONG, BENDS, CELLS_EAST, CELLS_NORTH, COARSER, HAIRS, KNOTS, MOST_DROPS, MOST_SHEETS, STRANDS } = SIZES;
/** Where the shaders look for what they are given. */
const BINDINGS = {
  scene: 0, sheets: 1, coast: 2, outGrids: 3, grids: 4, painted: 5, drops: 6,
  pools: 11, outHeights: 12, puff: 13, picture: 14, facts: 15, heights: 16,
  layer: 17, body: 18, bodyFacts: 19, outLights: 20, lights: 21, outGrain: 22, grain: 23, outHairs: 24, shade: 25, sharp: 26, out: 27, outColours: 28, outFacts: 29, hairs: 30,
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

/** Draws the sea of one moment as the map sees it: layer over layer, the farthest first. */
export async function artistOf(gpu: GPUDevice, film: Film) {
  const [, , across, down] = partOf(film, 'colour');
  const [width, height] = [across * FINER, down * FINER];
  const scale = width / film.ground[2];
  const everywhere = groupsOf([0, 0, width, height]);
  const momentAt = momentsOf({ breach, dive }[film.name], film.pace);

  // ---- What there is
  const { STORAGE, UNIFORM, COPY_DST } = GPUBufferUsage;
  const room = (numbers: number, use = STORAGE) => gpu.createBuffer({ size: Math.max(numbers, 8) * 4, usage: use | COPY_DST });
  const write = (buffer: GPUBuffer, numbers: readonly number[], first = 0) => {
    if (numbers.length > 0) gpu.queue.writeBuffer(buffer, first * 4, new Float32Array(numbers));
  };
  const scene = room(NUMBERS.scene, UNIFORM);
  // The sheets and drops now, half a picture before and half a picture later.
  const sheets = room(3 * MOST_SHEETS * NUMBERS.sheet);
  const grids = room(3 * MOST_SHEETS * ACROSS * ALONG * 4);
  const drops = room(3 * MOST_DROPS * NUMBERS.drop);
  const air = momentAt(film.begins);
  const pools = room(3 * air.pools[0].length * NUMBERS.pool);
  const puffs = air.mists.map(() => room(NUMBERS.puff, UNIFORM));

  const { RENDER_ATTACHMENT, STORAGE_BINDING, TEXTURE_BINDING } = GPUTextureUsage;
  const canvas = (format: GPUTextureFormat, usage: number, coarser = 1) => (
    gpu.createTexture({ size: [width / coarser, height / coarser], format, usage }));
  const [painted, workedOut] = [RENDER_ATTACHMENT | TEXTURE_BINDING, STORAGE_BINDING | TEXTURE_BINDING];
  const [picture, facts] = [1, 2].map(() => canvas('rgba16float', STORAGE_BINDING | RENDER_ATTACHMENT));
  /** What is told of the sea itself on a net that lies on it, seen from above: so many times finer than the net of its heights. */
  const chart = (format: GPUTextureFormat, finer = 1, deep = 1) => (
    gpu.createTexture({ size: [finer * CELLS_EAST, finer * CELLS_NORTH, deep], format, usage: workedOut }));
  // How high it stands, at each of the three moments, its light before a brush has touched it, and the hairs of the brush.
  const [heights, lights, grain, hairs] = [chart('r32float', 1, 3), chart('rgba16float'), chart('rgba16float', HAIRS), chart('rgba16float', HAIRS)];
  const surfaces = Array.from({ length: DEEP }, () => (
    { body: canvas('rgba16float', painted), bodyFacts: canvas('rgba16float', painted), depth: canvas(DEPTH, painted) }));
  const [outline, spare, shade] = [1, 2, 3].map(() => canvas('r16float', workedOut, COARSER));
  const coast = await landOf(gpu, film);
  /** Before anything is painted nothing is nearer than what comes. */
  const nothing = canvas(DEPTH, painted);
  {
    const work = gpu.createCommandEncoder();
    work.beginRenderPass({
      colorAttachments: [], depthStencilAttachment: { view: nothing.createView(), depthClearValue: 0, depthLoadOp: 'clear', depthStoreOp: 'store' },
    }).end();
    gpu.queue.submit([work.finish()]);
  }

  // ---- What is done with it
  const source = constants + [common, sheeting, dropping, heighten, lighten, surface, finish].join('\n');
  const kernel = kernelsOf(gpu, source, BINDINGS);
  const [layStrands, layHeights, layLights, layGrain, drawHairs, paintMist, findOutline, layOver, show] = [
    'layStrands', 'layHeights', 'layLights', 'layGrain', 'drawHairs', 'paintMist', 'findOutline', 'layOver', 'show',
  ].map((name) => kernel(name));
  const [aside, downwards] = [kernel('soften', { far: SHADE.far }), kernel('soften', { far: SHADE.far, down: 1 })];
  const drawing = drawingsOf(gpu, source, BINDINGS);
  const onto = [surfaces[0].body, surfaces[0].bodyFacts];
  const sea = film.bare ? drawing('seaCorner', 'showForm', onto, { scene, heights }) : drawing('seaCorner', 'paintSea', onto, { scene, coast, pools, heights, lights, hairs });
  const passes = surfaces.map((_, index) => {
    const above = index === 0 ? nothing : surfaces[index - 1].depth;
    return {
      sheet: drawing('sheetCorner', 'paintSheet', onto, { scene, sheets, grids, heights, painted: above }),
      drops: drawing('dropCorner', 'paintDrop', onto, { scene, drops, painted: above }),
    };
  });

  const record = (work: GPUCommandEncoder, use: (pass: GPUComputePassEncoder) => void) => {
    const pass = work.beginComputePass();
    use(pass);
    pass.end();
  };
  /** The part of the picture on which something is seen, with some room around it. */
  const partSeen = ({ sheet, drops: flying }: Group): Rectangle => {
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    const takes = (east: number, north: number, up: number, more: number) => {
      const x = width / 2 + (east - film.ground[0]) * scale;
      const y = height / 2 - (TILT * north + RISE * up - film.ground[1]) * scale;
      [left, right] = [Math.min(left, x - more * scale), Math.max(right, x + more * scale)];
      [top, bottom] = [Math.min(top, y - more * scale), Math.max(bottom, y + more * scale)];
    };
    for (const strand of sheet?.net ?? []) for (const [east, north, up] of strand) takes(east, north, up, ROOM);
    for (const { spine } of flying) for (const [east, north, up] of spine) takes(east, north, up, ROOM);
    // It begins and ends with a pixel of the shadow.
    [left, top] = [left, top].map((edge) => Math.max(0, Math.floor(edge / COARSER) * COARSER));
    [right, bottom] = [Math.min(width, Math.ceil(right / COARSER) * COARSER), Math.min(height, Math.ceil(bottom / COARSER) * COARSER)];
    return [left, top, Math.max(0, right - left), Math.max(0, bottom - top)];
  };

  /** Paints a group, one surface behind the other, and lays these over the picture, the farthest first. */
  const paint = (work: GPUCommandEncoder, { near, sheet, drops: flying }: Group, part: Rectangle, own: number, firstDrop: number) => {
    const layer = gpu.createBuffer({ size: NUMBERS.layer * 4, usage: UNIFORM | COPY_DST });
    gpu.queue.writeBuffer(layer, 0, new Uint32Array(part));
    const [, north, up] = sheet?.net[STRANDS / 2][KNOTS / 2] ?? flying[0].spine[0];
    write(layer, [near ? 1 : 0, sheet ? SHADE.sheet : SHADE.drops, TILT * up - RISE * north], part.length);
    const [groups, coarse] = [groupsOf(part), groupsOf([0, 0, part[2] / COARSER, part[3] / COARSER])];
    const seen = surfaces.slice(0, sheet ? Math.min(sheet.deep, DEEP) : 1);
    seen.forEach(({ body, bodyFacts, depth }, index) => {
      const pass = work.beginRenderPass({
        colorAttachments: [body, bodyFacts].map((one) => ({ view: one.createView(), loadOp: 'clear', storeOp: 'store' })),
        depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
      });
      pass.setScissorRect(...part);
      if (sheet) passes[index].sheet(pass).draw(2 * ALONG, ACROSS - 1, 0, own * (ACROSS - 1));
      if (flying.length > 0) passes[index].drops(pass).draw(2 * (BENDS + 1), flying.length, 0, firstDrop);
      pass.end();
    });
    for (const { body, bodyFacts } of [...seen].reverse()) {
      record(work, (pass) => {
        findOutline(pass, { layer, body, out: outline }, coarse);
        aside(pass, { scene, layer, sharp: outline, out: spare }, coarse);
        downwards(pass, { scene, layer, sharp: spare, out: shade }, coarse);
        layOver(pass, { scene, coast, layer, picture, facts, body, bodyFacts, shade }, groups);
      });
    }
    return layer;
  };

  const clears = (one: GPUTexture) => ({ view: one.createView(), loadOp: 'clear', storeOp: 'store' }) as const;
  /** Paints the sea itself, on which all else stands, or once more what of it is before the Kun. */
  const paintSea = (work: GPUCommandEncoder, near: boolean) => {
    const layer = gpu.createBuffer({ size: NUMBERS.layer * 4, usage: UNIFORM | COPY_DST });
    gpu.queue.writeBuffer(layer, 0, new Uint32Array([0, 0, width, height]));
    write(layer, [near ? 1 : 0, 0, 0, 1], 4);
    const [{ body, bodyFacts, depth }] = surfaces;
    const pass = work.beginRenderPass({
      colorAttachments: [body, bodyFacts].map(clears), depthStencilAttachment: { view: depth.createView(), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'store' },
    });
    sea(pass).draw(2 * CELLS_EAST, CELLS_NORTH - 1, 0, near ? CELLS_NORTH : 0);
    pass.end();
    record(work, (over) => { layOver(over, { scene, coast, layer, picture, facts, body, bodyFacts, shade }, everywhere); });
    return layer;
  };

  /** Tells the shaders all that there is at a moment, and gives where in it the sheet and the drops of each group stand. */
  const tell = (time: number, now: Moment) => {
    const [, east, wide, before, aside, clings] = now.waist ?? [0, 0, 0, 0, 0, 0];
    write(scene, [width, height, scale, time, ...film.ground, film.pace, clings, 0, 0, east, wide, before, aside]);
    let [sheetsSo, dropsSo] = [0, 0];
    const places = now.groups[0].map(({ sheet, drops: flying }) => {
      const place = { own: sheetsSo, firstDrop: dropsSo };
      sheetsSo += sheet ? 1 : 0;
      dropsSo += flying.length;
      return place;
    });
    if (sheetsSo > MOST_SHEETS || dropsSo > MOST_DROPS) throw new Error(`There are ${sheetsSo} sheets and ${dropsSo} drops after ${time} seconds, which are too many`);
    now.groups.forEach((all, moment) => {
      write(sheets, all.flatMap(({ sheet }) => (sheet ? sheetNumbers(sheet) : [])), moment * MOST_SHEETS * NUMBERS.sheet);
      write(drops, all.flatMap(({ drops: flying }) => flying.flatMap(dropNumbers)), moment * MOST_DROPS * NUMBERS.drop);
    });
    write(pools, now.pools.flat().flatMap(poolNumbers));
    now.mists.forEach(({ puff }, index) => { write(puffs[index], puffNumbers(puff)); });
    return { places, count: sheetsSo };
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
      const { places, count } = tell(time, now);
      compute(gpu, (pass) => {
        const [cells, fine] = [1, HAIRS].map((finer) => groupsOf([0, 0, finer * CELLS_EAST, finer * CELLS_NORTH]));
        layHeights(pass, { scene, pools, outHeights: heights }, [...cells, 3]);
        layLights(pass, { scene, pools, heights, outLights: lights }, cells);
        layGrain(pass, { scene, pools, heights, outGrain: grain }, fine);
        drawHairs(pass, { grain, outHairs: hairs }, fine);
        if (count > 0) layStrands(pass, { sheets, outGrids: grids }, [1, count, 3]);
      });

      const work = gpu.createCommandEncoder();
      const used: GPUBuffer[] = [];
      // Nothing is left of the last picture.
      work.beginRenderPass({ colorAttachments: [picture, facts].map(clears) }).end();
      const seas = [false, true].filter((near) => !near || now.waist)
        .map((near) => ({ order: near ? SEA_BEFORE : -Infinity, lay: () => { used.push(paintSea(work, near)); } }));
      const groupOf = (group: Group, index: number) => ({ order: group.order, lay: () => {
        const part = partSeen(group);
        if (part[2] > 0 && part[3] > 0) used.push(paint(work, group, part, places[index].own, places[index].firstDrop));
      } });
      const mistOf = ({ order, puff: { strong } }: Moment['mists'][number], index: number) => ({ order, lay: () => {
        if (strong > 0) record(work, (pass) => { paintMist(pass, { scene, coast, puff: puffs[index], picture }, everywhere); });
      } });
      const all = [...seas, ...(film.bare ? [] : [...now.groups[0].map(groupOf), ...now.mists.map(mistOf)])].sort((one, other) => one.order - other.order);
      for (const { lay } of all) lay();
      record(work, (pass) => {
        const { colours: outColours, facts: outFacts } = print;
        show(pass, { picture, facts, outColours, outFacts }, groupsOf([0, 0, across, down]));
      });
      gpu.queue.submit([work.finish()]);
      for (const layer of used) layer.destroy();
    },
  };
}
