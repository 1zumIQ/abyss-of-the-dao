import { parseWgsl, validate, writeGlsl, type ShaderStage } from 'naga-wasm';
import { expect, it } from 'vitest';
import { FAMILIES } from '../packing';
import { PIPELINES, type Pipeline } from '../pipelines';
import { BESIDE, drawnPacking } from '../shaders/packing';
import { shadersOf } from '../shaders/source';

/** The GLSL of both stages of a drawing, translated from its WGSL. */
function translated(wgsl: string) {
  using module = parseWgsl(wgsl);
  using info = validate(module);
  // The map counts rows from the south as OpenGL does, so nothing has to be turned. Readers load the text, so it goes without its indents.
  const glsl = (stage: ShaderStage) => writeGlsl(module, info, { version: '300 es', stage, entryPoint: stage, flags: { adjustCoordinateSpace: false } }).code.replace(/\n\s+/g, '\n');
  return { vertex: glsl('vertex'), fragment: glsl('fragment') };
}

it('has the WebGL shaders that follow from the WGSL ones; `pnpm --filter @daoyuan/world-map generate:webgl-shaders` renews them', async () => {
  const shaders = Object.fromEntries((Object.keys(PIPELINES) as Pipeline[]).map((name) => [name, translated(shadersOf(name, 'south'))]));
  const packers = Object.fromEntries(Object.entries(FAMILIES).map(([family, ways]) => [family, Object.fromEntries(Object.entries(ways).map(([keeping, packing]) => [keeping, translated(drawnPacking(packing))]))]));
  await expect(`// Generated from the WGSL shaders by shaders.test.ts. Do not edit.
import type { FAMILIES, Packed } from '../packing';
import type { Pipeline } from '../pipelines';

export type Shaders = Readonly<{ vertex: string; fragment: string }>;
export const SHADERS: Readonly<Record<Pipeline, Shaders>> = ${JSON.stringify(shaders, null, 2)};
/** What packs a picture, by the family that the graphics card reads, and what lays its channels side by side where it reads none. */
export const PACKERS: Readonly<Record<keyof typeof FAMILIES, Readonly<Record<Packed, Shaders>>>> = ${JSON.stringify(packers, null, 2)};
export const BESIDE: Shaders = ${JSON.stringify(translated(BESIDE), null, 2)};
`).toMatchFileSnapshot('./shaders.generated.ts');
});
