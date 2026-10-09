/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/catalog/modal/asset';
import { postEmbedClose } from '@daoyuan/catalog/embed/ui/modal-bridge';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '#test/workshop-modal-asset-fixture';

import { WorkshopModalContent } from './WorkshopModalContent';

beforeAll(async () => {
  // Compile the real Markdown renderer before DOM wait timers start.
  await import('@/modules/registry/ui/SafeMarkdown');
});

vi.mock('@daoyuan/catalog/embed/ui/modal-bridge', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/catalog/embed/ui/modal-bridge')>(),
  postEmbedClose: vi.fn(),
}));

function themedImage(theme: string, comment: string) {
  return {
    url: `https://assets.example/${theme}.webp`,
    theme,
    tags: [],
    comment,
  };
}

const themedImages = [
  themedImage('default', '默认立绘'),
  themedImage('nai', 'NAI 立绘'),
  themedImage('wedding', '婚服立绘'),
  themedImage('female', '女版立绘'),
  themedImage('special', '特殊立绘'),
] satisfies ReturnType<typeof createWorkshopModalTestDocument>['images'];

const originalMatchMedia = window.matchMedia;

function useMobileViewport() {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 45rem)',
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function asset(
  entryType: 'character' | 'worldbook',
  images?: ReturnType<typeof createWorkshopModalTestDocument>['images'],
) {
  const document = createWorkshopModalTestDocument();
  return workshopModalAssetCodecV4.encode({
    type: 'workshop',
    packageId: workshopModalTestIds.packageId,
    version: workshopModalTestIds.version,
    entryId: workshopModalTestIds.entryId,
    entryType,
    document: { ...document, images: images ?? document.images },
  });
}

