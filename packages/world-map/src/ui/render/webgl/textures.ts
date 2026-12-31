import { levelsOf, STRIP, type Device } from '../device';
import type { Packed } from '../packing';
import { bindings } from './context';
import { createPacking } from './packing';

/** Map and check use the same upload, mip generation and packing steps. */
export function createTextures(gl: WebGL2RenderingContext, only?: Packed) {
  const tools = bindings(gl);
  const { formats, hold, make, forget } = tools;
  const packing = createPacking(gl, tools, only);

  function* texture(source: Parameters<Device['texture']>[0], keeping: Parameters<Device['texture']>[1] = 'exact', inspect?: (plain: WebGLTexture) => void) {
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
    if (keeping === 'pairs') return made;
    gl.generateMipmap(gl.TEXTURE_2D);
    if (keeping === 'exact' || !packing.packs(keeping)) return made;
    inspect?.(made);
    yield;
    const packed = yield* packing.pack(made, source, levels, keeping);
    forget(made);
    return packed;
  }

  return { ...tools, texture, packing };
}
