import { PIPELINES, type Pipeline } from '../pipelines';
import type { Shaders } from './shaders.generated';

export type Program = Readonly<{
  /**
   * Whether it can draw. Where the driver compiles in the background, asking does not hold up the frame until it is done.
   * A program the driver refuses throws once, and is `refused` from then on.
   */
  ready(): boolean;
  readonly refused: boolean;
  use(): void;
}>;

/** The unit of each texture. It is the same for every program, so a texture that two of them read stays where it is. */
export const UNITS = new Map([...new Set(Object.values(PIPELINES).flatMap(({ textures }) => textures))].map((name, unit) => [name, unit]));
/** Where the numbers of the frame and those of a draw are bound. */
export const [FRAME_BLOCK, DRAW_BLOCK] = [0, 1];

/** Compiles a program. Once it is there `made` may tell the driver where it finds what it reads, which is unit 0 unless it is told. */
export function compiled(gl: WebGL2RenderingContext, name: string, { vertex, fragment }: Shaders, made?: (linked: WebGLProgram) => void): Program {
  const background = gl.getExtension('KHR_parallel_shader_compile');
  const linked = gl.createProgram();
  const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([type, source]) => {
    const shader = gl.createShader(type);
    if (!shader) throw new Error('WebGL refused a shader');
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(linked, shader);
    return shader;
  });
  gl.linkProgram(linked);
  let state: 'compiling' | 'ready' | 'refused' = 'compiling';

  return {
    ready() {
      if (state !== 'compiling') return state === 'ready';
      if (background && !gl.getProgramParameter(linked, background.COMPLETION_STATUS_KHR)) return false;
      state = gl.getProgramParameter(linked, gl.LINK_STATUS) || gl.isContextLost() ? 'ready' : 'refused';
      if (state === 'refused') throw new Error(`World map shader ${name}: ${[...shaders.map((shader) => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(linked)].filter(Boolean).join(' ')}`);
      made?.(linked);
      return true;
    },
    get refused() { return state === 'refused'; },
    use: () => { gl.useProgram(linked); },
  };
}

/** Compiles the program of a pipeline. The translator names a texture by its binding, which is its place in the pipeline's list, and a block by the struct it holds. */
export const program = (gl: WebGL2RenderingContext, name: Pipeline, shaders: Shaders) => compiled(gl, name, shaders, (linked) => {
  gl.useProgram(linked);
  for (const stage of ['vs', 'fs']) {
    for (const [binding, texture] of PIPELINES[name].textures.entries()) gl.uniform1i(gl.getUniformLocation(linked, `_group_1_binding_${binding}_${stage}`), UNITS.get(texture) ?? 0);
  }
  for (let index = 0; index < Number(gl.getProgramParameter(linked, gl.ACTIVE_UNIFORM_BLOCKS)); index += 1) {
    gl.uniformBlockBinding(linked, index, gl.getActiveUniformBlockName(linked, index)?.startsWith('Frame') ? FRAME_BLOCK : DRAW_BLOCK);
  }
});
