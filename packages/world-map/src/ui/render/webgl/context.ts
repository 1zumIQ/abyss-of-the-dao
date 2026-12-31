import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import type { Graphics } from '../device';

export function openContext(canvas: Parameters<Graphics>[0], life: Lifetime) {
  const options: WebGLContextAttributes = { alpha: false, antialias: false, depth: false };
  // The browser refuses this one where it has no graphics card to paint with.
  const swift = canvas.getContext('webgl2', { ...options, failIfMajorPerformanceCaveat: true });
  const gl = swift ?? canvas.getContext('webgl2', options);
  if (gl) life.defer(() => { gl.getExtension('WEBGL_lose_context')?.loseContext(); });
  return { gl, software: !swift };
}

export function bindings(gl: WebGL2RenderingContext) {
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

  return { formats, bind, hold, forget, make, frameOf };
}
export type TextureBindings = ReturnType<typeof bindings>;
