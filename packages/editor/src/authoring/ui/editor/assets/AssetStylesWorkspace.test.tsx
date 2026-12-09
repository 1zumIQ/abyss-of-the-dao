/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import type {
  WorkshopAuthoringAssetDescriptorV1,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringEditorReadModelV1,
  WorkshopAuthoringStyleListV1,
} from '@daoyuan/editor/authoring/domain';

import { installEffectTestClock } from '../../__fixtures__/effect-test-runner';
import { WorkshopAuthoringApiError } from '../../api/request';
import { messages as authoringMessages } from '../../messages';
import { DraftEditorProvider, WORKSHOP_AUTOSAVE_DEBOUNCE_MS } from '../../state';
import { AuthoringIssuesProvider } from '../AuthoringIssues';
import { AutosaveStatus } from '../AutosaveStatus';
import { AssetStylesWorkspace } from './AssetStylesWorkspace';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const authoringText = (key: keyof typeof authoringMessages.en) => translate(authoringMessages, 'en', key);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => (
  translate(uiMessages, 'en', key, parameters)
);
const workspaceErrorLabel = { label: t('assetstylesworkspace.imagesAndStyles'), tone: ui('error') };

const api = vi.hoisted(() => ({
  deleteAsset: vi.fn(),
  deleteStyle: vi.fn(),
  renameAsset: vi.fn(),
  getStyleList: vi.fn(),
  reorderStyles: vi.fn(),
  uploadAndAttachImage: vi.fn(),
  getAssets: vi.fn(),
}));

vi.mock('../../api/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/assets')>()),
  deleteAsset: api.deleteAsset,
  deleteStyle: api.deleteStyle,
  renameAsset: api.renameAsset,
  getStyleList: api.getStyleList,
  reorderStyles: api.reorderStyles,
  getAssets: api.getAssets,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: api.uploadAndAttachImage,
}));

const draftId = '019f7920-0000-7000-8000-000000000001';
const editor = {
  draft: { draftId },
  validation: null,
  rejection: null,
} as unknown as WorkshopAuthoringEditorReadModelV1;
const assets = {
  draftId,
  revision: 1,
  assets: [],
} satisfies WorkshopAuthoringAssetsReadModelV1;
const styles = {
  draftId,
  revision: 1,
  styles: [
    { path: 'assets/a.css', byteLength: 1, order: 0 },
    { path: 'assets/b.css', byteLength: 1, order: 1 },
    { path: 'assets/c.css', byteLength: 1, order: 2 },
  ],
} satisfies WorkshopAuthoringStyleListV1;

function assetDescriptor(input: Readonly<{
  assetId: string;
  label: string;
  path: string;
}>): WorkshopAuthoringAssetDescriptorV1 {
  return {
    assetId: input.assetId,
    label: input.label,
    path: input.path,
    source: 'draft_private',
    mimeType: 'image/webp',
    width: 800,
    height: 1200,
    byteLength: 1024,
    previewTarget: {
      kind: 'draft_asset',
      draftId,
      assetId: input.assetId,
      contentVersion: 'ab'.repeat(32),
    },
  };
}

const libraryAssets = {
  draftId,
  revision: 1,
  assets: [
    assetDescriptor({
      assetId: 'asset_019f7920-0000-7000-8000-0000000000a1',
      label: '角色主肖像',
      path: 'assets/portrait.webp',
    }),
    assetDescriptor({
      assetId: 'asset_019f7920-0000-7000-8000-0000000000a2',
      label: '场景底图',
      path: 'assets/scene.webp',
    }),
    assetDescriptor({
      assetId: 'asset_019f7920-0000-7000-8000-0000000000a3',
      label: '封面',
      path: 'assets/cover.webp',
    }),
  ],
} satisfies WorkshopAuthoringAssetsReadModelV1;

const clock = installEffectTestClock();

function renderWorkspace(
  props: Partial<Parameters<typeof AssetStylesWorkspace>[0]> = {},
  extra: ReactNode = null,
) {
  return render(
    <clock.Provider>
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AuthoringIssuesProvider editor={editor}>
          <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} {...props} />
          {extra}
        </AuthoringIssuesProvider>
      </DraftEditorProvider>
    </clock.Provider>,
  );
}

