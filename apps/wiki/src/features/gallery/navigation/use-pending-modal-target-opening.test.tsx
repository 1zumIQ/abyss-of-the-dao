import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Route } from 'next';
import { MODAL_ROUTE_NAVIGATION_OPTIONS } from '@/features/modal/navigation/route-path';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider, useRouteModalOpeningState } from '@/features/modal/navigation/RouteModalCoordinator';
import type { GalleryCharacter } from '@/features/gallery/gallery';
import { useGalleryPendingModalTargetOpening } from "./use-pending-modal-target-opening";

const router = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  back: vi.fn(),
  prefetch: vi.fn(),
}));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({ usePathname: () => '/v51', useRouter: () => router });
});

const portrait = { url: '/portraits/lin.webp', width: 720, height: 1080 };
const femalePortrait = { url: '/portraits/lin-female.webp', width: 720, height: 1080 };

const namesakePortrait = { url: '/portraits/su.webp', width: 720, height: 1080 };

const characters: GalleryCharacter[] = [{
  // Listed first, and one of its aliases is the next character's name.
  id: 2,
  entryId: 'wiki:2',
  name: '苏琉璃',
  aliases: ['林若悠'],
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '女',
  world: '玄天界',
  realm: '筑基初期',
  realmTier: '筑基期',
  cardSummary: '测试身份',
  portrait: namesakePortrait,
}, {
  id: 1,
  entryId: 'wiki:1',
  name: '林若悠',
  aliases: ['若悠'],
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '男',
  world: '玄天界',
  realm: '筑基初期',
  realmTier: '筑基期',
  cardSummary: '测试身份',
  portrait,
  femalePortrait,
}];

const SOURCE = { kind: 'builtin', version: 'v51' } as const;
const galleryModalOrigin = () => ({
  backgroundPath: '/v51?q=%E6%9E%97' as Route,
  context: { variant: 'gallery' as const, backgroundSearch: '?q=%E6%9E%97' },
});

function OpeningProbe({ consumePendingTarget }: { consumePendingTarget: () => string | undefined }) {
  useGalleryPendingModalTargetOpening({
    source: SOURCE,
    characters,
    galleryModalOrigin,
    consumePendingTarget,
  });
  const opening = useRouteModalOpeningState();

  return (
    <div>
      <output aria-label="opening label">{opening?.label ?? ''}</output>
      <output aria-label="opening kind">{opening?.targetKind ?? ''}</output>
      <output aria-label="opening portrait">{opening?.image?.portrait.url ?? ''}</output>
    </div>
  );
}

function renderPendingOpening(pendingTarget: string) {
  let target: string | undefined = pendingTarget;
  const consumePendingTarget = () => {
    const consumed = target;
    target = undefined;
    return consumed;
  };

  return render(
    <ModalInteractionProvider initialState={{ variant: 'gallery' }}>
      <RouteModalCoordinatorStateProvider>
        <OpeningProbe consumePendingTarget={consumePendingTarget} />
      </RouteModalCoordinatorStateProvider>
    </ModalInteractionProvider>,
  );
}

describe('useGalleryPendingModalTargetOpening', () => {
  beforeEach(() => {
    router.push.mockClear();
  });

  it('opens a pending shared character with its decoded name and portrait', () => {
    renderPendingOpening('/v51/characters/%E8%8B%A5%E6%82%A0?portrait=female#share');

    expect(screen.getByRole('status', { name: 'opening kind' })).toHaveTextContent('character');
    expect(screen.getByRole('status', { name: 'opening label' })).toHaveTextContent('若悠');
    expect(screen.getByRole('status', { name: 'opening portrait' })).toHaveTextContent(femalePortrait.url);
    expect(router.push).toHaveBeenCalledWith(
      '/modal/v51/characters/%E8%8B%A5%E6%82%A0?portrait=female#share',
      MODAL_ROUTE_NAVIGATION_OPTIONS,
    );
  });

  it('opens a pending character by its own name before another character with that alias', () => {
    renderPendingOpening('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0#share');

    expect(screen.getByRole('status', { name: 'opening label' })).toHaveTextContent('林若悠');
    expect(screen.getByRole('status', { name: 'opening portrait' })).toHaveTextContent(portrait.url);
  });

  it('opens a pending lore entry with the title after the entry id', () => {
    renderPendingOpening('/v51/lore/%E5%8A%BF%E5%8A%9B/12-%E7%8E%89%E7%81%B5-%E5%AE%AB');

    expect(screen.getByRole('status', { name: 'opening kind' })).toHaveTextContent('lore');
    expect(screen.getByRole('status', { name: 'opening label' })).toHaveTextContent('玉灵-宫');
    expect(screen.getByRole('status', { name: 'opening portrait' })).toBeEmptyDOMElement();
    expect(router.push).toHaveBeenCalledWith(
      '/modal/v51/lore/%E5%8A%BF%E5%8A%9B/12-%E7%8E%89%E7%81%B5-%E5%AE%AB',
      MODAL_ROUTE_NAVIGATION_OPTIONS,
    );
  });

  it('names a pending lore entry whose title holds a slash as its page does', () => {
    renderPendingOpening('/v51/lore/%E5%85%B6%E5%AE%83%E5%BA%95%E5%B1%82%E6%9C%BA%E5%88%B6/1-%E7%A7%98%E5%A2%83~2F%E9%81%97%E8%BF%B9%E7%94%9F%E6%88%90');

    expect(screen.getByRole('status', { name: 'opening label' })).toHaveTextContent('秘境/遗迹生成');
  });

  it('keeps malformed URI segments as raw names', () => {
    renderPendingOpening('/v51/lore/%E5%8A%BF%E5%8A%9B/%E0%A4%A');

    expect(screen.getByRole('status', { name: 'opening label' })).toHaveTextContent('%E0%A4%A');
  });

  it('opens a non-canonical pending path as an unnamed character', () => {
    renderPendingOpening('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0/extra');

    expect(screen.getByRole('status', { name: 'opening kind' })).toHaveTextContent('character');
    expect(screen.getByRole('status', { name: 'opening label' })).not.toHaveTextContent('林若悠');
    expect(screen.getByRole('status', { name: 'opening portrait' })).toBeEmptyDOMElement();
  });
});
