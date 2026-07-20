import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

describe('script public headers', () => {
  it('keeps the dedicated applause page embeddable while retaining nosniff', () => {
    const source = readFileSync('next.config.mjs', 'utf8');

    expect(source).toContain("source: '/embed/applause'");
    expect(source).toContain("value: 'frame-ancestors *'");
    expect(source).toContain("key: 'X-Content-Type-Options'");
  });
});
