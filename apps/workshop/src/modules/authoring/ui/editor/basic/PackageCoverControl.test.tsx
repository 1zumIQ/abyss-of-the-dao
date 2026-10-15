/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@/modules/authoring/domain';

import { PackageCoverControl } from './PackageCoverControl';
import { DraftMutationRequestError } from '../../failures';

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
    get snapshot() {
      return { value: initial.assets, message: mockedController.message };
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
  afterEach(() => { act(() => setClientLocale('en')); });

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
    expect(screen.queryByText(/first image/ui)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: "View help for Work cover" }));
    expect(await screen.findByText(/first image/ui)).toBeTruthy();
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

  it('shows one localized committed-upload outcome when the draft refresh fails', async () => {
    mockedController.structural.mockImplementation(async (
      mutation: (expectedRevision: number) => Promise<unknown>,
    ) => {
      await mutation(7);
      mockedController.message = 'Changes applied. Reload the draft to see them.';
    });
    act(() => setClientLocale('zh'));
    render(<LocaleProvider><PackageCoverControl editable initial={assets(false)} /></LocaleProvider>);
    fireEvent.drop(screen.getByRole('button', { name: '选择封面图片' }), {
      dataTransfer: { files: [new File(['cover'], 'cover.png', { type: 'image/png' })] },
    });
    fireEvent.click(screen.getByRole('button', { name: '上传' }));

    const feedback = await screen.findByRole('alert', { name: '作品封面操作' });
    expect(feedback).toHaveTextContent(/封面已更新.*刷新失败.*重新加载草稿/);
    expect(feedback).not.toHaveTextContent(/更改已生效|Changes applied/);
  });

  it('keeps the committed removal explicit without repeating the generic success message', async () => {
    mockedController.structural.mockImplementation(async (
      mutation: (expectedRevision: number) => Promise<unknown>,
    ) => {
      await mutation(7);
      mockedController.message = 'Changes applied. Reload the draft to see them.';
    });
    render(<PackageCoverControl editable initial={assets(true)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove cover' }));

    const feedback = await screen.findByRole('alert', { name: 'Work cover actions' });
    expect(feedback).toHaveTextContent(/Cover removed.*refresh failed.*Reload/);
    expect(feedback).not.toHaveTextContent(/Changes applied|Cover updated/);
  });

  it('does not claim the cover was updated when the upload outcome is unconfirmed', async () => {
    mockedApi.uploadAndAttachImage.mockRejectedValue(new DraftMutationRequestError('private request detail', true));
    render(<PackageCoverControl editable initial={assets(false)} />);
    uploadCover();

    expect(await screen.findByText(/could not confirm whether this completed/i)).toBeInTheDocument();
    expect(screen.queryByText(/Cover updated|preview refresh failed|private request detail/)).not.toBeInTheDocument();
  });

  it('does not attribute a later uncertain action to a previous successful cover upload', async () => {
    const initial = assets(false);
    const view = render(<PackageCoverControl editable initial={initial} />);
    uploadCover();
    expect(await screen.findByRole('status', { name: 'Work cover actions' })).toHaveTextContent('Cover updated');

    mockedController.message = 'We could not confirm whether this completed. Reload before continuing.';
    view.rerender(<PackageCoverControl editable initial={initial} />);

    const feedback = screen.getByRole('alert', { name: 'Work cover actions' });
    expect(feedback).toHaveTextContent(/could not confirm/);
    expect(feedback).not.toHaveTextContent(/Cover updated|preview refresh failed/);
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
