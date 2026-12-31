import type { Lifetime } from '@daoyuan/effect-kit/lifetime';
import * as Effect from 'effect/Effect';
import * as Schedule from 'effect/Schedule';
import { atOnce } from '../render/device';
import { openContext } from '../render/webgl/context';
import { compiled } from '../render/webgl/program';
import { createTextures } from '../render/webgl/textures';
import { side } from './inputs';
import { mips, type Check, type Send } from './pixels';

/** The check owns this canvas. Never change a binding on the running map. */
export const webgl = Effect.fn('map.checkWebGL')(function* (life: Lifetime, send: Send) {
  const { gl } = openContext(new OffscreenCanvas(side, side), life);
  if (!gl) throw new Error('No WebGL context for the check');
  const { texture, packing, hold, forget } = createTextures(gl, 'packed');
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
  yield* Effect.sync(() => packing.ready && program.ready()).pipe(
    Effect.repeat({ schedule: Schedule.spaced('10 millis'), until: (ready) => ready }),
  );
  const sample = (picture: WebGLTexture) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, side, side);
    hold(picture);
    program.use();
    const read = (mip: number) => {
      gl.uniform1i(level, mip);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      const data = new Uint8Array(side * side * 4);
      gl.readPixels(0, 0, side, side, gl.RGBA, gl.UNSIGNED_BYTE, data);
      if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL texture check failed');
      return data;
    };
    return { levels: mips.map(read), filtered: [read(-1)] };
  };
  const check: Check = (bitmap, _, show) => Effect.sync(() => {
    let before: ReturnType<typeof sample> | undefined;
    const made = atOnce(texture(bitmap, 'packed', (plain) => {
      before = sample(plain);
      show('uploaded', before.levels);
    }));
    const after = sample(made);
    forget(made);
    show(before ? 'compressed' : 'uploaded', after.levels, before?.levels);
    show('sampled', after.filtered, before?.filtered);
  });
  return check;
});
