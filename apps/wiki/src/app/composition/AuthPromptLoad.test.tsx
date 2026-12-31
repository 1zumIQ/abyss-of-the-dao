import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { InertApplauseStore } from '@daoyuan/applause/client/inert-store';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import { encodeAuthSessionResponse } from '@daoyuan/auth/contracts';
import { useAuth } from '@daoyuan/auth/wiki/client';
import { translate } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { ToastProvider } from '@daoyuan/ui/toast';
import { AuthClientComposition } from './AuthClientComposition';

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ usePathname: () => '/v52' });
});

// What a page kept open across a deployment gets for a chunk that no longer exists.
vi.mock('./AuthPromptDialog', () => { throw new TypeError('Failed to fetch dynamically imported module'); });

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

function RequireSession({ onAnswer }: { onAnswer: (allowed: boolean) => void }) {
  const { requireSession } = useAuth();
  return (
    <button type="button" onClick={() => { void Promise.resolve(requireSession()).then(onAnswer); }}>
      require session
    </button>
  );
}

it('answers a sign-in whose prompt cannot load as dismissed, and says so', async () => {
  const reportError = vi.fn();
  vi.stubGlobal('reportError', reportError);
  vi.spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(encodeAuthSessionResponse({
    authenticated: false,
    reason: 'cookie-missing',
  })));
  const answers: boolean[] = [];
  render(
    <ToastProvider>
      <ApplauseProvider store={new InertApplauseStore()} enableLifecycle={false}>
        <AuthClientComposition><RequireSession onAnswer={(allowed) => { answers.push(allowed); }} /></AuthClientComposition>
      </ApplauseProvider>
    </ToastProvider>,
  );

  fireEvent.click(screen.getByRole('button', { name: 'require session' }));

  await waitFor(() => expect(answers).toEqual([false]));
  expect((await screen.findAllByText(translate(uiMessages, 'en', 'partUnavailable'))).length).toBeGreaterThan(0);
  expect(reportError).toHaveBeenCalledOnce();
});
