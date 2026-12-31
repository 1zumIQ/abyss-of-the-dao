import type { Device, Pixels } from '../device';
import { blocksIn, FAMILIES, PACKED_BYTES, type Packed, type Way } from '../packing';
import { BLOCKS_ROW } from '../shaders/packing';
import { compiled } from './program';
import { BESIDE, PACKERS } from './shaders.generated';

/** The extension that reads what is packed in each way, and its name for that. */
const FORMATS = {
  bc7: ['EXT_texture_compression_bptc', 'COMPRESSED_RGBA_BPTC_UNORM_EXT'], bc4: ['EXT_texture_compression_rgtc', 'COMPRESSED_RED_RGTC1_EXT'],
  astc: ['WEBGL_compressed_texture_astc', 'COMPRESSED_RGBA_ASTC_4x4_KHR'], eac: ['WEBGL_compressed_texture_etc', 'COMPRESSED_R11_EAC'],
} as const satisfies Record<Way, readonly [extension: string, format: string]>;
/** Bytes of a pixel of the drawing that holds the blocks. */
const HELD = 16;

type Size = Pick<Pixels, 'width' | 'height'>;
/** What of the device it works with. */
type Hands = Readonly<{ /** Takes a texture up to change it. */ hold(texture: WebGLTexture): void; /** Makes a texture that is soft down to so many levels, and takes it up. */ make(levels: number): WebGLTexture; forget(texture: WebGLTexture): void; /** Makes a frame that draws onto a texture or reads it, and takes it up. */ frameOf(end: GLenum, texture: WebGLTexture): WebGLFramebuffer }>;

/** Packs pictures on the graphics card itself as `webgpu/packing.ts` does. WebGL has no compute shaders, so the blocks are drawn, and a buffer that never leaves the card brings them into place. */
export function createPacking(gl: WebGL2RenderingContext, { hold, make, forget, frameOf }: Hands) {
  const family = (['desktop', 'mobile'] as const).find((name) => Object.values(FAMILIES[name]).every(({ way }) => gl.getExtension(FORMATS[way][0])));
  /** What the graphics card calls each way of its family. */
  const formats = new Map(family && Object.values(FAMILIES[family]).map(({ way }) => {
    const [extension, name] = FORMATS[way];
    return [way, (gl.getExtension(extension) as Readonly<Record<string, GLenum>>)[name]];
  }));
  const programs = new Map(family
    ? Object.entries(PACKERS[family]).map(([keeping, shaders]) => [keeping, compiled(gl, `packing ${keeping}`, shaders)])
    : [['apart', compiled(gl, 'channels side by side', BESIDE)]]);

  /** Draws one level of a picture onto a frame. A frame of the map may have been painted since the last one, so nothing is left as it was. */
  function draw(keeping: Packed, plain: WebGLTexture, level: number, frame: WebGLFramebuffer, width: number, height: number) {
    hold(plain);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_BASE_LEVEL, level);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.viewport(0, 0, width, height);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    programs.get(keeping)?.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  return {
    format: family ? FAMILIES[family].packed.way : 'rgba8',
    get ready() { return [...programs.values()].map((program) => program.ready()).every(Boolean); },
    /** Whether the driver refused what packs them, so that no picture can be taken. */
    get refused() { return [...programs.values()].some((program) => program.refused); },
    /** Without a family the channels of a map still stand side by side, and all else is kept as it is. */
    bytes: family ? PACKED_BYTES : { exact: 4, packed: 4, apart: 3, grey: 1 } satisfies Device['bytes'],
    /** Whether a picture has to be packed to be read. */
    packs: (keeping: Packed) => programs.has(keeping),
    /** Gives a packed copy of a picture with all its levels, made step by step. */
    *pack(plain: WebGLTexture, { width, height }: Size, levels: number, keeping: Packed): Generator<undefined, WebGLTexture, undefined> {
      const packing = FAMILIES[family ?? 'desktop'][keeping];
      const all = blocksIn({ width, height }, levels, packing);
      const across = width * packing.channels;
      const packed = make(all.length - 1);
      const format = formats.get(packing.way) ?? gl.R8;
      gl.texStorage2D(gl.TEXTURE_2D, all.length, format, across, height);
      if (!family) {
        const frame = frameOf(gl.FRAMEBUFFER, packed);
        draw(keeping, plain, 0, frame, across, height);
        gl.deleteFramebuffer(frame);
        hold(packed);
        gl.generateMipmap(gl.TEXTURE_2D);
        return packed;
      }
      const [bytesOf, rowsOf] = [(each: (typeof all)[number]) => each.across * each.up * packing.bytes, (bytes: number) => Math.ceil(bytes / HELD / BLOCKS_ROW)];
      const most = rowsOf(bytesOf(all[0]));
      const drawn = make(0);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32UI, BLOCKS_ROW, most);
      const frame = frameOf(gl.FRAMEBUFFER, drawn);
      const blocks = gl.createBuffer();
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, blocks);
      gl.bufferData(gl.PIXEL_PACK_BUFFER, most * BLOCKS_ROW * HELD, gl.STREAM_COPY);
      gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
      for (const each of all) {
        const { level } = each;
        const rows = rowsOf(bytesOf(each));
        draw(keeping, plain, level, frame, BLOCKS_ROW, rows);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, blocks);
        gl.readPixels(0, 0, BLOCKS_ROW, rows, gl.RGBA_INTEGER, gl.UNSIGNED_INT, 0);
        gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
        hold(packed);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, blocks);
        gl.compressedTexSubImage2D(gl.TEXTURE_2D, level, 0, 0, Math.max(across >> level, 1), Math.max(height >> level, 1), format, bytesOf(each), 0);
        gl.bindBuffer(gl.PIXEL_UNPACK_BUFFER, null);
        // The finest level is three quarters of the work, so all others go together.
        if (level === 0) yield;
      }
      gl.deleteFramebuffer(frame);
      gl.deleteBuffer(blocks);
      forget(drawn);
      return packed;
    },
  };
}
