import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import type { Device, Graphics, Mesh, RecordedDraw, Rows, Texture } from '../device';
import { FRAME, PIPELINES, ROWS, TARGETS, type Pipeline, type Plane, type PlaneName, type RowName, type TargetName } from '../pipelines';
import { placesOf } from '../recorder';
import { shadersOf } from '../shaders/source';
import { copiesOf } from './copies';
import './globals';
import { createKeptScene } from './kept-scene';
import { createLevels, type Squares } from './levels';
import { createMipmaps, levelsOf } from './mipmaps';
import { createMist } from './mist';
import { requestGpu } from './request';

type Buffer = Readonly<{ stride: number; /** Without one every draw brings its own rows. */ buffer?: GPUBuffer; rows: number }>;
type Made = Readonly<{ vertices: Buffer; instances?: Buffer }>;
type Pictures = Readonly<{ textures: readonly GPUTexture[]; attachments: readonly GPURenderPassColorAttachment[] }>;
type Target = Pictures & Readonly<{ levels: readonly ((pass: GPUComputePassEncoder, changed?: Squares) => void)[] }> & {
  /** What rests alone, for a target over which something moves: from there the places are laid back that it has left. */
  alone?: Pictures & Readonly<{ lay: ReturnType<typeof copiesOf> }>;
  /** Whether that is what rests now. */
  current?: boolean;
};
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
const planesOf = (name: TargetName) => Object.entries<Plane>(TARGETS[name].planes);
const lengthOf = (row: RowName) => ROWS[row].reduce<number>((sum, size) => sum + size, 0);
/** The most numbers that any draw brings. A bind group shows as many of them to every shader. */
const LARGEST = Math.max(...Object.values(PIPELINES).map(({ numbers }) => placesOf(numbers).length)) * BYTES;

/** The attributes of a buffer, laid down after those that are there already. */
function layoutOf(row: RowName, first: number, stepMode: GPUVertexStepMode): GPUVertexBufferLayout {
  let offset = 0;
  const attributes = ROWS[row].map((size, index) => {
    const attribute = { shaderLocation: first + index, offset, format: `float32x${size}` } satisfies GPUVertexAttribute;
    offset += size * BYTES;
    return attribute;
  });
  return { arrayStride: offset, stepMode, attributes };
}

