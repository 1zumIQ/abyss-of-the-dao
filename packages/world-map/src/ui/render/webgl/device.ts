import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Attributes, Device, Draw, Graphics, Mesh, Pass, Pipeline, Plane, Target, Texture } from '../device';
import { PIPELINES } from './pipelines';
import { program, type Program } from './program';

type Buffer = Readonly<{ buffer: WebGLBuffer; stride: number; /** Rows it holds, or nothing where every draw brings them. */ rows?: number }>;
type Made = Readonly<{ array: WebGLVertexArrayObject; vertices: Buffer; instances?: Buffer }>;
type Frame = Readonly<{ frame: WebGLFramebuffer; scale: number; planes: readonly (Plane & Readonly<{ texture: WebGLTexture }>)[] }>;

const BYTES = 4;

function createDevice(gl: WebGL2RenderingContext): Device {
  // Compiling starts at once, so that most of it is done when the first pictures have arrived.
  const programs = Object.fromEntries(Object.entries(PIPELINES).map(([name, shaders]) => [name, program(gl, shaders)])) as Record<Pipeline, Program>;
  const finer = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
  const formats = {
    colour: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    grey: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
    fine: finer ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  } as const;
  const [textures, meshes, targets] = [new WeakMap<Texture, WebGLTexture>(), new WeakMap<Mesh, Made>(), new Map<Target, Frame>()];
  /** What each unit holds. */
  const bound: (WebGLTexture | undefined)[] = [];

  function bind(texture: WebGLTexture, unit = 0) {
    if (bound[unit] === texture) return;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    bound[unit] = texture;
  }
  /** Takes a texture up to change it. */
  function hold(texture: WebGLTexture) {
    bind(texture);
    gl.activeTexture(gl.TEXTURE0);
  }
  function textureOf(wrap: number, levels: boolean): readonly [Texture, WebGLTexture] {
    const made = gl.createTexture();
    hold(made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    const texture: Texture = { release() {
      gl.deleteTexture(made);
      for (const [unit, held] of bound.entries()) if (held === made) bound[unit] = undefined;
    } };
    textures.set(texture, made);
    return [texture, made];
  }
  function allocate({ frame, scale, planes }: Frame) {
    const [width, height] = [Math.ceil(gl.canvas.width * scale), Math.ceil(gl.canvas.height * scale)];
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    for (const [index, { texture, format }] of planes.entries()) {
      const [stored, channels, type] = formats[format];
      hold(texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, stored, width, height, 0, channels, type, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, texture, 0);
    }
    gl.drawBuffers(planes.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
  }
  /** Lays the attributes of a buffer down after those that are there already, for each vertex or for each instance. */
  function bufferOf({ sizes, data }: Attributes, first: number, divisor: number): Buffer {
    const buffer = gl.createBuffer();
    const stride = sizes.reduce((sum, size) => sum + size, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let offset = 0;
    for (const [index, size] of sizes.entries()) {
      gl.enableVertexAttribArray(first + index);
      gl.vertexAttribPointer(first + index, size, gl.FLOAT, false, stride * BYTES, offset * BYTES);
      gl.vertexAttribDivisor(first + index, divisor);
      offset += size;
    }
    return { buffer, stride, rows: data && data.length / stride };
  }

  function blend(kind: Pass['blend']) {
    if (kind === 'replace') {
      gl.disable(gl.BLEND);
      return;
    }
    gl.enable(gl.BLEND);
    gl.blendEquation(kind === 'brightest' ? gl.MAX : gl.FUNC_ADD);
    if (kind === 'mixed') gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  const draw: Draw = ({ pipeline, mesh, stream, count, uniforms, textures: read = {} }) => {
    const [used, made] = [programs[pipeline], meshes.get(mesh)];
    if (!made || !used.ready()) return;
    const { array, vertices, instances } = made;
    const rows = ({ stride, rows: own }: Buffer) => own ?? (stream?.length ?? 0) / stride;
    const [corners, times] = [rows(vertices), instances ? count ?? rows(instances) : 1];
    if (corners === 0 || times === 0) return;
    used.use();
    for (const [name, texture] of Object.entries(read)) {
      const [unit, held] = [used.unitOf(name), textures.get(texture)];
      if (unit !== undefined && held) bind(held, unit);
    }
    for (const [name, value] of Object.entries(uniforms)) used.set(name, value);
    gl.bindVertexArray(array);
    if (stream) {
      gl.bindBuffer(gl.ARRAY_BUFFER, (vertices.rows === undefined ? vertices : instances ?? vertices).buffer);
      gl.bufferData(gl.ARRAY_BUFFER, stream, gl.STREAM_DRAW);
    }
    if (instances) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, corners, times);
    else gl.drawArrays(gl.TRIANGLE_STRIP, 0, corners);
  };

  return {
    get lost() { return gl.isContextLost(); },
    resize(width, height) {
      [gl.canvas.width, gl.canvas.height] = [width, height];
      for (const target of targets.values()) allocate(target);
    },
    // Every one is asked, or the driver would be asked for the second only after the first.
    ready: (...pipelines) => pipelines.map((name) => programs[name].ready()).every(Boolean),
    texture(source, { grey = false, repeats = false } = {}) {
      const [texture] = textureOf(repeats ? gl.REPEAT : gl.CLAMP_TO_EDGE, true);
      const { width, height } = source;
      const [stored, channels, type] = formats[grey ? 'grey' : 'colour'];
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, stored, width, height);
      if ('data' in source) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, channels, type, source.data);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, channels, type, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      return texture;
    },
    target(scale, planes) {
      const made = planes.map((plane) => ({ plane, texture: textureOf(gl.CLAMP_TO_EDGE, plane.levels === true) }));
      const target: Target = { textures: made.map(({ texture: [texture] }) => texture) };
      const frame = { frame: gl.createFramebuffer(), scale, planes: made.map(({ plane, texture: [, texture] }) => ({ ...plane, texture })) };
      targets.set(target, frame);
      allocate(frame);
      return target;
    },
    mesh(vertices, instances) {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const mesh: Mesh = { kind: 'mesh' };
      meshes.set(mesh, { array, vertices: bufferOf(vertices, 0, 0), instances: instances && bufferOf(instances, vertices.sizes.length, 1) });
      return mesh;
    },
    pass({ target, blend: kind, clear = [] }, paint) {
      const { frame = null, scale = 1, planes = [] } = (target && targets.get(target)) ?? {};
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      gl.viewport(0, 0, Math.ceil(gl.canvas.width * scale), Math.ceil(gl.canvas.height * scale));
      for (const [index, colour] of clear.entries()) gl.clearBufferfv(gl.COLOR, index, colour);
      blend(kind);
      paint(draw);
      for (const { levels, texture } of planes) {
        if (!levels) continue;
        hold(texture);
        gl.generateMipmap(gl.TEXTURE_2D);
      }
    },
  };
}

/** Opens WebGL 2 on a canvas. A canvas serves one life only, because its context cannot be used again once it is released. */
export const openWebgl: Graphics = (canvas, life, begin) => {
  const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false });
  if (!gl) return;
  life.defer(() => { gl.getExtension('WEBGL_lose_context')?.loseContext(); });
  let session: Lifetime | undefined;
  const start = () => {
    session?.close();
    session = life.child();
    begin(createDevice(gl), session);
  };
  // A phone may take the graphics away while the page is in the background.
  life.listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); });
  life.listen(canvas, 'webglcontextrestored', start);
  start();
};
