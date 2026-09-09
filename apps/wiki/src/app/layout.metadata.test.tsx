import { expect, it, vi } from 'vitest';

vi.mock('next/font/google', () => ({
  Noto_Sans_SC: () => ({ variable: '--font-sans' }),
  Noto_Serif_SC: () => ({ variable: '--font-serif' }),
}));

import { metadata } from './layout';

it('gives Wiki documents a same-origin policy for native login forms', () => {
  expect(metadata.referrer).toBe('same-origin');
});