describe('WorkshopModalContent', () => {
  beforeEach(() => {
    vi.mocked(postEmbedClose).mockClear();
  });

  afterEach(() => {
    window.matchMedia = originalMatchMedia;
  });

  it('renders the Workshop projection with shared media and no Wiki actions', async () => {
    render(
      <WorkshopModalContent
        asset={asset('character')}
        detailHref="/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0"
      />,
    );

    expect(screen.getByRole('dialog', { name: '云海访客' })).toBeInTheDocument();
    expect(screen.getByText('角色')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '来自 Workshop 的正文' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '云海立绘' })).toHaveAttribute(
      'src',
      workshopModalTestIds.imageUrl,
    );

    fireEvent.click(screen.getByRole('button', { name: '第 2 张立绘' }));
    expect(screen.getByRole('img', { name: '夜景' })).toHaveAttribute(
      'src',
      workshopModalTestIds.alternateImageUrl,
    );
    expect(screen.queryByRole('button', { name: '上一张图片' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一张图片' })).not.toBeInTheDocument();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();

    const detailLink = screen.getByRole('link', { name: /在 Workshop 查看此版本/ });
    const header = screen.getByRole('heading', { name: '云海访客' }).closest('header');
    expect(header).not.toBeNull();
    const controls = document.querySelector('.c-modal-frame__controls');
    expect(controls).not.toBeNull();
    expect(within(controls as HTMLElement).getByRole('link', { name: /在 Workshop 查看此版本/ }))
      .toBe(detailLink);
    expect(within(header!).queryByRole('link', { name: /在 Workshop 查看此版本/ }))
      .not.toBeInTheDocument();
    expect(detailLink).toHaveAttribute(
      'href',
      '/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0',
    );
    expect(detailLink).toHaveAttribute('target', '_blank');
    expect(detailLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(detailLink).toHaveAttribute('title', '在 Workshop 查看此版本');
    expect(detailLink).not.toHaveTextContent('在 Workshop 查看此版本');
    expect(screen.queryByRole('button', { name: /点赞|分享|收藏|安装/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(postEmbedClose).toHaveBeenCalledOnce();
  });

  it('keeps the detail link in the summary header on mobile viewports', () => {
    useMobileViewport();
    render(
      <WorkshopModalContent
        asset={asset('character')}
        detailHref="/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0"
      />,
    );

    const header = screen.getByRole('heading', { name: '云海访客' }).closest('header');
    expect(header).not.toBeNull();
    expect(within(header!).getByRole('link', { name: /在 Workshop 查看此版本/ }))
      .toHaveAttribute('href', '/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0');
    const controls = document.querySelector('.c-modal-frame__controls');
    expect(controls).not.toBeNull();
    expect(within(controls as HTMLElement).queryByRole('link', { name: /在 Workshop 查看此版本/ }))
      .not.toBeInTheDocument();
  });

  it('projects character themes into shared semantic portrait controls', () => {
    render(<WorkshopModalContent asset={asset('character', themedImages)} />);

    const indexSwitch = screen.getByRole('group', { name: '切换立绘' });
    expect(within(indexSwitch).getAllByRole('button')).toHaveLength(3);
    expect(screen.getByRole('switch', { name: '使用女版立绘' })).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: '使用特殊立绘' })).toBeInTheDocument();

    fireEvent.click(within(indexSwitch).getByRole('button', { name: '第 3 张立绘' }));
    expect(screen.getByRole('img', { name: '婚服立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/wedding.webp',
    );

    fireEvent.click(screen.getByRole('switch', { name: '使用女版立绘' }));
    expect(screen.getByRole('img', { name: '女版立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/female.webp',
    );

    fireEvent.click(screen.getByRole('switch', { name: '使用女版立绘' }));
    expect(screen.getByRole('img', { name: '默认立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/default.webp',
    );

    fireEvent.click(screen.getByRole('switch', { name: '使用特殊立绘' }));
    expect(screen.getByRole('img', { name: '特殊立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/special.webp',
    );
    expect(screen.queryByRole('button', { name: '上一张图片' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一张图片' })).not.toBeInTheDocument();
  });

  it('uses index-only controls for worldbook images without requiring a detail link', () => {
    render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

    expect(screen.getByText('世界书')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /在 Workshop 查看此版本/ })).not.toBeInTheDocument();
    const indexSwitch = screen.getByRole('group', { name: '切换图片' });
    expect(within(indexSwitch).getAllByRole('button')).toHaveLength(5);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '上一张图片' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '下一张图片' })).not.toBeInTheDocument();
    const header = screen.getByRole('heading', { name: '云海访客' }).closest('header');
    expect(header).not.toBeNull();
    const revealButton = within(header!).getByRole('button', { name: '展开词条正文' });

    fireEvent.click(within(indexSwitch).getByRole('button', { name: '第 5 张图片' }));
    expect(screen.getByRole('img', { name: '特殊立绘' })).toHaveAttribute(
      'src',
      'https://assets.example/special.webp',
    );

    fireEvent.click(revealButton);
    expect(within(header!).queryByRole('button', { name: '展开词条正文' })).not.toBeInTheDocument();
  });

  it('uses one summary action to reveal the mobile body and preserve focus', async () => {
    useMobileViewport();
    render(<WorkshopModalContent asset={asset('worldbook', themedImages)} />);

    const dialog = screen.getByRole('dialog', { name: '云海访客' });
    const header = screen.getByRole('heading', { name: '云海访客' }).closest('header');
    expect(header).not.toBeNull();
    const reveal = within(header!).getByRole('button', { name: '展开词条正文' });
    expect(screen.getAllByRole('button', { name: /^(阅读正文|展开词条正文)$/ }))
      .toEqual([reveal]);
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '来自 Workshop 的正文' }))
      .not.toBeInTheDocument();

    reveal.focus();
    fireEvent.click(reveal);

    expect(dialog).toHaveFocus();
    expect(await screen.findByRole('heading', { name: '来自 Workshop 的正文' }))
      .toBeInTheDocument();
  });

  it('falls back to a plain reading surface when the entry has no images', async () => {
    const documentWithoutImages = {
      ...createWorkshopModalTestDocument(),
      images: [],
    };
    render(
      <WorkshopModalContent
        asset={workshopModalAssetCodecV4.encode({
          type: 'workshop',
          packageId: workshopModalTestIds.packageId,
          version: workshopModalTestIds.version,
          entryId: workshopModalTestIds.entryId,
          entryType: 'worldbook',
          document: documentWithoutImages,
        })}
      />,
    );

    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: '来自 Workshop 的正文' })).toBeInTheDocument();
  });
});