// AssetGallery activates virtualization in a microtask; jsdom stays on the initial static grid without layout.
async function flushGallery() {
  await act(async () => { await Promise.resolve(); });
}

/** The library card whose preview carries this label. */
function assetCard(label: string): HTMLElement {
  const card = screen.getAllByRole('article').find((article) => (
    within(article).queryByRole('img', { name: label }) !== null
  ));
  if (!card) throw new TypeError(`Expected an asset card for ${label}`);
  return card;
}

function uploadPanel() {
  return screen.getByRole('region', { name: t('assetstylesworkspace.uploadImage') });
}

function uploadButton() {
  return within(uploadPanel()).getByRole('button', { name: t('assetstylesworkspace.uploadImage') });
}

function nameField() {
  return screen.getByRole('textbox', { name: t('assetstylesworkspace.imageName') });
}

function pathField() {
  return screen.getByRole('textbox', { name: t('assetstylesworkspace.filePath') });
}

function dropImage() {
  fireEvent.drop(screen.getByRole('button', { name: t('assetstylesworkspace.selectDropOrPasteAnImage') }), {
    dataTransfer: { files: [new File(['image'], 'cover.webp', { type: 'image/webp' })] },
  });
}

function moveButton(direction: 'up' | 'down', path: string) {
  return screen.getByRole('button', {
    name: t(direction === 'up' ? 'assetstylesworkspace.moveUp' : 'assetstylesworkspace.moveDown', { value1: path }),
  });
}

