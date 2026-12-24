import { TARGETS } from '../pipelines';
import { HAZE } from '../shaders/scene';
import { headOf } from '../shaders/source';
import './globals';

/** Mist is so soft and heaves so slowly that every second frame is enough for it while the view rests. */
const EVERY = 2;
/** Pixels along a side of a workgroup. */
const SIDE = 8;
const PLANES = Object.keys(TARGETS.mist.planes);

const shaderOf = (format: GPUTextureFormat) => `
${headOf('haze', 'north')}
${HAZE}
${PLANES.map((plane, index) => `@group(3) @binding(${index}) var ${plane}: texture_storage_2d<${format}, write>;`).join('\n')}
@compute @workgroup_size(${SIDE}, ${SIDE}) fn gather(@builtin(global_invocation_id) id: vec3u) {
  let mist = mistAt((vec2f(id.xy) + .5) / vec2f(textureDimensions(${PLANES[0]})));
${PLANES.map((plane) => `  textureStore(${plane}, id.xy, mist.${plane});`).join('\n')}
}
`;

/** Gathers the mist in the compute pass that works out the scene, where it needs no pass of its own. */
export function createMist(gpu: GPUDevice, layouts: readonly GPUBindGroupLayout[], format: GPUTextureFormat, whenMade: <Made>(made: Promise<Made>, take: (made: Made) => void) => void) {
  const own = gpu.createBindGroupLayout({ entries: PLANES.map((_, binding) => ({ binding, visibility: GPUShaderStage.COMPUTE, storageTexture: { format } })) });
  let pipeline: GPUComputePipeline | undefined;
  whenMade(gpu.createComputePipelineAsync({
    label: 'haze', layout: gpu.createPipelineLayout({ bindGroupLayouts: [...layouts, own] }), compute: { module: gpu.createShaderModule({ label: 'haze', code: shaderOf(format) }) },
  }), (made) => { pipeline = made; });
  let on: Readonly<{ group: GPUBindGroup; groups: readonly [across: number, up: number] }> | undefined;
  let frames = 0;

  return {
    get ready() { return pipeline !== undefined; },
    /** Takes the pictures that it is gathered on. */
    resize(textures: readonly GPUTexture[]) {
      const [{ width, height }] = textures;
      on = {
        group: gpu.createBindGroup({ layout: own, entries: textures.map((texture, binding) => ({ binding, resource: texture.createView({ mipLevelCount: 1 }) })) }),
        groups: [Math.ceil(width / SIDE), Math.ceil(height / SIDE)],
      };
    },
    /** Whether it has to be gathered in this frame. */
    due(steady: boolean) {
      frames = steady ? frames + 1 : 0;
      return frames % EVERY === 0;
    },
    /** Gathers it. The bind groups that it shares with all that is drawn have to be set. */
    gather(pass: GPUComputePassEncoder) {
      if (!pipeline || !on) return;
      pass.setPipeline(pipeline);
      pass.setBindGroup(3, on.group);
      pass.dispatchWorkgroups(...on.groups);
    },
  };
}
