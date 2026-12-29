import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import { createMistTurns, createPlanes, createTargets, levelsOf, sideOf, staticBuffers, STRIP, type Device, type Graphics, type Mesh, type RecordedDraw, type Rows, type Screen, type Shares, type Stream, type Texture } from '../device';
import { createOnDemand } from '../on-demand';
import { AT_ONCE, FRAME_PLACES, lengthOf, PIPELINES, PLACES, REPEATING, ROWS, TARGETS, type OnDemand, type Pipeline, type Places, type Plane, type PlaneName, type TargetName } from '../pipelines';
import { createPacking } from './packing';
import { DRAW_BLOCK, FRAME_BLOCK, program, UNITS, type Program } from './program';
import { SHADERS, type Shaders } from './shaders.generated';

type Buffer = Readonly<{ buffer: WebGLBuffer; stride: number; /** Rows it holds, or nothing where every draw brings them. */ rows?: number }>;
type Made = Readonly<{ array: WebGLVertexArrayObject; vertices: Buffer; instances?: Buffer }>;
type Target = Readonly<{ frame: WebGLFramebuffer | null; planes: readonly (Plane & Readonly<{ texture: WebGLTexture }>)[] }>;
/** All that the painting is made on at one size. */
type Easel = Readonly<{ pixels: readonly number[]; targets: Readonly<Record<TargetName, Target>>; /** What its planes hold. */ textures: ReadonlyMap<Texture, WebGLTexture>; /** Whether it has fewer pixels than the canvas. */ small: boolean; /** Whether the mist has to be gathered in a frame. */ mistDue: ReturnType<typeof createMistTurns> }>;

const BYTES = Float32Array.BYTES_PER_ELEMENT;

