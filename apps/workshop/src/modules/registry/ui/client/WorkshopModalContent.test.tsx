/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/catalog/modal/asset';
import { postEmbedClose } from '@daoyuan/catalog/embed/ui/modal-bridge';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '#test/workshop-modal-asset-fixture';

import { WorkshopModalContent } from './WorkshopModalContent';

vi.mock('@daoyuan/catalog/embed/ui/modal-bridge', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/catalog/embed/ui/modal-bridge')>(),
  postEmbedClose: vi.fn(),
}));

function asset(entryType: 'character' | 'worldbook') {
  return workshopModalAssetCodecV4.encode({
    type: 'workshop',
    packageId: workshopModalTestIds.packageId,
    version: workshopModalTestIds.version,
    entryId: workshopModalTestIds.entryId,
    entryType,
    document: createWorkshopModalTestDocument(),
  });
}

describe('WorkshopModalContent', () => {
  beforeEach(() => {
    vi.mocked(postEmbedClose).mockClear();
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

    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(screen.getByRole('img', { name: '夜景' })).toHaveAttribute(
      'src',
      workshopModalTestIds.alternateImageUrl,
    );

    const detailLink = screen.getByRole('link', { name: /在 Workshop 查看此版本/ });
    expect(detailLink).toHaveAttribute('target', '_blank');
    expect(detailLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.queryByRole('button', { name: /点赞|分享|收藏|安装/ })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(postEmbedClose).toHaveBeenCalledOnce();
  });

  it('uses the worldbook semantic label without requiring a detail link', () => {
    render(<WorkshopModalContent asset={asset('worldbook')} />);

    expect(screen.getByText('世界书')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /在 Workshop 查看此版本/ })).not.toBeInTheDocument();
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
