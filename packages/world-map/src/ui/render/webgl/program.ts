type Value = number | readonly number[] | Float32Array;
export type Program = Readonly<{
  /**
   * Whether it can draw. Where the driver compiles in the background, asking does not hold up the frame until it is done.
   * A program the driver refuses throws once and is never ready.
   */
  ready(): boolean;
  use(): void;
  set(name: string, value: Value): void;
  /** The unit from which it reads a texture, if it reads it at all. */
  unitOf(name: string): number | undefined;
}>;

/** Sets a uniform, a single one or a whole list, by the type its shader gives it. */
function setterOf(gl: WebGL2RenderingContext, type: number, place: WebGLUniformLocation): (value: Value) => void {
  const list = (value: Value) => (typeof value === 'number' ? [value] : value);
  switch (type) {
    case gl.FLOAT: return (value) => { if (typeof value === 'number') gl.uniform1f(place, value); else gl.uniform1fv(place, value); };
    case gl.FLOAT_VEC2: return (value) => { gl.uniform2fv(place, list(value)); };
    case gl.FLOAT_VEC3: return (value) => { gl.uniform3fv(place, list(value)); };
    case gl.FLOAT_VEC4: return (value) => { gl.uniform4fv(place, list(value)); };
    case gl.INT: return (value) => { gl.uniform1iv(place, list(value)); };
    default: throw new Error(`World map shader: no way to set a uniform of type ${type}`);
  }
}

/** Compiles a program, and learns from the driver what it reads. */
export function program(gl: WebGL2RenderingContext, { vertex, fragment }: Readonly<{ vertex: string; fragment: string }>): Program {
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
  const [setters, units] = [new Map<string, (value: Value) => void>(), new Map<string, number>()];

  function learn() {
    gl.useProgram(linked);
    for (let index = 0; index < Number(gl.getProgramParameter(linked, gl.ACTIVE_UNIFORMS)); index += 1) {
      const uniform = gl.getActiveUniform(linked, index);
      const place = uniform && gl.getUniformLocation(linked, uniform.name);
      if (!place) continue;
      // The driver names a list by its first number.
      const name = uniform.name.replace('[0]', '');
      if (uniform.type === gl.SAMPLER_2D) {
        gl.uniform1i(place, units.size);
        units.set(name, units.size);
      } else setters.set(name, setterOf(gl, uniform.type, place));
    }
  }
  return {
    ready() {
      if (state !== 'compiling') return state === 'ready';
      if (background && !gl.getProgramParameter(linked, background.COMPLETION_STATUS_KHR)) return false;
      state = gl.getProgramParameter(linked, gl.LINK_STATUS) || gl.isContextLost() ? 'ready' : 'refused';
      if (state === 'refused') throw new Error(`World map shader: ${[...shaders.map((shader) => gl.getShaderInfoLog(shader)), gl.getProgramInfoLog(linked)].filter(Boolean).join(' ')}`);
      learn();
      return true;
    },
    use: () => { gl.useProgram(linked); },
    set: (name, value) => { setters.get(name)?.(value); },
    unitOf: (name) => units.get(name),
  };
}
