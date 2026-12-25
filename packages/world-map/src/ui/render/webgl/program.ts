import { PIPELINES, type Pipeline } from '../pipelines';

export type Program = Readonly<{
  /**
   * Whether it can draw. Where the driver compiles in the background, asking does not hold up the frame until it is done.
   * A program the driver refuses throws once and is never ready.
   */
  ready(): boolean;
  use(): void;
}>;

/** The unit of each texture. It is the same for every program, so a texture that two of them read stays where it is. */
export const UNITS = new Map([...new Set(Object.values(PIPELINES).flatMap(({ textures }) => textures))].map((name, unit) => [name, unit]));
/** Where the numbers of the frame and those of a draw are bound. */
export const [FRAME_BLOCK, DRAW_BLOCK] = [0, 1];

/** Compiles a program, and tells the driver where it finds what it reads. */
export function program(gl: WebGL2RenderingContext, name: Pipeline, { vertex, fragment }: Readonly<{ vertex: string; fragment: string }>): Program {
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

  /** The translator names a texture by its binding, which is its place in the pipeline's list, and a block by the struct it holds. */
  function bind() {
    gl.useProgram(linked);
    for (const stage of ['vs', 'fs']) {
      for (const [binding, texture] of PIPELINES[name].textures.entries()) gl.uniform1i(gl.getUniformLocation(linked, `_group_1_binding_${binding}_${stage}`), UNITS.get(texture) ?? 0);
    }
    for (let index = 0; index < Number(gl.getProgramParameter(linked, gl.ACTIVE_UNIFORM_BLOCKS)); index += 1) {
      gl.uniformBlockBinding(linked, index, gl.getActiveUniformBlockName(linked, index)?.startsWith('Frame') ? FRAME_BLOCK : DRAW_BLOCK);
    }
  }
  return {
    ready() {
      if (state !== 'compiling') return state === 'ready';
      if (background && !gl.getProgramParameter(linked, background.COMPLETION_STATUS_KHR)) return false;
      state = gl.getProgramParameter(linked, gl.LINK_STATUS) || gl.isContextLost() ? 'ready' : 'refused';
      if (state === 'refused') throw new Error(`World map shader ${name}: ${[...shaders.map((shader) => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(linked)].filter(Boolean).join(' ')}`);
      bind();
      return true;
    },
    use: () => { gl.useProgram(linked); },
  };
}
