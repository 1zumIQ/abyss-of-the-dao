import { levelsOf, STRIP, type Device } from '../device';

/** The map and the isolated texture check use the same binding and strip upload path. */
export function createTextures(gl: WebGL2RenderingContext) {
  const finer = gl.getExtension('EXT_color_buffer_float') ?? gl.getExtension('EXT_color_buffer_half_float');
  const formats = {
    colour: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
    grey: [gl.R8, gl.RED, gl.UNSIGNED_BYTE],
    pairs: [gl.RG8, gl.RG, gl.UNSIGNED_BYTE],
    fine: finer ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE],
  } as const;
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
  /** One end of a copy between two textures, or what is drawn onto one. */
  function frameOf(end: GLenum, texture: WebGLTexture) {
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(end, frame);
    gl.framebufferTexture2D(end, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return frame;
  }

  function* upload(source: Parameters<Device['texture']>[0], keeping: Parameters<Device['texture']>[1]) {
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
    if (keeping !== 'pairs') gl.generateMipmap(gl.TEXTURE_2D);
    return made;
  }

  return { formats, bind, hold, forget, make, frameOf, upload };
}
