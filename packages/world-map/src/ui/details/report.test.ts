import { describe, expect, it } from 'vitest';
import type { Result } from './contract';
import { tiles } from './inputs';
import { collectSamples } from './pixels';
import { verdict } from './report';

const snow = new Uint8Array([130, 200, 255, 255, 80, 150, 210, 255]);
const land = new Uint8Array([10, 92, 63, 255, 98, 72, 26, 255]);

describe('terrain diagnostics', () => {
  it('catches black compressed mip levels even when the final view has color', () => {
    const results: Result[] = [];
    const sample = collectSamples((row) => { results.push(row); });
    sample(tiles[0])('uploaded', [land, land]);
    sample(tiles[0])('compressed', [land, new Uint8Array(land.length)], [land, land]);
    sample(tiles[0])('sampled', [land]);
    sample(tiles[1])('sampled', [snow]);
    expect(verdict(results)).toBe('dark');
  });

  it('detects a repeated tile without sending the sampled pixels to the page', () => {
    const results: Result[] = [];
    const sample = collectSamples((row) => { results.push(row); });
    const first = snow.slice();
    sample(tiles[0])('sampled', [first]);
    // Unmapping the first tile detaches its readback before the second arrives.
    structuredClone(first, { transfer: [first.buffer] });
    sample(tiles[1])('sampled', [snow]);
    expect(verdict(results)).toBe('repeated');
    for (const row of results) expect(row).not.toHaveProperty('pixels');
  });

  it('requires both samples and reports a bad GPU copy even when the view looks plausible', () => {
    const results: Result[] = [];
    const sample = collectSamples((row) => { results.push(row); });
    sample(tiles[0])('sampled', [land]);
    expect(verdict(results)).toBe('failure');
    sample(tiles[1])('sampled', [snow]);
    expect(verdict(results)).toBe('passed');
    results.push({ kind: 'blocks', tile: tiles[1], total: 12, different: 1, empty: 0, first: [] });
    expect(verdict(results)).toBe('failure');
  });
});
