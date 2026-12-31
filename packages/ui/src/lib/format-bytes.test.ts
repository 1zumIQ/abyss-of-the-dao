import { describe, expect, it } from 'vitest';

import { formatBytes } from './format-bytes';

describe('formatBytes', () => {
  it('formats public sizes in binary units', () => {
    expect(formatBytes(1_536)).toBe('1.5 KiB');
  });
});
