/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps, ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';

import { PackageCoverControl } from './PackageCoverControl';

const mockedApi = vi.hoisted(() => ({
  deleteCover: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));
const mockedController = vi.hoisted(() => ({
  structural: vi.fn(),
}));
const mockedImage = vi.hoisted(() => ({
  props: null as Readonly<Record<string, unknown>> | null,
}));

vi.mock('../../api/assets', () => ({
  deleteCover: mockedApi.deleteCover,
}));
vi.mock('../../api/asset-preview', () => ({
  draftAssetPreviewPath: (target: {
    draftId: string;
    assetId: string;
    contentVersion: string;
  }) => (
    `/workshop/api/drafts/${target.draftId}/assets/${target.assetId}/preview/${target.contentVersion}`
  ),
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: mockedApi.uploadAndAttachImage,
}));

vi.mock('../use-draft-assets', () => ({
  useDraftAssets: (initial: WorkshopAuthoringAssetsReadModelV1) => ({
    snapshot: {
      value: initial.assets,
      message: null,
    },
    structural: mockedController.structural,
  }),
}));

vi.mock('#workshop/image-components', () => ({
  ThumbnailImage: (props: Readonly<Record<string, unknown>>) => {
    mockedImage.props = props;
    return <span data-testid="image" />;
  },
}));

vi.mock('@daoyuan/ui/button', () => ({
  Button: ({ children, ...props }: ComponentProps<'button'>) => (
    <button {...props}>{children}</button>
  ),
}));

vi.mock('@/modules/shell/ui/WorkshopOverlay', () => ({
  WorkshopModal: ({
    children,
    open,
  }: Readonly<{ children: ReactNode; open: boolean }>) => (
    open ? <div>{children}</div> : null
  ),
  WorkshopModalContent: ({ children }: Readonly<{ children: ReactNode }>) => (
    <div>{children}</div>
  ),
  WorkshopModalDescription: ({ children }: Readonly<{ children: ReactNode }>) => (
    <p>{children}</p>
  ),
  WorkshopModalTitle: ({ children }: Readonly<{ children: ReactNode }>) => (
    <h2>{children}</h2>
  ),
  WorkshopOverlayBody: ({ children }: Readonly<{ children: ReactNode }>) => (
    <div>{children}</div>
  ),
  WorkshopOverlayHeader: ({ children }: Readonly<{ children: ReactNode }>) => (
    <div>{children}</div>
  ),
}));

vi.mock('../../components/image-quick-upload', () => ({
  ImageQuickUpload: ({
    onUpload,
  }: Readonly<{
    onUpload: (
      file: File,
      onProgress: (percentage: number) => void,
    ) => Promise<void>;
  }>) => (
    <button
      type="button"
      onClick={() => void onUpload(
        new File(['cover'], 'cover.png', { type: 'image/png' }),
        () => undefined,
      )}
    >
      执行封面上传
    </button>
  ),
}));

vi.mock('../../components/confirm-dialog', () => ({
  ConfirmDialog: ({
    onConfirm,
    open,
  }: Readonly<{ onConfirm: () => void; open: boolean }>) => (
    open
      ? <button type="button" onClick={onConfirm}>确认移除封面</button>
      : null
  ),
}));

const draftId = '018f0000-0000-7000-8000-000000000001';
const assetId = 'asset_018f0000-0000-7000-8000-000000000002';
const contentVersion = 'a'.repeat(64);

function assets(withCover: boolean): WorkshopAuthoringAssetsReadModelV1 {
  return {
    draftId,
    revision: 7,
    assets: withCover
      ? [{
          assetId,
          label: 'Package 封面',
          path: 'assets/cover.webp',
          source: 'draft_private',
          mimeType: 'image/webp',
          width: 1_600,
          height: 900,
          byteLength: 4_096,
          previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion },
        }]
      : [],
  };
}

describe('PackageCoverControl', () => {
  beforeEach(() => {
    mockedImage.props = null;
    mockedController.structural.mockReset();
    mockedController.structural.mockImplementation(async (
      mutation: (expectedRevision: number) => Promise<unknown>,
    ) => mutation(7));
    mockedApi.uploadAndAttachImage.mockReset();
    mockedApi.uploadAndAttachImage.mockResolvedValue({
      attached: { revision: 8 },
      normalized: {},
    });
    mockedApi.deleteCover.mockReset();
    mockedApi.deleteCover.mockResolvedValue({ revision: 8 });
  });

  it('reveals the accepted fallback copy on demand and creates only the reserved cover path', async () => {
    render(<PackageCoverControl editable initial={assets(false)} />);

    expect(screen.getByText('未设置显式封面')).toBeTruthy();
    expect(screen.queryByText(/稳定排序的第一张图片/u)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '查看公开封面说明' }));
    expect(await screen.findByText(/稳定排序的第一张图片/u)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '上传' }));
    fireEvent.click(screen.getByRole('button', { name: '执行封面上传' }));

    await waitFor(() => expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({
        draftId,
        expectedRevision: 7,
        operation: {
          kind: 'create',
          label: 'Package 封面',
          path: 'assets/cover.webp',
        },
      }),
    ));
    expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );
  });

  it('previews privately without optimization and replaces or removes the same asset', async () => {
    render(<PackageCoverControl editable initial={assets(true)} />);

    expect(screen.getByTestId('image')).toBeTruthy();
    expect(mockedImage.props).toMatchObject({
      source: {
        url: `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${contentVersion}`,
        width: 1_600,
        height: 900,
      },
      alt: '',
      fill: true,
      sizes: '10rem',
      unoptimized: true,
    });

    fireEvent.click(screen.getByRole('button', { name: '替换' }));
    fireEvent.click(screen.getByRole('button', { name: '执行封面上传' }));
    await waitFor(() => expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: { kind: 'replace', assetId },
      }),
    ));
    expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );

    fireEvent.click(screen.getByRole('button', { name: '移除' }));
    fireEvent.click(screen.getByRole('button', { name: '确认移除封面' }));
    await waitFor(() => expect(mockedApi.deleteCover).toHaveBeenCalledWith({
      draftId,
      assetId,
      expectedRevision: 7,
    }));
  });
});
