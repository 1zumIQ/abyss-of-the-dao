import * as Effect from 'effect/Effect';
import { atOnce, levelsOf } from '../render/device';
import { createPacking } from '../render/webgl/packing';
import { compiled } from '../render/webgl/program';
import { createTextures } from '../render/webgl/textures';
import { side } from './inputs';
import type { Check, Send } from './pixels';

/** The check owns this canvas. Never change a binding on the running map. */
export const webgl = Effect.fn('map.checkWebGL')(function* (gl: WebGL2RenderingContext, send: Send) {
  const tools = createTextures(gl);
  const packing = createPacking(gl, tools);
  send({ kind: 'device', api: 'WebGL 2', format: packing.format });
  let level: WebGLUniformLocation | null = null;
  const program = compiled(gl, 'texture check', {
    vertex: `#version 300 es
out vec2 at;
void main() {
  at = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(at * 2.0 - 1.0, 0.0, 1.0);
}`,
    fragment: `#version 300 es
precision highp float;
in vec2 at;
uniform highp sampler2D picture;
uniform int level;
out vec4 color;
void main() {
  color = level < 0 ? texture(picture, at) : texelFetch(picture, ivec2(at * vec2(textureSize(picture, level))), level);
}`,
  }, (made) => { level = gl.getUniformLocation(made, 'level'); });
  while (!packing.ready || !program.ready()) yield* Effect.sleep('10 millis');
  function sample(texture: WebGLTexture) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, side, side);
    tools.hold(texture);
    program.use();
    const read = (mip: number) => {
      gl.uniform1i(level, mip);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const data = new Uint8Array(side * side * 4);
      gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL texture check failed');
      return data;
    };
    return { levels: [0, 1, 2].map(read), filtered: [read(-1)] };
  }
  const check: Check = (bitmap, _, show) => Effect.sync(() => {
    const plain = atOnce(tools.upload(bitmap, 'packed'));
    const before = sample(plain);
    show('uploaded', before.levels);
    if (packing.packs('packed')) {
      const packed = atOnce(packing.pack(plain, bitmap, levelsOf(bitmap.width, bitmap.height), 'packed'));
      const after = sample(packed);
      show('compressed', after.levels, before.levels);
      show('sampled', after.filtered, before.filtered);
      tools.forget(packed);
    } else show('sampled', before.filtered);
    tools.forget(plain);
  });
  return check;
});