describe('AssetStylesWorkspace asset library', () => {
  it('shows a preview for every image in the library', async () => {
    renderWorkspace({ assets: libraryAssets });
    await flushGallery();

    for (const asset of libraryAssets.assets) {
      expect(screen.getByRole('img', { name: asset.label })).toBeInTheDocument();
    }
  });

  it('offers path and delete actions on ordinary images but not on the cover', async () => {
    renderWorkspace({ assets: libraryAssets });
    await flushGallery();

    const portrait = assetCard('角色主肖像');
    expect(within(portrait).getByRole('button', { name: t('assetcardcontent.changePath') })).toBeEnabled();
    expect(within(portrait).getByRole('button', { name: t('assetcardcontent.delete') })).toBeEnabled();
    const cover = assetCard('封面');
    expect(within(cover).queryByRole('button')).not.toBeInTheDocument();
    expect(cover).toHaveTextContent(t('assetcardcontent.manageTheCoverInBasicInformation'));
  });

  it('shows a rename failure inside the open dialog and keeps it retryable', async () => {
    api.renameAsset.mockReset().mockRejectedValue(new Error('Offline'));
    renderWorkspace({ assets: libraryAssets });
    await flushGallery();

    fireEvent.click(within(assetCard('角色主肖像')).getByRole('button', { name: t('assetcardcontent.changePath') }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: t('assetstylesworkspace.newFilePath') }), {
      target: { value: 'assets/renamed.webp' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: t('assetcardcontent.changePath') }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t('assetstylesworkspace.theImageCouldNotBeRenamed'));
    expect(within(dialog).getByRole('button', { name: t('assetcardcontent.changePath') })).toBeEnabled();
  });

  it('shows a delete failure inside the open dialog and keeps it retryable', async () => {
    api.deleteAsset.mockReset().mockRejectedValue(new Error('Offline'));
    renderWorkspace({ assets: libraryAssets });
    await flushGallery();

    fireEvent.click(within(assetCard('角色主肖像')).getByRole('button', { name: t('assetcardcontent.delete') }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t('assetstylesworkspace.theImageCouldNotBeDeleted'));
    expect(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') })).toBeEnabled();
  });

  it('clears a rename failure once the dialog is cancelled', async () => {
    api.renameAsset.mockReset().mockRejectedValue(new Error('Offline'));
    renderWorkspace({ assets: libraryAssets });
    await flushGallery();

    fireEvent.click(within(assetCard('角色主肖像')).getByRole('button', { name: t('assetcardcontent.changePath') }));
    const renameDialog = screen.getByRole('dialog');
    fireEvent.change(within(renameDialog).getByRole('textbox', { name: t('assetstylesworkspace.newFilePath') }), {
      target: { value: 'assets/renamed.webp' },
    });
    fireEvent.click(within(renameDialog).getByRole('button', { name: t('assetcardcontent.changePath') }));
    await within(renameDialog).findByRole('alert');
    fireEvent.click(within(renameDialog).getByRole('button', { name: authoringText('promptdialogcontent.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(within(assetCard('角色主肖像')).getByRole('button', { name: t('assetcardcontent.delete') }));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('focuses a deep-linked asset beyond the initial gallery window', async () => {
    const manyAssets = {
      draftId,
      revision: 1,
      assets: Array.from({ length: 15 }, (_, index) => assetDescriptor({
        assetId: `asset_019f7920-0000-7000-8000-0000000000${(index + 16).toString(16).padStart(2, '0')}`,
        label: `图片 ${index + 1}`,
        path: `assets/image-${index + 1}.webp`,
      })),
    } satisfies WorkshopAuthoringAssetsReadModelV1;
    renderWorkspace({ assets: manyAssets, selectedAssetId: 'asset_019f7920-0000-7000-8000-00000000001e' });
    await flushGallery();

    const target = assetCard('图片 15');
    await waitFor(() => expect(target).toHaveFocus());
  });
});

describe('AssetStylesWorkspace style ordering', () => {
  beforeEach(() => {
    api.deleteStyle.mockReset();
    api.getStyleList.mockReset();
    api.reorderStyles.mockReset();
    api.reorderStyles.mockImplementation(async (input: Readonly<{
      expectedRevision: number;
    }>) => ({ revision: input.expectedRevision + 1, changed: true }));
  });

  it('exposes a reorder failure and restores the saved order', async () => {
    api.reorderStyles.mockRejectedValue(new Error('Offline'));
    renderWorkspace();
    fireEvent.click(moveButton('down', 'assets/a.css'));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    fireEvent.click(await screen.findByRole('button', { name: ui('viewFeedback', workspaceErrorLabel) }));

    expect(screen.getByRole('dialog', { name: ui('feedbackDetails', workspaceErrorLabel) }))
      .toHaveTextContent(t('assetstylesworkspace.cssOrderCouldNotBeSavedTheLastSaved'));
    expect(moveButton('up', 'assets/a.css')).toBeDisabled();
  });

  it('saves only the final CSS order ten seconds after the latest move', async () => {
    renderWorkspace();

    fireEvent.click(moveButton('down', 'assets/a.css'));
    await clock.advance(5_000);
    fireEvent.click(moveButton('down', 'assets/a.css'));
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS - 1);
    expect(api.reorderStyles).not.toHaveBeenCalled();

    await clock.advance(1);
    expect(api.reorderStyles).toHaveBeenCalledOnce();
    expect(api.reorderStyles).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      styleOrder: ['assets/b.css', 'assets/c.css', 'assets/a.css'],
    });
  });

  describe('deleting a style with a pending order', () => {
    beforeEach(() => {
      api.deleteStyle.mockResolvedValue({ revision: 3, changed: true });
      api.getStyleList.mockResolvedValue({
        draftId,
        revision: 3,
        styles: styles.styles.slice(1),
      });
    });

    async function moveThenDeleteSelectedStyle() {
      renderWorkspace({
        selectedStyle: { draftId, revision: 1, path: 'assets/a.css', content: '.a {}', byteLength: 5 },
      });
      fireEvent.click(moveButton('down', 'assets/a.css'));
      fireEvent.click(screen.getByRole('button', { name: t('styleeditor.deleteStyle') }));
      await act(async () => {
        fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: t('assetcardcontent.delete') }));
      });
    }

    it('saves the pending CSS order before deleting the style', async () => {
      await moveThenDeleteSelectedStyle();

      expect(api.reorderStyles).toHaveBeenCalledWith({
        draftId,
        expectedRevision: 1,
        styleOrder: ['assets/b.css', 'assets/a.css', 'assets/c.css'],
      });
      expect(api.deleteStyle).toHaveBeenCalledWith({ draftId, expectedRevision: 2, path: 'assets/a.css' });
    });

    it('removes the deleted style from the ordered list', async () => {
      await moveThenDeleteSelectedStyle();

      expect(screen.queryByRole('button', { name: t('assetstylesworkspace.moveDown', { value1: 'assets/a.css' }) }))
        .not.toBeInTheDocument();
      expect(moveButton('up', 'assets/b.css')).toBeDisabled();
      expect(moveButton('down', 'assets/c.css')).toBeDisabled();
    });
  });
});

