import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import ModalLorePage, { generateStaticParams } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const root = resolve(import.meta.dirname, '../../../../../../..');

describe('intercepted lore modal route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    window.sessionStorage.clear();
    window.history.replaceState({}, '', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('generates static params for concrete lore entry routes', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
  });

  it('keeps the route page free of request-time modal state', () => {
    const source = readFileSync(join(root, 'src/app/@modal/(.)[version]/lore/[category]/[entry]/page.tsx'), 'utf8');

    expect(source).toContain('generateStaticParams');
    expect(source).toContain('resolveModalLorePage');
    expect(source).not.toContain('searchParams');
    expect(source).not.toContain('shareLanding');
    expect(source).not.toContain('characterSequenceEntries');
  });

  it('renders a route-level modal for a canonical lore entry', async () => {
    render(
      <ModalInteractionProvider>
        {await ModalLorePage({
          params: Promise.resolve({
            version: 'v51',
            category: '境界体系',
            entry: '10-境界',
          }),
        })}
      </ModalInteractionProvider>,
    );

    expect(await screen.findByRole('dialog', { name: '境界' })).toBeInTheDocument();
    expect(screen.getByText('词条 ID')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '分享' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '收藏' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上一个角色' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一个角色' })).not.toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(ModalLorePage({
      params: Promise.resolve({
        version: 'latest',
        category: '境界体系',
        entry: '10-境界',
      }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
