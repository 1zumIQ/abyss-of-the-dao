import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import { createPlanes, createTargets, levelsOf, sideOf, staticBuffers, STRIP, type Device, type Graphics, type Mesh, type RecordedDraw, type Rows, type Shares, type Stream, type Texture } from '../device';
import { createOnDemand } from '../on-demand';
import { PACKED_BYTES } from '../packing';
import { AT_ONCE, FRAME_PLACES, lengthOf, PIPELINES, PLACES, ROWS, TARGETS, type Pipeline, type Plane, type PlaneName, type RowName, type TargetName } from '../pipelines';
import { shadersOf, STAGES, type Stage } from '../shaders/source';
import './globals';
import { createKeptScene } from './kept-scene';
import { createLevels, type Squares } from './levels';
import { createMist } from './mist';
import { createPacking } from './packing';
import { requestGpu } from './request';
import { createResizing } from './resizing';
import { createScreens } from './screens';
import { createMaking } from './when-made';

type Buffer = Readonly<{ stride: number; /** Without one every draw brings its own rows. */ buffer?: GPUBuffer; rows: number }>;
type Made = Readonly<{ vertices: Buffer; instances?: Buffer }>;
type Target = Readonly<{
  textures: readonly GPUTexture[];
  attachments: readonly GPURenderPassColorAttachment[];
  levels: readonly ((pass: GPUComputePassEncoder, changed?: Squares) => void)[];
}>;
/** All that the painting is made on at one size. */
type Easel = Readonly<{
  pixels: readonly number[];
  targets: Readonly<Record<TargetName, Target>>;
  /** What its planes hold, and the bind groups in which they are read. */
  views: ReadonlyMap<Texture, GPUTextureView>;
  groups: Branch;
  mist: ReturnType<ReturnType<typeof createMist>['on']>;
  /** Where the painting is finished if it has fewer pixels than the canvas, and what brings it there. */
  small?: Readonly<{ texture: GPUTexture; enlarge: (pass: GPURenderPassEncoder) => void }>;
}>;
/** The bind groups of lists of textures that begin alike. It goes with the textures. */
type Branch = { group?: GPUBindGroup; readonly next: WeakMap<Texture, Branch> };

