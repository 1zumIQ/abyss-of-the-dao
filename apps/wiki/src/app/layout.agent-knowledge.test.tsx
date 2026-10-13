import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const isAgentFriendlyEnabled = vi.hoisted(() => vi.fn());
vi.mock('#publishing/agent-friendly', () => ({ isAgentFriendlyEnabled }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation');
  return createNextNavigationMock();
});
vi.mock('next/font/google', () => ({
  Noto_Sans_SC: () => ({ variable: '--font-sans' }),
  Noto_Serif_SC: () => ({ variable: '--font-serif' }),
}));

import RootLayout from './layout';

let root: Root;
const registerTool = vi.fn().mockResolvedValue(undefined);

beforeEach(() => {
  isAgentFriendlyEnabled.mockReset();
  vi.stubGlobal('matchMedia', (media: string) => ({
    matches: false, media, addListener: vi.fn(), removeListener: vi.fn(),
    addEventListener: vi.fn(), removeEventListener: vi.fn(),
  }));
  Object.defineProperty(document, 'modelContext', {
    configurable: true, value: { registerTool },
  });
  root = createRoot(document);
});

afterEach(async () => {
  await act(async () => root.unmount());
  Reflect.deleteProperty(document, 'modelContext');
  vi.unstubAllGlobals();
});

describe('Wiki root Agent knowledge registration composition', () => {
  it('registers the real Wiki tools when Agent-friendly publishing is enabled', async () => {
    isAgentFriendlyEnabled.mockReturnValue(true);
    await act(async () => root.render(<RootLayout>{null}</RootLayout>));
    await waitFor(() => expect(registerTool).toHaveBeenCalledTimes(2));
    expect(registerTool.mock.calls.map(([tool]) => tool.name)).toEqual([
      'daoyuan.wiki.search', 'daoyuan.wiki.read',
    ]);
  });

  it.each([false, 'invalid'])('fails closed for Agent-friendly configuration %s', async (configuration) => {
    isAgentFriendlyEnabled.mockImplementation(() => {
      if (configuration === 'invalid') throw new Error('invalid flag');
      return configuration;
    });
    await act(async () => root.render(<RootLayout>{null}</RootLayout>));
    expect(registerTool).not.toHaveBeenCalled();
  });
});
