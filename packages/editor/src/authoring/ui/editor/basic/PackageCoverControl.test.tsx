/** @vitest-environment jsdom */

import type { DraftSaveMessage } from '../../failures';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { PackageCoverControl } from './PackageCoverControl';
import { DraftMutationRequestError } from '../../failures';

const mockedApi = vi.hoisted(() => ({
  deleteCover: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));
const mockedController = vi.hoisted(() => ({
  structural: vi.fn(),
  message: null as DraftSaveMessage | null,
}));
vi.mock('../../api/assets', () => ({
  deleteCover: mockedApi.deleteCover,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: mockedApi.uploadAndAttachImage,
}));

vi.mock('../use-draft-assets', () => ({
  useDraftAssets: (initial: WorkshopAuthoringAssetsReadModelV1) => ({
    get snapshot() {
      return { value: initial.assets, message: mockedController.message };
    },
    readSnapshot() {
      return { value: initial.assets, message: mockedController.message };
    },
    structural: mockedController.structural,
  }),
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
          label: '封面',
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
  fireEvent.click(screen.getByRole('button', { name: "Upload" }));
  const dialog = screen.getByRole('dialog', { name: "Upload cover" });
  fireEvent.drop(within(dialog).getByRole('button', { name: "Select image" }), {
    dataTransfer: {
      files: [new File(['cover'], 'cover.png', { type: 'image/png' })],
    },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: "Upload" }));
}

describe('PackageCoverControl', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  beforeEach(() => {
    mockedController.message = null;
    mockedController.structural.mockReset();
    mockedController.structural.mockImplementation(async (
      _operation: string,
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

  it('opens the shared quick upload dialog and creates only the reserved cover path', async () => {
    render(<PackageCoverControl editable initial={assets(false)} />);

    expect(screen.queryByRole('button', { name: "Select image" })).not.toBeInTheDocument();
    uploadCover();

    await waitFor(() => expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({
        draftId,
        expectedRevision: 7,
        operation: {
          kind: 'create',
          label: "Cover",
          path: 'assets/cover.webp',
        },
      }),
    ));
    expect(mockedApi.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );
    expect(await screen.findByRole('status', { name: "Cover actions" })).toBeVisible();
    expect(screen.getByRole('button', { name: "View Cover actions feedback" })).toBeEnabled();
  });

  it('shows one localized committed-upload outcome when the draft refresh fails', async () => {
    mockedController.structural.mockImplementation(async (
      _operation: string,
      mutation: (expectedRevision: number) => Promise<unknown>,
    ) => {
      await mutation(7);
      mockedController.message = { messageKey: 'failure.reloadAfterCommit' };
    });
    act(() => setClientLocale('zh'));
    render(<LocaleProvider><PackageCoverControl editable initial={assets(false)} /></LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: '上传' }));
    const uploadDialog = screen.getByRole('dialog', { name: '上传封面' });
    fireEvent.drop(within(uploadDialog).getByRole('button', { name: '选择图片' }), {
      dataTransfer: { files: [new File(['cover'], 'cover.png', { type: 'image/png' })] },
    });
    fireEvent.click(within(uploadDialog).getByRole('button', { name: '上传' }));

    const feedback = await screen.findByRole('alert', { name: '封面操作' });
    expect(feedback).toHaveTextContent(/封面已更新.*预览未刷新.*重新加载草稿/);
    expect(feedback).not.toHaveTextContent(/更改已生效|Changes applied/);
  });

  it('keeps the committed removal explicit without repeating the generic success message', async () => {
    mockedController.structural.mockImplementation(async (
      _operation: string,
      mutation: (expectedRevision: number) => Promise<unknown>,
    ) => {
      await mutation(7);
      mockedController.message = { messageKey: 'failure.reloadAfterCommit' };
    });
    render(<PackageCoverControl editable initial={assets(true)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    const feedback = await screen.findByRole('alert', { name: 'Cover actions' });
    expect(feedback).toHaveTextContent(/Cover removed.*didn’t refresh.*Reload/);
    expect(feedback).not.toHaveTextContent(/Changes applied|Cover updated/);
  });

  it('does not claim the cover was updated when the upload outcome is unconfirmed', async () => {
    mockedApi.uploadAndAttachImage.mockRejectedValue(new DraftMutationRequestError('private request detail', true));
    render(<PackageCoverControl editable initial={assets(false)} />);
    uploadCover();

    expect(await screen.findByText(/Couldn’t confirm the result/i)).toBeInTheDocument();
    expect(screen.queryByText(/Cover updated|didn’t refresh|private request detail/)).not.toBeInTheDocument();
  });

  it('does not attribute a later uncertain action to a previous successful cover upload', async () => {
    const initial = assets(false);
    const view = render(<PackageCoverControl editable initial={initial} />);
    uploadCover();
    expect(await screen.findByRole('status', { name: 'Cover actions' })).toBeVisible();

    mockedController.message = { messageKey: 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState' };
    view.rerender(<PackageCoverControl editable initial={initial} />);

    const feedback = screen.getByRole('alert', { name: 'Cover actions' });
    expect(feedback).toHaveTextContent(/Couldn’t confirm/);
    expect(feedback).not.toHaveTextContent(/Cover updated|didn’t refresh/);
  });

  it('shows a failed removal inside the open confirmation until retry succeeds', async () => {
    mockedApi.deleteCover.mockRejectedValueOnce(new Error('Offline'));
    render(<PackageCoverControl editable initial={assets(true)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));

    const confirmation = screen.getByRole('dialog', { name: 'Remove cover?' });
    expect(await within(confirmation).findByRole('alert')).toHaveTextContent('Couldn’t remove the cover');
    expect(within(confirmation).getByRole('button', { name: 'Remove' })).toBeEnabled();

    fireEvent.click(within(confirmation).getByRole('button', { name: 'Remove' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(mockedApi.deleteCover).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status', { name: 'Cover actions' })).toHaveTextContent('Cover removed');
  });

  it('keeps a failed removal visible on the page after the confirmation is cancelled', async () => {
    mockedApi.deleteCover.mockRejectedValue(new Error('Offline'));
    render(<PackageCoverControl editable initial={assets(true)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }));
    const confirmation = screen.getByRole('dialog', { name: 'Remove cover?' });
    await within(confirmation).findByRole('alert');

    fireEvent.click(within(confirmation).getByRole('button', { name: 'Cancel' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('alert', { name: 'Cover actions' })).toHaveTextContent('Couldn’t remove the cover');
  });

  it('previews privately without optimization and replaces or removes the same asset', async () => {
    render(<PackageCoverControl editable initial={assets(true)} />);

    const image = screen.getByAltText('');
    const expected = `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${contentVersion}`;
    expect(new URL(image.getAttribute('src')!, window.location.href).href)
      .toBe(new URL(expected, window.location.href).href);
    expect(image).not.toHaveAttribute('srcset');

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
    fireEvent.click(screen.getByRole('button', { name: "Remove" }));
    await waitFor(() => expect(mockedApi.deleteCover).toHaveBeenCalledWith({
      draftId,
      assetId,
      expectedRevision: 7,
    }));
  });
});
