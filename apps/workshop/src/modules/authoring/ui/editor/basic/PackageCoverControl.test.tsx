/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';

import { PackageCoverControl } from './PackageCoverControl';

const mockedApi = vi.hoisted(() => ({
  deleteCover: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));
const mockedController = vi.hoisted(() => ({
  structural: vi.fn(),
  message: null as string | null,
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
      message: mockedController.message,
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

vi.mock('../../components/confirm-dialog', () => ({
  ConfirmDialog: ({
    onConfirm,
    open,
  }: Readonly<{ onConfirm: () => void; open: boolean }>) => (
    open
      ? <button type="button" onClick={onConfirm}>{"Remove cover"}</button>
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

function uploadCover() {
  fireEvent.drop(screen.getByRole('button', { name: "Select cover image" }), {
    dataTransfer: {
      files: [new File(['cover'], 'cover.png', { type: 'image/png' })],
    },
  });
  fireEvent.click(screen.getByRole('button', { name: "Upload" }));
}

describe('PackageCoverControl', () => {
  beforeEach(() => {
    mockedImage.props = null;
    mockedController.message = null;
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

  it('shows the shared quick upload inline and creates only the reserved cover path', async () => {
    render(<PackageCoverControl editable initial={assets(false)} />);

    expect(screen.getByText("No work cover set")).toBeTruthy();
    expect(screen.getByRole('region', { name: "Upload work cover" })).toBeTruthy();
    expect(screen.getByRole('button', { name: "Select cover image" })).toBeTruthy();
    expect(screen.queryByText(/first work image/ui)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "View help for Work cover" }));
    expect(await screen.findByText(/first work image/ui)).toBeTruthy();
    uploadCover();

    await waitFor(() => expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({
        draftId,
        expectedRevision: 7,
        operation: {
          kind: 'create',
          label: "Package cover",
          path: 'assets/cover.webp',
        },
      }),
    ));
    expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );
    expect(await screen.findByRole('status', { name: "Work cover actions" })).toHaveTextContent("Cover updated");
    expect(screen.getByRole('button', { name: "View Work cover actions feedback" })).toBeEnabled();
  });

  it('keeps the completed upload explicit when refreshing the cover fails', async () => {
    mockedController.structural.mockImplementation(async (
      mutation: (expectedRevision: number) => Promise<unknown>,
    ) => {
      await mutation(7);
      mockedController.message = 'Cover list refresh failed. Reload the draft.';
    });
    render(<PackageCoverControl editable initial={assets(false)} />);

    uploadCover();

    const feedback = await screen.findByRole('alert', { name: "Work cover actions" });
    expect(feedback).toHaveTextContent("Cover updated");
    expect(feedback).toHaveTextContent('refresh failed');
    expect(feedback).toHaveTextContent("Reload");
    expect(screen.getByRole('button', { name: "View Work cover actions error" })).toBeEnabled();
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

    uploadCover();
    await waitFor(() => expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({
        operation: { kind: 'replace', assetId },
      }),
    ));
    expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );

    fireEvent.click(screen.getByRole('button', { name: "Remove" }));
    fireEvent.click(screen.getByRole('button', { name: "Remove cover" }));
    await waitFor(() => expect(mockedApi.deleteCover).toHaveBeenCalledWith({
      draftId,
      assetId,
      expectedRevision: 7,
    }));
  });
});