function createDevice(gpu: GPUDevice, canvas: HTMLCanvasElement, context: GPUCanvasContext, life: Lifetime): Device {
  const canvasFormat = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device: gpu, format: canvasFormat, alphaMode: 'opaque' });
  const linear = { magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear' } as const;
  const [clamped, tiled] = [gpu.createSampler(linear), gpu.createSampler({ ...linear, addressModeU: 'repeat', addressModeV: 'repeat' })];
  const [mipmapsOf, levels] = [createMipmaps(gpu, clamped), createLevels(gpu, clamped)];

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

  function whenMade<Made>(made: Promise<Made>, take: (made: Made) => void) {
    life.await(Effect.promise(() => made), (outcome) => {
      if (outcome.kind === 'failed') throw outcome.error;
      take(outcome.value);
    });
  }
  // The driver compiles all of them at once and in the background, so that most of it is done when the first pictures have arrived.
  const pipelines = new Map<Pipeline, GPURenderPipeline>();
  for (const [name, { on, blend, vertices, instances }] of Object.entries(PIPELINES) as [Pipeline, (typeof PIPELINES)[Pipeline] & { instances?: RowName }][]) {
    // A compute shader gathers the mist.
    if (name === 'haze') continue;
    const module = gpu.createShaderModule({ label: name, code: shadersOf(name, 'north') });
    const formats = on === 'canvas' ? [canvasFormat] : planesOf(on).map(([, { format }]) => FORMATS[format]);
    const made = gpu.createRenderPipelineAsync({
      label: name,
      layout: gpu.createPipelineLayout({ bindGroupLayouts: layoutsOf(name) }),
      vertex: { module, buffers: [layoutOf(vertices, 0, 'vertex'), ...(instances ? [layoutOf(instances, ROWS[vertices].length, 'instance')] : [])] },
      fragment: { module, targets: formats.map((format) => ({ format, blend: BLENDS[blend] })) },
      primitive: { topology: 'triangle-strip' },
    });
    whenMade(made, (pipeline) => { pipelines.set(name, pipeline); });
  }
  const mist = createMist(gpu, layoutsOf('haze'), FORMATS.fine, whenMade);
  const keptScene = createKeptScene(gpu, layoutsOf('scene'), canvasFormat, whenMade);

  const [views, meshes] = [new WeakMap<Texture, GPUTextureView>(), new WeakMap<Mesh, Made>()];
  const targets = new Map<TargetName, Target>();
  const planes = Object.fromEntries((Object.keys(TARGETS) as TargetName[]).flatMap((name) => planesOf(name).map(([plane]) => [plane, { release() {} }]))) as Record<PlaneName, Texture>;
  let groups: Branch = { next: new WeakMap() };

  /** The bind group of a list of textures, which is made only once. */
  function groupOf(textures: readonly Texture[]): GPUBindGroup {
    let branch = groups;
    for (const texture of textures) {
      let next = branch.next.get(texture);
      if (!next) {
        next = { next: new WeakMap() };
        branch.next.set(texture, next);
      }
      branch = next;
    }
    return branch.group ??= gpu.createBindGroup({ layout: texturesLayoutOf(textures.length), entries: textures.flatMap((texture, binding) => {
      const resource = views.get(texture);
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
    frameGroup = gpu.createBindGroup({ layout: frameLayout, entries: [{ binding: 0, resource: { buffer, size: placesOf(FRAME).length * BYTES } }, { binding: 1, resource: clamped }, { binding: 2, resource: tiled }] });
    numbersGroup = gpu.createBindGroup({ layout: numbersLayout, entries: [{ binding: 0, resource: { buffer, size: LARGEST } }] });
  });
  let areasGroup: GPUBindGroup | undefined;
  const uploadStreams = upload(GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE, (buffer) => { areasGroup = levels.areasOf(buffer); });

  function bufferOf({ row, data }: Rows): Buffer {
    const stride = lengthOf(row);
    if (!data) return { stride, rows: 0 };
    const buffer = gpu.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST });
    gpu.queue.writeBuffer(buffer, 0, data);
    return { stride, buffer, rows: data.length / stride };
  }

  /** The pictures of a target, for later passes to read or to hold only what rests on it. */
  function picturesOf(name: TargetName, read: boolean): Pictures {
    const size = [canvas.width, canvas.height].map((side) => Math.ceil(side * TARGETS[name].scale));
    const textures = planesOf(name).map(([label, { format, levels: coarser = 0 }]) => gpu.createTexture({
      label, size, format: FORMATS[format], mipLevelCount: read ? Math.min(coarser + 1, levelsOf(size[0], size[1])) : 1,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | (read && (coarser > 0 || name === 'mist') ? GPUTextureUsage.STORAGE_BINDING : 0),
    }));
    return { textures, attachments: planesOf(name).map(([, { clear }], index) => ({ view: textures[index].createView({ mipLevelCount: 1 }), clearValue: [...clear], loadOp: 'clear', storeOp: 'store' })) };
  }

  function drawAll(pass: GPURenderPassEncoder, draws: readonly RecordedDraw[], streamed: GPUBuffer) {
    pass.setBindGroup(FRAME_GROUP, frameGroup);
    // What is set already stays: many draws in a row share a pipeline, their pictures or their mesh.
    let [lastPipeline, lastGroup]: [GPURenderPipeline?, GPUBindGroup?] = [];
    const buffers: (GPUBuffer | undefined)[] = [];
    const bind = (slot: number, { buffer, stride, rows }: Buffer, stream?: RecordedDraw['stream']) => {
      if (buffer) {
        if (buffers[slot] !== buffer) pass.setVertexBuffer(slot, buffer);
      } else if (stream) pass.setVertexBuffer(slot, streamed, stream.from * BYTES, stream.length * BYTES);
      buffers[slot] = buffer;
      return buffer ? rows : (stream?.length ?? 0) / stride;
    };
    for (const { pipeline: name, mesh, textures, numbers: from, stream, count } of draws) {
      const group = groupOf(textures);
      if (lastGroup !== group) pass.setBindGroup(TEXTURES_GROUP, group);
      pass.setBindGroup(NUMBERS_GROUP, numbersGroup, [from * BYTES]);
      lastGroup = group;
      const [pipeline, made] = [pipelines.get(name), meshes.get(mesh)];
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
    resize(width, height) {
      [canvas.width, canvas.height] = [width, height];
      for (const { textures, alone } of targets.values()) for (const texture of [...textures, ...(alone?.textures ?? [])]) texture.destroy();
      for (const name of Object.keys(TARGETS) as TargetName[]) {
        const pictures = picturesOf(name, true);
        for (const [index, [plane]] of planesOf(name).entries()) views.set(planes[plane as PlaneName], pictures.textures[index].createView());
        targets.set(name, { ...pictures, levels: pictures.textures.filter(({ mipLevelCount }) => mipLevelCount > 1).map(levels.of) });
        if (name === 'mist') mist.resize(pictures.textures);
      }
      keptScene.resize(width, height);
      groups = { next: new WeakMap() };
    },
    ready: (...names) => names.every((name) => (name === 'haze' ? mist.ready : pipelines.has(name))),
    texture(source, { grey = false } = {}) {
      const { width, height } = source;
      const made = gpu.createTexture({
        size: [width, height], format: FORMATS[grey ? 'grey' : 'colour'], mipLevelCount: levelsOf(width, height),
        usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      if ('data' in source) gpu.queue.writeTexture({ texture: made }, source.data, { bytesPerRow: width * 4 }, [width, height]);
      else gpu.queue.copyExternalImageToTexture({ source }, { texture: made, premultipliedAlpha: true }, [width, height]);
      const encoder = gpu.createCommandEncoder({ label: 'levels of a picture' });
      mipmapsOf(made)(encoder);
      gpu.queue.submit([encoder.finish()]);
      const texture: Texture = { release() { made.destroy(); } };
      views.set(texture, made.createView());
      return texture;
    },
    mesh(vertices, instances) {
      const mesh: Mesh = { kind: 'mesh' };
      meshes.set(mesh, { vertices: bufferOf(vertices), instances: instances && bufferOf(instances) });
      return mesh;
    },
    submit({ numbers, streams, areas, steady, passes }) {
      uploadNumbers(numbers, LARGEST);
      const streamed = uploadStreams(streams);
      const encoder = gpu.createCommandEncoder({ label: 'frame' });
      const paint = (label: string, colorAttachments: readonly GPURenderPassColorAttachment[], ...paints: readonly ((pass: GPURenderPassEncoder) => void)[]) => {
        const pass = encoder.beginRenderPass({ label, colorAttachments: [...colorAttachments] });
        for (const each of paints) each(pass);
        pass.end();
      };
      const drawing = (draws: readonly RecordedDraw[]) => (pass: GPURenderPassEncoder) => { drawAll(pass, draws, streamed); };
      const share = (pass: GPURenderPassEncoder | GPUComputePassEncoder, { textures, numbers: from }: RecordedDraw) => {
        pass.setBindGroup(FRAME_GROUP, frameGroup);
        pass.setBindGroup(TEXTURES_GROUP, groupOf(textures));
        pass.setBindGroup(NUMBERS_GROUP, numbersGroup, [from * BYTES]);
      };
      /** What compute shaders have to do before the canvas is painted. All of it goes into one pass, for every pass has a cost of its own. */
      const works: ((pass: GPUComputePassEncoder) => void)[] = [];
      const changed = areasGroup && { areas: areasGroup, count: areas };

      for (const { on, rests, moves, resting } of passes) {
        const target = targets.get(on);
        if (on === 'canvas' || !target) {
          const [scene, ...others] = moves;
          const keeps = steady && keptScene.ready;
          if (keeps) works.push((pass) => { share(pass, scene); keptScene.work(pass, groupOf(scene.textures)); });
          else keptScene.skip();
          const working = encoder.beginComputePass({ label: 'works' });
          for (const work of works) work(working);
          working.end();
          const attachment = { view: context.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store' } as const;
          if (keeps) paint(on, [attachment], (pass) => { share(pass, scene); keptScene.show(pass); }, drawing(others));
          else paint(on, [attachment], drawing(moves));
        } else if (on === 'mist') {
          if (mist.due(steady)) works.push((pass) => { share(pass, moves[0]); mist.gather(pass); }, ...target.levels);
        } else if (!resting) {
          target.current = false;
          paint(on, target.attachments, drawing(rests), drawing(moves));
          works.push(...target.levels);
        } else if (areas > 0) {
          if (!target.alone) {
            const pictures = picturesOf(on, false);
            target.alone = { ...pictures, lay: copiesOf(gpu, pictures.textures) };
          }
          const { attachments, lay } = target.alone;
          if (!target.current) paint(`${on} at rest`, attachments, drawing(rests));
          target.current = true;
          paint(on, target.attachments.map((attachment) => ({ ...attachment, loadOp: 'load' })), (pass) => { lay(pass, streamed, areas); }, drawing(moves));
          works.push(...target.levels.map((fill) => (pass: GPUComputePassEncoder) => { fill(pass, changed); }));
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
