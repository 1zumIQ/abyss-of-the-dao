import { parseWgsl, validate } from 'naga-wasm';
import { describe, expect, it } from 'vitest';
import type { Way } from '../packing';
import { packingOf } from './packing';

describe('packingOf', () => {
  // No single graphics card runs all of them, so a mistake in one would show on other people's devices alone.
  it.each<Way>(['bc7', 'bc4', 'astc', 'eac'])('gives valid WGSL for %s', (way) => {
    using module = parseWgsl(`@group(0) @binding(0) var plain: texture_2d<f32>;\n${packingOf(way)}`);
    using info = validate(module);
    expect(info).toBeDefined();
  });
});