function createDevice(gl: WebGL2RenderingContext, software: boolean, life: Lifetime): Device {
  let shaders: Readonly<Partial<Record<Pipeline, Shaders>>> = SHADERS;
  const programs = new Map<Pipeline, Program>();
  function programOf(name: Pipeline): Program | undefined {
    const known = programs.get(name);
    if (known) return known;
    const own = shaders[name];
    if (!own) {
      wonders.ask();
      return undefined;
    }
    const made = program(gl, name, own);
    programs.set(name, made);
    return made;
  }
  const inBackground = gl.getExtension('KHR_parallel_shader_compile') !== null;
  const wonders = createOnDemand(life, () => import('./wonders.generated'), ({ WONDERS }) => {
    shaders = { ...SHADERS, ...WONDERS };
    // Where the driver does not tell when one is done, a frame would have to wait for what is asked for later, so there all of them start.
    if (!inBackground) for (const name of Object.keys(WONDERS) as OnDemand[]) programOf(name);
  });
  // Compiling starts at once, so that most of it is done when the first pictures have arrived.
  for (const name of AT_ONCE) programOf(name);
  const finer = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
  const formats = {
    colour: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    grey: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
    pairs: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE],
    fine: finer ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  } as const;
  const [textures, meshes] = [new WeakMap<Texture, WebGLTexture>(), new WeakMap<Mesh, Made>()];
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
  function forget(texture: WebGLTexture) {
    gl.deleteTexture(texture);
    for (const [unit, held] of bound.entries()) if (held === texture) bound[unit] = undefined;
  }
  /** A texture that is soft at every size down to so many levels. It ends at its edges, but for the grain, which repeats. */
  function make(levels: number): WebGLTexture {
    const made = gl.createTexture();
    hold(made);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, levels > 0 ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAX_LEVEL, levels);
    return made;
  }
  /** What the map knows a texture by. */
  function handleOf(made: WebGLTexture): Texture {
    const texture: Texture = { release() { forget(made); } };
    textures.set(texture, made);
    return texture;
  }
  /** One end of a copy between two textures, or what is drawn onto one. */
  function frameOf(end: GLenum, texture: WebGLTexture) {
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(end, frame);
    gl.framebufferTexture2D(end, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return frame;
  }
  const packing = createPacking(gl, { hold, make, forget, frameOf });
  const tiled = gl.createSampler();
  gl.samplerParameteri(tiled, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  for (const repeats of REPEATING) gl.bindSampler(UNITS.get(repeats) ?? 0, tiled);

  const planes = createPlanes();
  let easels: Readonly<Record<keyof Shares, Easel>> | undefined;
  const sizeOn = ({ pixels }: Pick<Easel, 'pixels'>, name: TargetName) => pixels.map((side) => sideOf(side, TARGETS[name].scale));

  function easelOf(share: number): Easel {
    const pixels = [gl.canvas.width, gl.canvas.height].map((side) => sideOf(side, share));
    const small = share < 1;
    const held = new Map<Texture, WebGLTexture>();
    const targets = createTargets<Target>((name) => {
      // The painting is finished on a picture of its own if it has to be enlarged.
      const pictures: readonly (readonly [string, Plane])[] = name === 'canvas' && small ? [['small', { format: 'colour', clear: [0, 0, 0, 1] }]] : Object.entries<Plane>(TARGETS[name].planes);
      if (!pictures.length) return { frame: null, planes: [] };
      const [across, up] = sizeOn({ pixels }, name);
      const frame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
      const made = pictures.map(([plane, kind], index) => {
        const texture = make(kind.levels ?? 0);
        const [stored, channels, type] = formats[kind.format];
        gl.texImage2D(gl.TEXTURE_2D, 0, stored, across, up, 0, channels, type, null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + index, gl.TEXTURE_2D, texture, 0);
        if (plane in planes) held.set(planes[plane as PlaneName], texture);
        return { ...kind, texture };
      });
      gl.drawBuffers(made.map((_, index) => gl.COLOR_ATTACHMENT0 + index));
      return { frame, planes: made };
    });
    return { pixels, targets, textures: held, small, mistDue: createMistTurns() };
  }
  function strip() {
    for (const { targets } of new Set(Object.values(easels ?? {}))) {
      for (const { frame, planes: made } of Object.values(targets)) {
        gl.deleteFramebuffer(frame);
        for (const { texture } of made) forget(texture);
      }
    }
    easels = undefined;
  }

  /** Where the pictures of all films arrive. It is there for as long as there are screens to show them. */
  let reel: Readonly<{ whole: WebGLTexture; frame: WebGLFramebuffer }> | undefined;
  let screens = 0;

  const uploadRows = staticBuffers((data) => {
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    return buffer;
  });

  /** Lays the attributes of a buffer down after those that are there already, for each vertex or for each instance. */
  function bufferOf({ row, data }: Rows, first: number, divisor: number): Buffer {
    const buffer = data ? uploadRows(data) : gl.createBuffer();
    const stride = lengthOf(row);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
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
    resize(width, height, { resting, moving }) {
      // Even the same size would empty the canvas and make it anew.
      if (gl.canvas.width !== width || gl.canvas.height !== height) [gl.canvas.width, gl.canvas.height] = [width, height];
      strip();
      const easel = easelOf(resting);
      easels = { resting: easel, moving: moving === resting ? easel : easelOf(moving) };
    },
    strip,
    // Every one is asked for, even if the first of them is not there yet.
    ready: (...names) => names.map((name) => programOf(name)?.ready()).every(Boolean) && packing.ready,
    missing: (...names) => packing.refused || names.some((name) => programs.get(name)?.refused ?? (wonders.missing && !shaders[name])),
    bytes: packing.bytes,
    *texture(source, keeping = 'exact') {
      const { width, height } = source;
      const levels = keeping === 'pairs' ? 1 : levelsOf(width, height);
      const made = make(levels - 1);
      const [stored, channels, type] = formats[keeping === 'grey' || keeping === 'pairs' ? keeping : 'colour'];
      gl.texStorage2D(gl.TEXTURE_2D, levels, stored, width, height);
      if ('data' in source) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, channels, type, source.data);
      else {
        for (let y = 0; y < height; y += STRIP) {
          // Another step may have taken up another texture.
          hold(made);
          gl.pixelStorei(gl.UNPACK_SKIP_ROWS, y);
          gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, y, width, Math.min(STRIP, height - y), channels, type, source);
          gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
          yield;
        }
        hold(made);
      }
      if (keeping === 'pairs') return handleOf(made);
      gl.generateMipmap(gl.TEXTURE_2D);
      if (keeping === 'exact' || !packing.packs(keeping)) return handleOf(made);
      yield;
      const packed = yield* packing.pack(made, source, levels, keeping);
      forget(made);
      return handleOf(packed);
    },
    screen(width, height) {
      const made = make(0);
      gl.texStorage2D(gl.TEXTURE_2D, 1, formats.colour[0], width, height);
      const frame = frameOf(gl.DRAW_FRAMEBUFFER, made);
      screens += 1;
      const screen: Screen = {
        release() {
          gl.deleteFramebuffer(frame);
          forget(made);
          screens -= 1;
          if (screens > 0 || !reel) return;
          gl.deleteFramebuffer(reel.frame);
          forget(reel.whole);
          reel = undefined;
        },
        show(picture) {
          // Only as a whole does it stay on the graphics card, so it comes to one place for all of them first.
          if (!reel) {
            const whole = make(0);
            reel = { whole, frame: frameOf(gl.READ_FRAMEBUFFER, whole) };
          }
          const [stored, channels, type] = formats.colour;
          hold(reel.whole);
          gl.texImage2D(gl.TEXTURE_2D, 0, stored, channels, type, picture);
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, reel.frame);
          gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, frame);
          gl.disable(gl.SCISSOR_TEST);
          gl.blitFramebuffer(0, 0, picture.displayWidth, picture.displayHeight, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        },
      };
      textures.set(screen, made);
      return screen;
    },
    mesh(vertices, instances) {
      const array = gl.createVertexArray();
      gl.bindVertexArray(array);
      const mesh: Mesh = { kind: 'mesh' };
      meshes.set(mesh, { array, vertices: bufferOf(vertices, 0, 0), instances: instances && bufferOf(instances, ROWS[vertices.row].length, 1) });
      return mesh;
    },
    submit({ numbers, streams, areas, pace, seen: [across, up], steady, passes }) {
      const easel = easels?.[pace];
      if (!easel) return;
      gl.bindBuffer(gl.UNIFORM_BUFFER, uniforms);
      gl.bufferData(gl.UNIFORM_BUFFER, numbers, gl.STREAM_DRAW);
      bindNumbers(FRAME_BLOCK, 0, FRAME_PLACES);
      /** The part of this frame's streams that a buffer holds: all that rests on a target is drawn through the same. */
      const brought = new Map<WebGLBuffer, Stream>();
      gl.enable(gl.SCISSOR_TEST);
      for (const { on, rests, through, moves, resting } of passes) {
        // What was painted for the last frame is still there.
        if (resting && areas === 0) continue;
        if (on === 'mist' && !easel.mistDue(steady)) continue;
        const { frame, planes: painted } = easel.targets[on];
        const [width, height] = on === 'signs' ? [gl.canvas.width, gl.canvas.height] : sizeOn(easel, on);
        gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
        gl.viewport(0, 0, width, height);
        const [wide, high] = [Math.ceil(width * across), Math.ceil(height * up)];
        gl.scissor(width - wide, 0, wide, high);
        // Nothing is brought there where all of the map is hidden.
        if (on === 'signs' && easel.small && passes.length > 1) {
          const [east, north] = easel.pixels;
          gl.bindFramebuffer(gl.READ_FRAMEBUFFER, easel.targets.canvas.frame);
          gl.blitFramebuffer(0, 0, east, north, 0, 0, width, height, gl.COLOR_BUFFER_BIT, gl.LINEAR);
        }
        if (!resting) for (const [index, { clear }] of painted.entries()) gl.clearBufferfv(gl.COLOR, index, clear);
        const draw = ({ pipeline: name, mesh, textures: read, numbers: from, count }: RecordedDraw, stream?: Stream) => {
          const [pipeline, made, places] = [programOf(name), meshes.get(mesh), PLACES[name]];
          if (!made || !pipeline?.ready()) return;
          const { array, vertices, instances } = made;
          blend(PIPELINES[name].blend);
          pipeline.use();
          if (places.length > 0) bindNumbers(DRAW_BLOCK, from, places);
          for (const [index, texture] of read.entries()) {
            const [unit, held] = [UNITS.get(PIPELINES[name].textures[index]), easel.textures.get(texture) ?? textures.get(texture)];
            if (unit !== undefined && held) bind(held, unit);
          }
          gl.bindVertexArray(array);
          if (stream) {
            const { buffer } = vertices.rows === undefined ? vertices : instances ?? vertices;
            if (brought.get(buffer) !== stream) {
              gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
              gl.bufferData(gl.ARRAY_BUFFER, streams, gl.STREAM_DRAW, stream.from, stream.length);
              brought.set(buffer, stream);
            }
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
    begin(createDevice(gl, !swift, session), session);
  };
  // A phone may take the graphics away while the page is in the background.
  life.listen(canvas, 'webglcontextlost', (event) => { event.preventDefault(); });
  life.listen(canvas, 'webglcontextrestored', start);
  start();
};