describe('AssetStylesWorkspace style deletion', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps a failed deletion in its dialog and offers the save retry', async () => {
    // The page's failure reporter; jsdom has none.
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    api.deleteStyle.mockReset().mockRejectedValue(new Error('Offline'));
    renderWorkspace({
      selectedStyle: { draftId, revision: 1, path: 'assets/a.css', content: '.a {}', byteLength: 5 },
    }, <AutosaveStatus />);
    fireEvent.click(screen.getByRole('button', { name: t('styleeditor.deleteStyle') }));
    const dialog = screen.getByRole('dialog');

    fireEvent.click(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') }));

    expect(await screen.findByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).toBeVisible();
    await waitFor(() => expect(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') })).toBeEnabled());
    expect(reported).not.toHaveBeenCalled();
  });
});

describe('AssetStylesWorkspace upload feedback', () => {
  let reportProgress: ((percentage: number) => void) | undefined;
  let resolveUpload: (value: { attached: { revision: number } }) => void;
  let rejectUpload: (error: Error) => void;

  beforeEach(() => {
    reportProgress = undefined;
    api.uploadAndAttachImage.mockReset();
    api.getAssets.mockReset();
    api.uploadAndAttachImage.mockImplementationOnce((input: {
      onProgress: (percentage: number) => void;
    }) => {
      reportProgress = input.onProgress;
      return new Promise((resolve, reject) => {
        resolveUpload = resolve;
        rejectUpload = reject;
      });
    });
  });

  async function startUpload() {
    renderWorkspace();
    fireEvent.change(nameField(), { target: { value: '封面' } });
    dropImage();
    const upload = uploadButton();
    fireEvent.click(upload);
    await waitFor(() => expect(reportProgress).toBeDefined());
    return upload;
  }

  it('marks the upload button busy and reports progress on it', async () => {
    const upload = await startUpload();

    expect(upload).toBeDisabled();
    expect(upload).toHaveAttribute('aria-busy', 'true');
    act(() => reportProgress?.(42));
    expect(within(upload).getByRole('status')).toHaveTextContent('42%');
    act(() => reportProgress?.(100));
    expect(within(upload).getByRole('status')).toHaveTextContent(t('assetstylesworkspace.processingImage'));
  });

  it('confirms a finished upload and keeps the spent selection from being re-sent', async () => {
    const upload = await startUpload();
    await act(async () => { resolveUpload({ attached: { revision: 2 } }); });

    expect(upload).toHaveAttribute('aria-busy', 'false');
    expect(within(upload).queryByRole('status')).not.toBeInTheDocument();
    expect(within(uploadPanel()).getByText(t('assetstylesworkspace.imageUploaded'))).toBeInTheDocument();
    expect(upload).toBeDisabled();
  });

  it('reports a failed upload and lets it be sent again', async () => {
    const upload = await startUpload();
    await act(async () => { rejectUpload(new Error('Offline')); });

    expect(upload).toHaveAttribute('aria-busy', 'false');
    expect(within(upload).queryByRole('status')).not.toBeInTheDocument();
    expect(within(uploadPanel()).getByRole('alert')).toBeInTheDocument();
    expect(upload).toBeEnabled();
  });
});

