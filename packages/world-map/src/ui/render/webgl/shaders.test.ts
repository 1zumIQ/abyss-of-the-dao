import { parseWgsl, validate, writeGlsl, type ShaderStage } from 'naga-wasm';
import { expect, it } from 'vitest';
import { PIPELINES, type Pipeline } from '../pipelines';
import { shadersOf } from '../shaders/source';

/** The GLSL of both stages of a pipeline, translated from its WGSL. */
function translated(name: Pipeline) {
  using module = parseWgsl(shadersOf(name, 'south'));
  using info = validate(module);
  // The map counts rows from the south as OpenGL does, so nothing has to be turned. Readers load the text, so it goes without its indents.
  const glsl = (stage: ShaderStage) => writeGlsl(module, info, { version: '300 es', stage, entryPoint: stage, flags: { adjustCoordinateSpace: false } }).code.replace(/\n\s+/g, '\n');
  return { vertex: glsl('vertex'), fragment: glsl('fragment') };
}

it('has the WebGL shaders that follow from the WGSL ones; `pnpm --filter @daoyuan/world-map generate:webgl-shaders` renews them', async () => {
  const shaders = Object.fromEntries((Object.keys(PIPELINES) as Pipeline[]).map((name) => [name, translated(name)]));
  await expect(`// Generated from the WGSL shaders by shaders.test.ts. Do not edit.
import type { Pipeline } from '../pipelines';

export const SHADERS: Readonly<Record<Pipeline, Readonly<{ vertex: string; fragment: string }>>> = ${JSON.stringify(shaders, null, 2)};
`).toMatchFileSnapshot('./shaders.generated.ts');
});
