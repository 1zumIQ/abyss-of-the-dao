import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import ModalCharacterPage, { generateStaticParams } from './page';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const root = resolve(import.meta.dirname, '../../../../../..');

describe('intercepted character modal route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    window.localStorage.clear();
  });

  it('generates static params for canonical character routes', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).toContainEqual({ version: 'v49', name: '璃宫花火' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
  });

  it('keeps the route page free of request-time modal state', () => {
    const source = readFileSync(join(root, 'src/app/@modal/(.)[version]/characters/[name]/page.tsx'), 'utf8');

    expect(source).toContain('generateStaticParams');
    expect(source).not.toContain('searchParams');
    expect(source).not.toContain('resolveShareLandingFromSearchParams');
    expect(source).not.toContain('getVersionDataset');
    expect(source).not.toContain('modalVersion');
    expect(source).not.toContain('modalSequenceVersion');
  });

  it('renders a route-level modal for a canonical character', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          <ModalInteractionProvider>
            {await ModalCharacterPage({
              params: Promise.resolve({ version: 'v51', name: '林若悠' }),
            })}
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('redirects alias modal URLs to canonical character paths', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }),
    })).rejects.toThrow('NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('returns not found for invalid versions', async () => {
    await expect(ModalCharacterPage({
      params: Promise.resolve({ version: 'latest', name: '林若悠' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('renders a missing-in-version modal instead of 404 when the character exists in other versions', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          <ModalInteractionProvider>
            {await ModalCharacterPage({
              params: Promise.resolve({ version: 'v49', name: '璃宫花火' }),
            })}
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(notFoundMock).not.toHaveBeenCalled();
    expect(await screen.findByRole('dialog', { name: '璃宫花火' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('4.9 暂无璃宫花火的人物设定');
    expect(screen.getByRole('combobox', { name: '详情版本' })).toHaveTextContent('4.9');
  });
});
