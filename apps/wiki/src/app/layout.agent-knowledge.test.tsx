import { encodeAuthSessionResponse } from '@daoyuan/auth/contracts';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest';

const isAgentFriendlyEnabled = vi.hoisted(() => vi.fn());
vi.mock('#publishing/agent-friendly', () => ({ isAgentFriendlyEnabled }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock();
});
import EmbedLayout from './(embed)/[locale]/embed/layout';
import RootLayout from './[locale]/layout';

let root: Root;
let consoleError: MockInstance<typeof console.error>;
const registerTool = vi.fn().mockResolvedValue(undefined);
// The root layout's inline scripts arrive in server HTML. React warns once when this
// client-only render creates them instead; any other console error still fails.
const CLIENT_SCRIPT_WARNING = 'Encountered a script tag while rendering React component.';

beforeEach(() => {
  consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  isAgentFriendlyEnabled.mockReset();
  vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => {
    if (String(input) !== '/api/auth/session') throw new Error(`Unexpected request ${String(input)}`);
    return Response.json(encodeAuthSessionResponse({
      authenticated: false, reason: 'cookie-missing',
    }));
  }));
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
  expect(consoleError.mock.calls.filter(([message]) => !String(message).startsWith(CLIENT_SCRIPT_WARNING)))
    .toEqual([]);
  Reflect.deleteProperty(document, 'modelContext');
  vi.unstubAllGlobals();
});

describe('Wiki root Agent knowledge registration composition', () => {
  it('registers the real Wiki tools when Agent-friendly publishing is enabled', async () => {
    isAgentFriendlyEnabled.mockReturnValue(true);
    const layout = await RootLayout({ children: null, params: Promise.resolve({ locale: 'en' }) });
    await act(async () => root.render(layout));
    await waitFor(() => expect(registerTool).toHaveBeenCalledTimes(2));
    expect(registerTool.mock.calls.map(([tool]) => tool.name)).toEqual([
      'daoyuan.wiki.search', 'daoyuan.wiki.read',
    ]);
  });

  it('registers no tools from an embed, which another site hosts', async () => {
    isAgentFriendlyEnabled.mockReturnValue(true);
    const layout = await EmbedLayout({ children: 'embedded', params: Promise.resolve({ locale: 'en' }) });
    await act(async () => root.render(layout));
    await vi.dynamicImportSettled();
    expect(document.body).toHaveTextContent('embedded');
    expect(registerTool).not.toHaveBeenCalled();
  });

  it.each([false, 'invalid'])('fails closed for Agent-friendly configuration %s', async (configuration) => {
    isAgentFriendlyEnabled.mockImplementation(() => {
      if (configuration === 'invalid') throw new Error('invalid flag');
      return configuration;
    });
    const layout = await RootLayout({ children: null, params: Promise.resolve({ locale: 'en' }) });
    // An invalid flag is one record, however many pages render with it.
    await RootLayout({ children: null, params: Promise.resolve({ locale: 'en' }) });
    expect(consoleError.mock.calls.map(([record]) => JSON.parse(String(record)) as unknown)).toEqual(
      configuration === 'invalid' ? [expect.objectContaining({ event: 'wiki_agent_knowledge_config_invalid' })] : [],
    );
    consoleError.mockClear();
    await act(async () => root.render(layout));
    expect(registerTool).not.toHaveBeenCalled();
  });
});
