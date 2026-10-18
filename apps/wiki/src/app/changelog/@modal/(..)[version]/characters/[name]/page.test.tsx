import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import type { ReactNode } from 'react';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { resolveChangelogModalRoute } from '@/modules/catalog/changelog/modal-opening';
import ChangelogModalCharacterPage, { generateStaticParams } from './page';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';

const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const backMock = vi.hoisted(() => vi.fn());

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({
    push: pushMock,
    replace: replaceMock,
    back: backMock,
    prefetch: vi.fn(),
  }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

describe('changelog intercepted character modal route', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    pushMock.mockClear();
    backMock.mockClear();
    redirectMock.mockClear();
    notFoundMock.mockClear();
    window.localStorage.clear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  function renderChangelogModal(node: ReactNode) {
    return render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          <ModalInteractionProvider
            initialState={{
              variant: 'changelog',
              closeToPath: '/changelog',
              closeStrategy: 'history-first',
              resolveRoute: resolveChangelogModalRoute,
              characterSequenceEntries: [
                { version: 'v51', name: '许千寻' },
                { version: 'v50', name: '璃宫花火' },
                { version: 'v51', name: '林若悠' },
                { version: 'v51', name: '乔梦玉' },
              ],
            }}
          >
            {node}
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );
  }

  it('generates static params for canonical character routes', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
  });

  it('renders a changelog modal for a canonical character and closes back to changelog', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/changelog');
    window.history.pushState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderChangelogModal(
      await ChangelogModalCharacterPage({
        params: Promise.resolve({ version: 'v51', name: '林若悠' }),
      }),
    );

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '上一个角色' })).toBeEnabled();
    expect(screen.getByRole('button', { name: '下一个角色' })).toBeEnabled();

    await user.click(screen.getByRole('button', { name: '关闭详情' }));

    expect(backMock).toHaveBeenCalledTimes(1);
    expect(replaceMock).not.toHaveBeenCalledWith('/changelog');
  });

  it('navigates to the next character through the changelog modal route without modal query', async () => {
    const user = userEvent.setup();

    renderChangelogModal(
      await ChangelogModalCharacterPage({
        params: Promise.resolve({ version: 'v51', name: '林若悠' }),
      }),
    );

    await user.click(await screen.findByRole('button', { name: '下一个角色' }));

    const [target, options] = replaceMock.mock.calls.at(-1) ?? [];
    expect(target).toMatch(/^\/changelog\/\(\.\.\)v51\/characters\/[^?]+$/);
    expect(target).not.toContain('modalVersion');
    expect(target).not.toContain('modalSequenceVersion');
    expect(options).toEqual({ scroll: false });
  });

  it('uses the changelog page character list order for previous and next navigation', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51/characters/%E8%AE%B8%E5%8D%83%E5%AF%BB');

    renderChangelogModal(
      await ChangelogModalCharacterPage({
        params: Promise.resolve({ version: 'v51', name: '许千寻' }),
      }),
    );

    await user.click(await screen.findByRole('button', { name: '下一个角色' }));

    const [target, options] = replaceMock.mock.calls.at(-1) ?? [];
    expect(target).toBe('/changelog/(..)v50/characters/%E7%92%83%E5%AE%AB%E8%8A%B1%E7%81%AB');
    expect(options).toEqual({ scroll: false });
  });

  it('redirects alias modal URLs to clean canonical character paths', async () => {
    await expect(ChangelogModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
    })).rejects.toThrow('NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('returns not found for invalid versions', async () => {
    await expect(ChangelogModalCharacterPage({
      params: Promise.resolve({ version: 'latest', name: '林若悠' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