const BYTES = Float32Array.BYTES_PER_ELEMENT;
const FORMATS = { colour: 'rgba8unorm', grey: 'r8unorm', fine: 'rgba16float' } as const satisfies Record<Plane['format'], GPUTextureFormat>;
const OVER: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' };
const BRIGHTEST: GPUBlendComponent = { operation: 'max', srcFactor: 'one', dstFactor: 'one' };
const LIFTS: GPUBlendComponent = { srcFactor: 'dst', dstFactor: 'one' };
const BLENDS: Readonly<Record<(typeof PIPELINES)[Pipeline]['blend'], GPUBlendState | undefined>> = {
  over: { color: OVER, alpha: OVER },
  mixed: { color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' }, alpha: OVER },
  brightest: { color: BRIGHTEST, alpha: BRIGHTEST },
  lifts: { color: LIFTS, alpha: LIFTS },
  replace: undefined,
};
/** The bind groups of a pipeline: what holds for a whole frame, what it reads pictures from, and the numbers of one draw. */
const [FRAME_GROUP, TEXTURES_GROUP, NUMBERS_GROUP] = [0, 1, 2];
/** Where the time stands among the numbers of a frame. */
const TIME = FRAME_PLACES.places.find(({ name }) => name === 'time')!.from;
const planesOf = (name: TargetName) => Object.entries<Plane>(TARGETS[name].planes);
/** The most numbers that any draw brings. A bind group shows as many of them to every shader. */
const LARGEST = Math.max(...Object.values(PLACES).map(({ length }) => length)) * BYTES;

/** The attributes of a buffer, laid down after those that are there already. */
function layoutOf(row: RowName, first: number, stepMode: GPUVertexStepMode): GPUVertexBufferLayout {
  let offset = 0;
  const attributes = ROWS[row].map((size, index) => {
    const attribute = { shaderLocation: first + index, offset, format: size === 1 ? 'float32' : `float32x${size}` } satisfies GPUVertexAttribute;
    offset += size * BYTES;
    return attribute;
  });
  return { arrayStride: offset, stepMode, attributes };
}

function createDevice(gpu: GPUDevice, canvas: HTMLCanvasElement | OffscreenCanvas, context: GPUCanvasContext, life: Lifetime): Device {
  const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device: gpu, format: canvasFormat, alphaMode: 'opaque' });
  const linear = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;
  const [clamped, tiled] = [gpu.createSampler(linear), gpu.createSampler({ ...linear, addressModeU: 'repeat', addressModeV: 'repeat' })];
  const [resizing, levels] = [createResizing(gpu, clamped), createLevels(gpu, clamped)];

  const visibility = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT | GPUShaderStage.COMPUTE;
  const frameLayout = gpu.createBindGroupLayout({ entries: [{ binding: 0, visibility, buffer: {} }, { binding: 1, visibility, sampler: {} }, { binding: 2, visibility, sampler: {} }] });
  const numbersLayout = gpu.createBindGroupLayout({ entries: [{ binding: 0, visibility, buffer: { hasDynamicOffset: true } }] });
  /** Pipelines that read as many pictures share a layout, so a bind group stays when the next one reads the same. */
  const texturesLayouts = new Map<number, GPUBindGroupLayout>();
  const texturesLayoutOf = (count: number) => {
    const layout = texturesLayouts.get(count) ?? gpu.createBindGroupLayout({ entries: Array.from({ length: count }, (_, binding) => ({ binding, visibility, texture: {} })) });
    texturesLayouts.set(count, layout);
    return layout;
  };
  const layoutsOf = (name: Pipeline) => [frameLayout, texturesLayoutOf(PIPELINES[name].textures.length), numbersLayout];

  const { whenMade, refused } = createMaking(life);
  // Nothing shows before these are there, so the driver begins with them.
  const packing = createPacking(gpu, whenMade);
  const mist = createMist(gpu, layoutsOf('haze'), FORMATS.fine, whenMade);
  const screenOf = createScreens(gpu, clamped, FORMATS.colour);

  let stages: Readonly<Partial<Record<Pipeline, Stage>>> = STAGES;
  const wonders = createOnDemand(life, () => import('../shaders/wonders'), ({ WONDERS }) => { stages = { ...STAGES, ...WONDERS }; });
  /** Those that were asked for, and those of them that are there. */
  const [asked, pipelines] = [new Set<Pipeline>(), new Map<Pipeline, GPURenderPipeline>()];
  function pipelineOf(name: Pipeline): GPURenderPipeline | undefined {
    if (asked.has(name)) return pipelines.get(name);
    const stage = stages[name];
    if (!stage) {
      wonders.ask();
      return undefined;
    }
    asked.add(name);
    const { on, blend, vertices, instances }: (typeof PIPELINES)[Pipeline] & { instances?: RowName } = PIPELINES[name];
    const module = gpu.createShaderModule({ label: name, code: shadersOf(name, 'north', stage) });
    const formats = on === 'canvas' || on === 'signs' ? [canvasFormat] : planesOf(on).map(([, { format }]) => FORMATS[format]);
    const made = gpu.createRenderPipelineAsync({
      label: name,
      layout: gpu.createPipelineLayout({ bindGroupLayouts: layoutsOf(name) }),
      vertex: { module, buffers: [layoutOf(vertices, 0, 'vertex'), ...(instances ? [layoutOf(instances, ROWS[vertices].length, 'instance')] : [])] },
      fragment: { module, targets: formats.map((format) => ({ format, blend: BLENDS[blend] })) },
      primitive: { topology: 'triangle-strip' },
    });
    whenMade(name, made, (pipeline) => { pipelines.set(name, pipeline); });
    return undefined;
  }
  // A compute shader gathers the mist.
  const isReady = (name: Pipeline) => (name === 'haze' ? mist.ready : pipelineOf(name) !== undefined);
  // The driver compiles all of them in the background, so that most of it is done when the first pictures have arrived.
  for (const name of AT_ONCE) isReady(name);
  const keptScene = createKeptScene(gpu, layoutsOf('scene'), canvasFormat, whenMade);

  const [views, meshes] = [new WeakMap<Texture, GPUTextureView>(), new WeakMap<Mesh, Made>()];
  const planes = createPlanes();
  let easels: Readonly<Record<keyof Shares, Easel>> | undefined;

  function textureOf(made: GPUTexture): Texture {
    const texture: Texture = { release() { made.destroy(); } };
    views.set(texture, made.createView());
    return texture;
  }
  /** The bind group of a list of textures, which is made only once. */
  function groupOf(easel: Easel, textures: readonly Texture[]): GPUBindGroup {
    let branch = easel.groups;
    for (const texture of textures) {
      let next = branch.next.get(texture);
      if (!next) {
        next = { next: new WeakMap() };
        branch.next.set(texture, next);
      }
      branch = next;
    }
    return branch.group ??= gpu.createBindGroup({ layout: texturesLayoutOf(textures.length), entries: textures.flatMap((texture, binding) => {
      const resource = easel.views.get(texture) ?? views.get(texture);
      return resource ? [{ binding, resource }] : [];
    }) });
  }

  /** A buffer that is written once a frame, and made anew when a frame brings more than it holds. */
  function upload(usage: number, onRenew: (buffer: GPUBuffer) => void = () => {}) {
    let buffer: GPUBuffer | undefined;
    return (data: Float32Array, spare = 0) => {
      const size = data.byteLength + spare;
      if (!buffer || buffer.size < size) {
        buffer?.destroy();
        buffer = gpu.createBuffer({ size: Math.max(65_536, size * 2), usage: usage | GPUBufferUsage.COPY_DST });
        onRenew(buffer);
      }
      if (data.length > 0) gpu.queue.writeBuffer(buffer, 0, data);
      return buffer;
    };
  }
  let [frameGroup, numbersGroup]: (GPUBindGroup | null)[] = [null, null];
  const uploadNumbers = upload(GPUBufferUsage.UNIFORM, (buffer) => {
    frameGroup = gpu.createBindGroup({ layout: frameLayout, entries: [{ binding: 0, resource: { buffer, size: FRAME_PLACES.length * BYTES } }, { binding: 1, resource: clamped }, { binding: 2, resource: tiled }] });
    numbersGroup = gpu.createBindGroup({ layout: numbersLayout, entries: [{ binding: 0, resource: { buffer, size: LARGEST } }] });
  });
  let areasGroup: GPUBindGroup | undefined;
  const uploadStreams = upload(GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE, (buffer) => { areasGroup = levels.areasOf(buffer); });

  const uploadRows = staticBuffers((data) => {
    const buffer = gpu.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(buffer, 0, data);
    return buffer;
  });

  function bufferOf({ row, data }: Rows): Buffer {
    const stride = lengthOf(row);
    return data ? { stride, buffer: uploadRows(data), rows: data.length / stride } : { stride, rows: 0 };
  }

  /** The pictures of a target, for later passes to read. */
  function picturesOf(name: TargetName, pixels: readonly number[]): Target {
    const size = pixels.map((side) => sideOf(side, TARGETS[name].scale));
    const textures = planesOf(name).map(([label, { format, levels: coarser = 0 }]) => gpu.createTexture({
      label, size, format: FORMATS[format], mipLevelCount: Math.min(coarser + 1, levelsOf(size[0], size[1])),
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | (coarser > 0 || name === 'mist' ? GPUTextureUsage.STORAGE_BINDING : 0),
    }));
    return { textures, levels: textures.filter(({ mipLevelCount }) => mipLevelCount > 1).map(levels.of), attachments: planesOf(name).map(([, { clear }], index) => ({ view: textures[index].createView({ mipLevelCount: 1 }), clearValue: [...clear], loadOp: 'clear', storeOp: 'store' })) };
  }

  function easelOf(share: number): Easel {
    const pixels = [canvas.width, canvas.height].map((side) => sideOf(side, share));
    const held = new Map<Texture, GPUTextureView>();
    const targets = createTargets((name) => {
      const target = picturesOf(name, pixels);
      for (const [index, [plane]] of planesOf(name).entries()) held.set(planes[plane as PlaneName], target.textures[index].createView());
      return target;
    });
    const texture = share < 1 ? gpu.createTexture({ label: 'small', size: pixels, format: canvasFormat, usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING }) : undefined;
    return {
      pixels, targets, views: held, groups: { next: new WeakMap() }, mist: mist.on(targets.mist.textures),
      small: texture && { texture, enlarge: resizing.resized(texture) },
    };
  }
  function strip() {
    for (const { targets, small } of new Set(Object.values(easels ?? {}))) {
      for (const { textures } of Object.values(targets)) for (const texture of textures) texture.destroy();
      small?.texture.destroy();
    }
    easels = undefined;
    keptScene.strip();
  }

  /** Draws with the streams of a frame, each with its own or all `through` one. */
  function drawAll(pass: GPURenderPassEncoder, easel: Easel, draws: readonly RecordedDraw[], streamed: GPUBuffer, through?: Stream) {
    pass.setBindGroup(FRAME_GROUP, frameGroup);
    // What is set already stays: many draws in a row share a pipeline, their pictures or their mesh.
    let [lastPipeline, lastGroup]: [GPURenderPipeline?, GPUBindGroup?] = [];
    const buffers: (GPUBuffer | undefined)[] = [];
    const bind = (slot: number, { buffer, stride, rows }: Buffer, stream?: Stream) => {
      if (buffer) {
        if (buffers[slot] !== buffer) pass.setVertexBuffer(slot, buffer);
      } else if (stream) pass.setVertexBuffer(slot, streamed, stream.from * BYTES, stream.length * BYTES);
      buffers[slot] = buffer;
      return buffer ? rows : (stream?.length ?? 0) / stride;
    };
    for (const { pipeline: name, mesh, textures, numbers: from, stream = through, count } of draws) {
      const group = groupOf(easel, textures);
      if (lastGroup !== group) pass.setBindGroup(TEXTURES_GROUP, group);
      pass.setBindGroup(NUMBERS_GROUP, numbersGroup, [from * BYTES]);
      lastGroup = group;
      const [pipeline, made] = [pipelineOf(name), meshes.get(mesh)];
      if (!pipeline || !made) continue;
      if (lastPipeline !== pipeline) pass.setPipeline(pipeline);
      lastPipeline = pipeline;
      const corners = bind(0, made.vertices, stream);
      const times = made.instances ? bind(1, made.instances, stream) : 1;
      pass.draw(corners, count ?? times);
    }
  }

  return {
    get lost() { return life.closed; },
    software: false,
    alignment: gpu.limits.minUniformBufferOffsetAlignment,
    planes,
    resize(width, height, { resting, moving }) {
      if (canvas.width !== width || canvas.height !== height) [canvas.width, canvas.height] = [width, height];
      strip();
      const easel = easelOf(resting);
      easels = { resting: easel, moving: moving === resting ? easel : easelOf(moving) };
      keptScene.resize(sideOf(width, resting), sideOf(height, resting));
    },
    strip,
    // Every one is asked for, even if the first of them is not there yet.
    ready: (...names) => names.map(isReady).every(Boolean) && packing.ready,
    missing: (...names) => refused('packing') || names.some((name) => refused(name) || (wonders.missing && !stages[name])),
    bytes: PACKED_BYTES,
    *texture(source, keeping = 'exact') {
      const { width, height } = source;
      const plain = gpu.createTexture({
        size: [width, height], format: keeping === 'pairs' ? 'rg8unorm' : FORMATS[keeping === 'grey' ? 'grey' : 'colour'], mipLevelCount: keeping === 'pairs' ? 1 : levelsOf(width, height),
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      if ('data' in source) gpu.queue.writeTexture({ texture: plain }, source.data, { bytesPerRow: source.data.byteLength / height }, [width, height]);
      else {
        for (let y = 0; y < height; y += STRIP) {
          gpu.queue.copyExternalImageToTexture({ source, origin: [0, y] }, { texture: plain, origin: [0, y], premultipliedAlpha: true }, [width, Math.min(STRIP, height - y)]);
          yield;
        }
      }
      if (keeping === 'pairs') return textureOf(plain);
      const encoder = gpu.createCommandEncoder({ label: 'levels of a picture' });
      resizing.fillLevels(encoder, plain);
      gpu.queue.submit([encoder.finish()]);
      if (keeping === 'exact') return textureOf(plain);
      yield;
      const packed = yield* packing.pack(plain, keeping);
      plain.destroy();
      return textureOf(packed);
    },
    screen(width, height) {
      const { screen, view } = screenOf(width, height);
      views.set(screen, view);
      return screen;
    },
    mesh(vertices, instances) {
      const mesh: Mesh = { kind: 'mesh' };
      meshes.set(mesh, { vertices: bufferOf(vertices), instances: instances && bufferOf(instances) });
      return mesh;
    },
    submit({ numbers, streams, areas, pace, seen: [across, up], steady, watched, passes }) {
      const easel = easels?.[pace];
      if (!easel) return;
      const { targets, small } = easel;
      uploadNumbers(numbers, LARGEST);
      const streamed = uploadStreams(streams);
      const encoder = gpu.createCommandEncoder({ label: 'frame' });
      /** The size of what a pass paints on. */
      const sizeOf = (on: TargetName) => (on === 'signs' || (on === 'canvas' && !small) ? [canvas.width, canvas.height] : easel.pixels.map((side) => sideOf(side, TARGETS[on].scale)));
      const paint = (label: TargetName, colorAttachments: readonly GPURenderPassColorAttachment[], ...paints: readonly ((pass: GPURenderPassEncoder) => void)[]) => {
        const pass = encoder.beginRenderPass({ label, colorAttachments: [...colorAttachments] });
        if (across < 1 || up < 1) {
          const [width, height] = sizeOf(label);
          const [wide, high] = [Math.ceil(width * across), Math.ceil(height * up)];
          // The canvas is upright, and all else counts its rows from the south.
          pass.setScissorRect(width - wide, label === 'canvas' || label === 'signs' ? height - high : 0, wide, high);
        }
        for (const each of paints) each(pass);
        pass.end();
      };
      const drawing = (draws: readonly RecordedDraw[], through?: Stream) => (pass: GPURenderPassEncoder) => { drawAll(pass, easel, draws, streamed, through); };
      const share = (pass: GPURenderPassEncoder | GPUComputePassEncoder, { textures, numbers: from }: RecordedDraw) => {
        pass.setBindGroup(FRAME_GROUP, frameGroup);
        pass.setBindGroup(TEXTURES_GROUP, groupOf(easel, textures));
        pass.setBindGroup(NUMBERS_GROUP, numbersGroup, [from * BYTES]);
      };
      const onto = (texture: GPUTexture) => [{ view: texture.createView(), loadOp: 'clear', storeOp: 'store' }] as const;
      /** What compute shaders have to do before the canvas is painted. All of it goes into one pass, for every pass has a cost of its own. */
      const works: ((pass: GPUComputePassEncoder) => void)[] = [];
      const changed = areasGroup && { areas: areasGroup, count: areas };
      /** What finishes the painting, which shares a pass with all that lies over it unless it has to be enlarged first. */
      let finish: readonly ((pass: GPURenderPassEncoder) => void)[] = [];

      for (const { on, rests, through, moves, resting } of passes) {
        const target = targets[on];
        if (on === 'signs') {
          paint(on, onto(context.getCurrentTexture()), ...finish, drawing(moves));
        } else if (on === 'canvas') {
          const [scene, ...others] = moves;
          const keeps = steady && keptScene.ready && pace === 'resting';
          if (keeps) works.push((pass) => { share(pass, scene); keptScene.work(pass, groupOf(easel, scene.textures), { time: numbers[TIME], watched }); });
          else keptScene.skip();
          const working = encoder.beginComputePass({ label: 'works' });
          for (const work of works) work(working);
          working.end();
          finish = keeps ? [(pass) => { share(pass, scene); keptScene.show(pass); }, drawing(others)] : [drawing(moves)];
          if (small) {
            paint(on, onto(small.texture), ...finish);
            finish = [small.enlarge];
          }
        } else if (on === 'mist') {
          if (easel.mist.due(steady)) works.push((pass) => { share(pass, moves[0]); easel.mist.gather(pass); }, ...target.levels);
        } else if (!resting || areas > 0) {
          paint(on, resting ? target.attachments.map((attachment) => ({ ...attachment, loadOp: 'load' })) : target.attachments, drawing(rests, through), drawing(moves));
          works.push(...target.levels.map((fill) => (pass: GPUComputePassEncoder) => { fill(pass, resting ? changed : undefined); }));
        }
      }
      gpu.queue.submit([encoder.finish()]);
    },
  };
}

/** Opens WebGPU on a canvas, with a graphics card that was asked for already. */
export const openWebgpu = (first: GPUDevice): Graphics => (canvas, life, begin) => {
  // TypeScript's DOM library does not know this name of a context yet.
  const context = canvas.getContext('webgpu') as unknown as GPUCanvasContext | null;
  if (!context) {
    begin(undefined, life);
    return;
  }
  const start = (gpu: GPUDevice) => {
    const session = life.child();
    session.defer(() => { gpu.destroy(); });
    // A phone may take the graphics away while the page is in the background, and a driver may be renewed.
    session.await(Effect.promise(() => gpu.lost), () => {
      session.close();
      life.await(requestGpu, (outcome) => {
        if (outcome.kind === 'succeeded' && outcome.value) start(outcome.value);
        else begin(undefined, life);
      });
    });
    begin(createDevice(gpu, canvas, context, session), session);
  };
  start(first);
};