describe('AssetStylesWorkspace upload path handling', () => {
  const existingAsset = {
    assetId: '019f7920-0000-7000-8000-0000000000a1',
    label: '既有图片',
    path: 'assets/image.webp',
    source: 'draft_private',
    mimeType: 'image/webp',
    width: 8,
    height: 8,
    byteLength: 128,
    previewTarget: {
      kind: 'draft_asset',
      draftId,
      assetId: '019f7920-0000-7000-8000-0000000000a1',
      contentVersion: 'a'.repeat(64),
    },
  } satisfies WorkshopAuthoringAssetDescriptorV1;
  const occupiedAssets = {
    draftId,
    revision: 1,
    assets: [existingAsset],
  } satisfies WorkshopAuthoringAssetsReadModelV1;

  beforeEach(() => {
    api.uploadAndAttachImage.mockReset();
    api.getAssets.mockReset();
  });

  it('suggests the next free path for a new image', async () => {
    renderWorkspace({ assets: occupiedAssets });
    await flushGallery();
    fireEvent.change(nameField(), { target: { value: '第二张' } });

    expect(pathField()).toHaveValue('assets/image-2.webp');
  });

  it('refuses to upload a path that is already taken', async () => {
    renderWorkspace({ assets: occupiedAssets });
    await flushGallery();
    fireEvent.change(nameField(), { target: { value: '第二张' } });
    fireEvent.change(pathField(), { target: { value: 'assets/image.webp' } });
    dropImage();

    expect(pathField()).toBeInvalid();
    expect(pathField()).toHaveAccessibleDescription(authoringText('failure.assetPathConflict'));
    expect(uploadButton()).toBeDisabled();
    expect(api.uploadAndAttachImage).not.toHaveBeenCalled();
  });

  it('advances the create path after a successful upload', async () => {
    api.uploadAndAttachImage.mockResolvedValue({ attached: { revision: 2 } });
    api.getAssets.mockResolvedValue({
      draftId,
      revision: 2,
      assets: [{
        ...existingAsset,
        assetId: '019f7920-0000-7000-8000-0000000000b2',
        label: '新图片',
        previewTarget: {
          kind: 'draft_asset',
          draftId,
          assetId: '019f7920-0000-7000-8000-0000000000b2',
          contentVersion: 'b'.repeat(64),
        },
      }],
    });
    renderWorkspace();
    await flushGallery();
    fireEvent.change(nameField(), { target: { value: '新图片' } });
    dropImage();
    fireEvent.click(uploadButton());

    await within(uploadPanel()).findByText(t('assetstylesworkspace.imageUploaded'));
    expect(api.uploadAndAttachImage).toHaveBeenCalledWith(expect.objectContaining({
      operation: { kind: 'create', label: '新图片', path: 'assets/image.webp' },
    }));
    await waitFor(() => expect(pathField()).toHaveValue('assets/image-2.webp'));
  });

  describe('when attaching the upload fails', () => {
    beforeEach(() => {
      api.uploadAndAttachImage.mockRejectedValue(new WorkshopAuthoringApiError(
        409,
        'ASSET_PATH_CONFLICT',
        'The Workshop asset path is already in use',
      ));
    });

    async function failAttach() {
      renderWorkspace({ assets: occupiedAssets }, <AutosaveStatus />);
      await flushGallery();
      fireEvent.change(nameField(), { target: { value: '第二张' } });
      dropImage();
      fireEvent.click(uploadButton());
      await waitFor(() => {
        expect(within(uploadPanel()).getByRole('alert')).toHaveTextContent(authoringText('failure.assetPathConflict'));
      });
    }

    it('keeps the failure visible and does not re-send the image on an ordinary save retry', async () => {
      await failAttach();
      fireEvent.click(screen.getByRole('button', { name: t('stateCopy.saveFailedClickToRetry') }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).toBeInTheDocument();
      });
      expect(within(uploadPanel()).getByRole('alert')).toHaveTextContent(authoringText('failure.assetPathConflict'));
      expect(api.uploadAndAttachImage).toHaveBeenCalledTimes(1);
    });

    it('names the failed operation in the save failure details for log correlation', async () => {
      await failAttach();
      fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.viewSaveFailureDetails') }));

      expect(screen.getByRole('dialog', { name: t('autosavestatus.saveDidNotComplete') })).toHaveTextContent('attach_image');
    });
  });
});
