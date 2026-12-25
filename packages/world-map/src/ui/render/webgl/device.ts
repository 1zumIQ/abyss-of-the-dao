import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Device, Graphics, Mesh, RecordedDraw, Rows, Stream, Texture } from '../device';
import { FRAME_PLACES, lengthOf, PIPELINES, PLACES, ROWS, TARGETS, type Pipeline, type Places, type Plane, type PlaneName, type TargetName } from '../pipelines';
import { DRAW_BLOCK, FRAME_BLOCK, program, UNITS, type Program } from './program';
import { SHADERS } from './shaders.generated';

type Buffer = Readonly<{ buffer: WebGLBuffer; stride: number; /** Rows it holds, or nothing where every draw brings them. */ rows?: number }>;
type Made = Readonly<{ array: WebGLVertexArrayObject; vertices: Buffer; instances?: Buffer }>;
type Target = Readonly<{ frame: WebGLFramebuffer; planes: readonly (Plane & Readonly<{ texture: WebGLTexture }>)[] }>;

const BYTES = Float32Array.BYTES_PER_ELEMENT;
/** More levels than any picture has. */
const ALL_LEVELS = 1000;

function createDevice(gl: WebGL2RenderingContext, software: boolean): Device {
  // Compiling starts at once, so that most of it is done when the first pictures have arrived.
  const programs = Object.fromEntries((Object.keys(PIPELINES) as Pipeline[]).map((name) => [name, program(gl, name, SHADERS[name])])) as Record<Pipeline, Program>;
  const finer = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
  const formats = {
    colour: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    grey: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
    fine: finer ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  } as const;
  const [textures, meshes, targets] = [new WeakMap<Texture, WebGLTexture>(), new WeakMap<Mesh, Made>(), new Map<TargetName, Target>()];
  /** What each unit holds. */
  const bound: (WebGLTexture | undefined)[] = [];
  const uniforms = gl.createBuffer();
  const bindNumbers = (block: number, from: number, { length }: Places) => { gl.bindBufferRange(gl.UNIFORM_BUFFER, block, uniforms, from * BYTES, length * BYTES); };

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
  /** A texture that is soft at every size down to so many levels. It ends at its edges, but for the grain, which repeats. */
  function textureOf(levels: number): readonly [Texture, WebGLTexture] {
    const made = gl.createTexture();
    hold(made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels);
    const texture: Texture = { release() {
      gl.deleteTexture(made);
      for (const [unit, held] of bound.entries()) if (held === made) bound[unit] = undefined;
    } };
    textures.set(texture, made);
    return [texture, made];
  }
  const tiled = gl.createSampler();
  gl.samplerParameteri(tiled, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  gl.bindSampler(UNITS.get('grainMap') ?? 0, tiled);

  const planes = Object.fromEntries((Object.keys(TARGETS) as TargetName[]).flatMap((name) => {
    if (name === 'canvas') return [];
    const made = Object.entries<Plane>(TARGETS[name].planes).map(([plane, kind]) => ({ plane, kind, texture: textureOf(kind.levels ?? 0) }));
    targets.set(name, { frame: gl.createFramebuffer(), planes: made.map(({ kind, texture: [, texture] }) => ({ ...kind, texture })) });
    return made.map(({ plane, texture: [texture] }) => [plane, texture]);
  })) as Record<PlaneName, Texture>;
  const sizeOf = (name: TargetName) => [gl.canvas.width, gl.canvas.height].map((side) => Math.ceil(side * TARGETS[name].scale));

  /** Lays the attributes of a buffer down after those that are there already, for each vertex or for each instance. */
  function bufferOf({ row, data }: Rows, first: number, divisor: number): Buffer {
    const buffer = gl.createBuffer();
    const stride = lengthOf(row);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    if (data) gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    let offset = 0;
    for (const [index, size] of ROWS[row].entries()) {
      gl.enableVertexAttribArray(first + index);
      gl.vertexAttribPointer(first + index, size, gl.FLOAT, false, stride * BYTES, offset * BYTES);
      gl.vertexAttribDivisor(first + index, divisor);
      offset += size;
    }
    return { buffer, stride, rows: data && data.length / stride };
  }

  function blend(kind: (typeof PIPELINES)[Pipeline]['blend']) {
    if (kind === 'replace') {
      gl.disable(gl.BLEND);
      return;
    }
    gl.enable(gl.BLEND);
    gl.blendEquation(kind === 'brightest' ? gl.MAX : gl.FUNC_ADD);
    if (kind === 'mixed') gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    else if (kind === 'lifts') gl.blendFunc(gl.DST_COLOR, gl.ONE);
    else gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  return {
    get lost() { return gl.isContextLost(); },
    software,
    alignment: Number(gl.getParameter(gl.UNIFORM_BUFFER_OFFSET_ALIGNMENT)),
    planes,
    resize(width, height) {
      [gl.canvas.width, gl.canvas.height] = [width, height];
      for (const [name, { frame, planes: made }] of targets) {
        const [across, up] = sizeOf(name);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        for (const [index, { texture, format }] of made.entries()) {
          const [stored, channels, type] = formats[format];
          hold(texture);
          gl.texImage2D(gl.TEXTURE_2D, 0, stored, across, up, 0, channels, type, null);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, texture, 0);
        }
        gl.drawBuffers(made.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
      }
    },
    // Every one is asked, or the driver would be asked for the second only after the first.
    ready: (...pipelines) => pipelines.map((name) => programs[name].ready()).every(Boolean),
    bytes: { exact: 4, packed: 4, apart: 4, grey: 1 },
    texture(source, keeping = 'exact') {
      const [texture] = textureOf(ALL_LEVELS);
      const { width, height } = source;
      const [stored, channels, type] = formats[keeping === 'grey' ? 'grey' : 'colour'];
      gl.texStorage2D(gl.TEXTURE_2D, Math.floor(Math.log2(Math.max(width, height))) + 1, stored, width, height);
      if ('data' in source) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, channels, type, source.data);
      else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, channels, type, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      return texture;
    },
    mesh(vertices, instances) {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const mesh: Mesh = { kind: 'mesh' };
      meshes.set(mesh, { array, vertices: bufferOf(vertices, 0, 0), instances: instances && bufferOf(instances, ROWS[vertices.row].length, 1) });
      return mesh;
    },
    submit({ numbers, streams, areas, passes }) {
      gl.bindBuffer(gl.UNIFORM_BUFFER, uniforms);
      gl.bufferData(gl.UNIFORM_BUFFER, numbers, gl.STREAM_DRAW);
      bindNumbers(FRAME_BLOCK, 0, FRAME_PLACES);
      for (const { on, rests, through, moves, resting } of passes) {
        // What was painted for the last frame is still there.
        if (resting && areas === 0) continue;
        const { frame = null, planes: painted = [] } = targets.get(on) ?? {};
        const [width, height] = sizeOf(on);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.viewport(0, 0, width, height);
        if (!resting) for (const [index, { clear }] of painted.entries()) gl.clearBufferfv(gl.COLOR, index, clear);
        const draw = ({ pipeline: name, mesh, textures: read, numbers: from, count }: RecordedDraw, stream?: Stream) => {
          const [pipeline, made, places] = [programs[name], meshes.get(mesh), PLACES[name]];
          if (!made || !pipeline.ready()) return;
          const { array, vertices, instances } = made;
          blend(PIPELINES[name].blend);
          pipeline.use();
          if (places.length > 0) bindNumbers(DRAW_BLOCK, from, places);
          for (const [index, texture] of read.entries()) {
            const [unit, held] = [UNITS.get(PIPELINES[name].textures[index]), textures.get(texture)];
            if (unit !== undefined && held) bind(held, unit);
          }
          gl.bindVertexArray(array);
          if (stream) {
            gl.bindBuffer(gl.ARRAY_BUFFER, (vertices.rows === undefined ? vertices : instances ?? vertices).buffer);
            gl.bufferData(gl.ARRAY_BUFFER, streams, gl.STREAM_DRAW, stream.from, stream.length);
          }
          const rows = ({ stride, rows: own }: Buffer) => own ?? (stream?.length ?? 0) / stride;
          if (instances) gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, rows(vertices), count ?? rows(instances));
          else gl.drawArrays(gl.TRIANGLE_STRIP, 0, rows(vertices));
        };
        for (const each of rests) draw(each, through);
        for (const each of moves) draw(each, each.stream);
        for (const { levels, texture } of painted) {
          if (!levels) continue;
          hold(texture);
          gl.generateMipmap(gl.TEXTURE_2D);
        }
      }
    },
  };
}

/** Opens WebGL 2 on a canvas. */
export const openWebgl: Graphics = (canvas, life, begin) => {
  const options: WebGLContextAttributes = { alpha: false, antialias: false, depth: false };
  // The browser refuses this one where it has no graphics card to paint with.
  const swift = canvas.getContext('webgl2', { ...options, failIfMajorPerformanceCaveat: true });
  const gl = swift ?? canvas.getContext('webgl2', options);
  if (!gl) {
    begin(undefined, life);
    return;
  }
  life.defer(() => { gl.getExtension('WEBGL_lose_context')?.loseContext(); });
  let session: Lifetime | undefined;
  const start = () => {
    session?.close();
    session = life.child();
    begin(createDevice(gl, !swift), session);
  };
  // A phone may take the graphics away while the page is in the background.
  life.listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); });
  life.listen(canvas, 'webglcontextrestored', start);
  start();
};
