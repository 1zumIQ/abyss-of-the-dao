export type Program = Readonly<{
  /**
   * Whether it can draw. The driver compiles in the background where it can, and asking
   * would hold up the frame until it is done; `now` waits for it all the same. A program
   * the driver refuses throws once and is never ready.
   */
  ready(now?: boolean): boolean;
  use(): void;
  at(name: string): WebGLUniformLocation | null;
}>;

export function program(gl: WebGL2RenderingContext, vertex: string, fragment: string): Program {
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
  gl.bindAttribLocation(linked, 0, 'corner');
  gl.linkProgram(linked);
  let state: 'compiling' | 'ready' | 'refused' = 'compiling';
  const places = new Map<string, WebGLUniformLocation | null>();
  return {
    ready(now = false) {
      if (state !== 'compiling') return state === 'ready';
      if (!now && background && !gl.getProgramParameter(linked, background.COMPLETION_STATUS_KHR)) return false;
      state = gl.getProgramParameter(linked, gl.LINK_STATUS) || gl.isContextLost() ? 'ready' : 'refused';
      if (state === 'refused') throw new Error(`World map shader: ${[...shaders.map((shader) => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(linked)].filter(Boolean).join(' ')}`);
      return true;
    },
    use: () => { gl.useProgram(linked); },
    at(name) {
      if (!places.has(name)) places.set(name, gl.getUniformLocation(linked, name));
      return places.get(name) ?? null;
    },
  };
}
