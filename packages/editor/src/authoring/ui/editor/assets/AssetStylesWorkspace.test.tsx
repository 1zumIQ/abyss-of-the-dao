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

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { WorkshopAuthoringApiError } from '../../api/request';
import { DraftMutationRequestError } from '../../failures';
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
  getStyle: vi.fn(),
}));

vi.mock('../../api/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/assets')>()),
  deleteAsset: api.deleteAsset,
  deleteStyle: api.deleteStyle,
  renameAsset: api.renameAsset,
  getStyleList: api.getStyleList,
  reorderStyles: api.reorderStyles,
  getAssets: api.getAssets,
  getStyle: api.getStyle,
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
      contentVersion: input.path,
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

// Tooltips and checkboxes measure themselves; jsdom has no ResizeObserver.
beforeEach(() => {
  vi.stubGlobal('ResizeObserver', class {
    observe() {}
    unobserve() {}
    disconnect() {}
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
});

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

/** The library tile whose preview carries this label. */
function tile(label: string): HTMLElement {
  return screen.getByRole('button', { name: label });
}

function inspector(): HTMLElement {
  return screen.getByRole('complementary', { name: t('imagelibrary.imageDetails') });
}

function openTile(label: string) {
  fireEvent.click(tile(label));
  return inspector();
}

function upload(files: readonly File[]) {
  fireEvent.change(screen.getByTestId('asset-upload-input'), { target: { files } });
}

/** Alerts inside the workspace, apart from the save status beside it. */
function workspaceAlert(): HTMLElement {
  return within(screen.getByRole('region', { name: t('assetstylesworkspace.imagesAndStyles') })).getByRole('alert');
}

function imageFile(name: string) {
  return new File(['image'], name, { type: 'image/webp' });
}

/** The CSS files in rail order. */
function styleOrder(): string[] {
  const rail = screen.getByRole('navigation', { name: t('assetstylesworkspace.cssFiles') });
  return within(rail).getAllByRole('listitem').map((item) => item.querySelector('.c-node__label')?.textContent ?? '');
}

function styleNode(path: string): HTMLElement {
  const rail = screen.getByRole('navigation', { name: t('assetstylesworkspace.cssFiles') });
  const node = within(rail).getAllByRole('button').find((button) => button.querySelector('.c-node__label')?.textContent === path);
  if (!node) throw new TypeError(`Expected a CSS file ${path}`);
  return node;
}

function moveStyle(path: string, key: 'ArrowUp' | 'ArrowDown') {
  fireEvent.keyDown(styleNode(path), { key, altKey: true });
}

function showCss() {
  fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${t('assetstylesworkspace.cssStyles')}`) }));
}

describe('AssetStylesWorkspace image library', () => {
  it('shows a preview for every image in the library', () => {
    renderWorkspace({ assets: libraryAssets });

    for (const asset of libraryAssets.assets) {
      expect(screen.getByRole('img', { name: asset.label })).toBeInTheDocument();
    }
  });

  it('offers path, replace and delete actions on ordinary images but not on the cover', () => {
    renderWorkspace({ assets: libraryAssets });

    const portrait = openTile('角色主肖像');
    expect(within(portrait).getByRole('heading', { name: '角色主肖像' })).toBeInTheDocument();
    expect(within(portrait).getByRole('button', { name: t('assetcardcontent.changePath') })).toBeEnabled();
    expect(within(portrait).getByRole('button', { name: t('imagelibrary.replaceFile') })).toBeEnabled();
    expect(within(portrait).getByRole('button', { name: t('assetcardcontent.delete') })).toBeEnabled();
    const cover = openTile('封面');
    expect(within(cover).queryByRole('button')).not.toBeInTheDocument();
    expect(cover).toHaveTextContent(t('assetcardcontent.manageTheCoverInBasicInformation'));
  });

  it('narrows the images to a search', () => {
    renderWorkspace({ assets: libraryAssets });

    fireEvent.change(screen.getByRole('searchbox', { name: t('imagelibrary.searchLabel') }), { target: { value: 'scene' } });
    expect(screen.getByRole('img', { name: '场景底图' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '角色主肖像' })).not.toBeInTheDocument();
    expect(screen.getByText(t('imagelibrary.oneImage'))).toBeInTheDocument();

    fireEvent.change(screen.getByRole('searchbox', { name: t('imagelibrary.searchLabel') }), { target: { value: 'nothing' } });
    expect(screen.getByText(t('imagelibrary.noImagesMatch'))).toBeInTheDocument();
  });

  it('folds a folder group and unfolds it again', async () => {
    renderWorkspace({ assets: libraryAssets });

    fireEvent.click(screen.getByRole('button', { name: t('imagegroups.collapse', { folder: 'assets' }) }));
    // The tiles play out before the group drops them.
    expect(screen.getByRole('img', { name: '角色主肖像' })).toBeInTheDocument();
    await clock.advance(200);
    expect(screen.queryByRole('img', { name: '角色主肖像' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('imagegroups.expand', { folder: 'assets' }) }));
    expect(screen.getByRole('img', { name: '角色主肖像' })).toBeInTheDocument();
  });

  it('shows a rename failure inside the open dialog and keeps it retryable', async () => {
    api.renameAsset.mockReset().mockRejectedValue(new DraftMutationRequestError('Offline'));
    renderWorkspace({ assets: libraryAssets });

    fireEvent.click(within(openTile('角色主肖像')).getByRole('button', { name: t('assetcardcontent.changePath') }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: t('assetstylesworkspace.newFilePath') }), {
      target: { value: 'assets/renamed.webp' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: t('assetcardcontent.changePath') }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t('assetstylesworkspace.theImageCouldNotBeRenamed'));
    expect(within(dialog).getByRole('button', { name: t('assetcardcontent.changePath') })).toBeEnabled();
  });

  it('shows a delete failure inside the open dialog and keeps it retryable', async () => {
    api.deleteAsset.mockReset().mockRejectedValue(new DraftMutationRequestError('Offline'));
    renderWorkspace({ assets: libraryAssets });

    fireEvent.click(within(openTile('角色主肖像')).getByRole('button', { name: t('assetcardcontent.delete') }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(t('assetstylesworkspace.theImageCouldNotBeDeleted'));
    expect(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') })).toBeEnabled();
  });

  async function deleteSelectedImages() {
    renderWorkspace({ assets: libraryAssets });

    fireEvent.click(screen.getByRole('button', { name: t('imagelibrary.selectImages') }));
    fireEvent.click(screen.getByRole('checkbox', { name: t('imagelibrary.selectImage', { name: '角色主肖像' }) }));
    fireEvent.click(screen.getByRole('checkbox', { name: t('imagelibrary.selectImage', { name: '场景底图' }) }));
    expect(screen.getByText(t('imagelibrary.selected', { count: 2 }))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('imagelibrary.deleteSelected') }));
    const dialog = screen.getByRole('dialog', { name: t('assetstylesworkspace.deleteImages', { count: 2 }) });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole('button', { name: t('assetcardcontent.delete') }));
    });
  }

  it('serializes selected image deletions and refreshes each affected section once', async () => {
    api.deleteAsset.mockReset().mockImplementation(async (input: Readonly<{ expectedRevision: number }>) => (
      { revision: input.expectedRevision + 1, changed: true }
    ));
    api.getAssets.mockReset().mockResolvedValue({ draftId, revision: 3, assets: [libraryAssets.assets[2]] });
    api.getStyleList.mockReset().mockResolvedValue({ ...styles, revision: 3 });

    await deleteSelectedImages();

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(api.deleteAsset.mock.calls.map(([input]) => [input.assetId, input.expectedRevision])).toEqual([
      [libraryAssets.assets[0].assetId, 1],
      [libraryAssets.assets[1].assetId, 2],
    ]);
    expect(api.getAssets).toHaveBeenCalledOnce();
    expect(api.getStyleList).toHaveBeenCalledOnce();
  });

  it('refreshes committed deletions and leaves only the refused image to retry', async () => {
    api.deleteAsset.mockReset().mockResolvedValueOnce({ revision: 2, changed: true })
      .mockRejectedValueOnce(new DraftMutationRequestError('Refused'));
    api.getAssets.mockReset().mockResolvedValue({ draftId, revision: 2, assets: libraryAssets.assets.slice(1) });
    api.getStyleList.mockReset().mockResolvedValue({ ...styles, revision: 2 });

    await deleteSelectedImages();

    const dialog = await screen.findByRole('dialog', {
      name: t('assetstylesworkspace.deleteImage', { value1: libraryAssets.assets[1].label }),
    });
    expect(within(dialog).getByRole('alert')).toHaveTextContent(t('assetstylesworkspace.theImageCouldNotBeDeleted'));
    expect(api.getAssets).toHaveBeenCalledOnce();
    expect(api.getStyleList).toHaveBeenCalledOnce();
  });

  it('refreshes the CSS files whose references an image rename rewrote', async () => {
    api.renameAsset.mockReset().mockResolvedValue({ revision: 2, changed: true });
    api.getAssets.mockReset().mockResolvedValue({ ...libraryAssets, revision: 2 });
    api.getStyleList.mockReset().mockResolvedValue({
      ...styles, revision: 2, styles: styles.styles.map((style) => ({ ...style, byteLength: 21 })),
    });
    renderWorkspace({ assets: libraryAssets });

    fireEvent.click(within(openTile('角色主肖像')).getByRole('button', { name: t('assetcardcontent.changePath') }));
    const renameDialog = screen.getByRole('dialog');
    fireEvent.change(within(renameDialog).getByRole('textbox', { name: t('assetstylesworkspace.newFilePath') }), {
      target: { value: 'assets/p.webp' },
    });
    fireEvent.click(within(renameDialog).getByRole('button', { name: t('assetcardcontent.changePath') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(screen.getByRole('button', { name: /^CSS/u, pressed: false }));
    expect((await screen.findAllByText(/^21 B$/u)).length).toBeGreaterThan(0);
  });

  it('clears a rename failure once the dialog is cancelled', async () => {
    api.renameAsset.mockReset().mockRejectedValue(new DraftMutationRequestError('Offline'));
    renderWorkspace({ assets: libraryAssets });

    fireEvent.click(within(openTile('角色主肖像')).getByRole('button', { name: t('assetcardcontent.changePath') }));
    const renameDialog = screen.getByRole('dialog');
    fireEvent.change(within(renameDialog).getByRole('textbox', { name: t('assetstylesworkspace.newFilePath') }), {
      target: { value: 'assets/renamed.webp' },
    });
    fireEvent.click(within(renameDialog).getByRole('button', { name: t('assetcardcontent.changePath') }));
    await within(renameDialog).findByRole('alert');
    fireEvent.click(within(renameDialog).getByRole('button', { name: authoringText('promptdialogcontent.cancel') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

    fireEvent.click(within(inspector()).getByRole('button', { name: t('assetcardcontent.delete') }));
    expect(within(screen.getByRole('dialog')).queryByRole('alert')).not.toBeInTheDocument();
  });

  it('focuses a deep-linked image beyond the first images of its folder', async () => {
    const manyAssets = {
      draftId,
      revision: 1,
      assets: Array.from({ length: 30 }, (_, index) => assetDescriptor({
        assetId: `asset_019f7920-0000-7000-8000-0000000000${(index + 16).toString(16).padStart(2, '0')}`,
        label: `图片 ${index + 1}`,
        path: `assets/image-${String(index + 1).padStart(2, '0')}.webp`,
      })),
    } satisfies WorkshopAuthoringAssetsReadModelV1;
    renderWorkspace({ assets: manyAssets, selectedAssetId: manyAssets.assets[29].assetId });

    await waitFor(() => expect(tile('图片 30')).toHaveFocus());
    expect(within(inspector()).getByRole('heading', { name: '图片 30' })).toBeInTheDocument();
  });
});

describe('AssetStylesWorkspace style ordering', () => {
  beforeEach(() => {
    api.deleteStyle.mockReset();
    api.getStyleList.mockReset();
    api.getStyle.mockReset().mockImplementation(async (_draftId: string, path: string) => (
      { draftId, revision: 1, path, content: '', byteLength: 0 }
    ));
    api.reorderStyles.mockReset();
    api.reorderStyles.mockImplementation(async (input: Readonly<{
      expectedRevision: number;
    }>) => ({ revision: input.expectedRevision + 1, changed: true }));
  });

  it('opens the CSS tab on its first file', async () => {
    renderWorkspace();
    await act(async () => { showCss(); });

    expect(api.getStyle).toHaveBeenCalledWith(draftId, 'assets/a.css');
    expect(await screen.findByRole('textbox', { name: t('styleeditor.cssSource', { value1: 'assets/a.css' }) }))
      .toBeInTheDocument();
    expect(styleNode('assets/a.css')).toHaveAttribute('aria-current', 'true');
  });

  it('opens a linked style at its text position', async () => {
    renderWorkspace({
      selectedStyle: { draftId, revision: 1, path: 'assets/a.css', content: '.a {}\n.b {}', byteLength: 11 },
      styleTextPosition: { line: 2, column: 3 },
    });
    const source = await screen.findByRole('textbox', { name: t('styleeditor.cssSource', { value1: 'assets/a.css' }) });
    await waitFor(() => expect(source).toHaveFocus());
    const selection = document.getSelection()!;
    const line = selection.anchorNode!.parentElement!.closest('.cm-line')!;
    expect(line).toHaveTextContent('.b {}');
  });

  it('says so when the CSS editor could not be loaded, and opens the file on the next try', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.doMock('./StyleEditor', () => { throw new TypeError('Failed to fetch'); });
    renderWorkspace();
    await act(async () => { showCss(); });
    expect(await screen.findByRole('button', { name: ui('viewFeedback', workspaceErrorLabel) })).toBeInTheDocument();
    reported.mockRestore();

    vi.doUnmock('./StyleEditor');
    fireEvent.click(styleNode('assets/a.css'));
    expect(await screen.findByRole('textbox', { name: t('styleeditor.cssSource', { value1: 'assets/a.css' }) })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ui('viewFeedback', workspaceErrorLabel) })).not.toBeInTheDocument();
  });

  it('says so when a linked style could not load the CSS editor, and opens the file on the next try', async () => {
    const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.doMock('./StyleEditor', () => { throw new TypeError('Failed to fetch'); });
    renderWorkspace({
      selectedStyle: { draftId, revision: 1, path: 'assets/a.css', content: '', byteLength: 0 },
    });
    expect(await screen.findByRole('button', { name: ui('viewFeedback', workspaceErrorLabel) })).toBeInTheDocument();
    reported.mockRestore();

    vi.doUnmock('./StyleEditor');
    fireEvent.click(styleNode('assets/a.css'));
    expect(await screen.findByRole('textbox', { name: t('styleeditor.cssSource', { value1: 'assets/a.css' }) })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: ui('viewFeedback', workspaceErrorLabel) })).not.toBeInTheDocument();
  });

  it('exposes a reorder failure and restores the saved order', async () => {
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    api.reorderStyles.mockRejectedValue(new DraftMutationRequestError('Offline', false, failureId, null, undefined, 503));
    renderWorkspace({ assetFocusPointer: '/ordering/styleOrder' });
    moveStyle('assets/a.css', 'ArrowDown');
    expect(styleOrder()).toEqual(['assets/b.css', 'assets/a.css', 'assets/c.css']);
    await clock.advance(WORKSHOP_AUTOSAVE_DEBOUNCE_MS);
    fireEvent.click(await screen.findByRole('button', { name: ui('viewFeedback', workspaceErrorLabel) }));

    const feedback = screen.getByRole('dialog', { name: ui('feedbackDetails', workspaceErrorLabel) });
    expect(feedback).toHaveTextContent(t('assetstylesworkspace.cssOrderCouldNotBeSavedTheLastSaved'));
    expect(feedback).toHaveTextContent(failureId);
    expect(styleOrder()).toEqual(['assets/a.css', 'assets/b.css', 'assets/c.css']);
  });

  it('saves only the final CSS order ten seconds after the latest move', async () => {
    renderWorkspace({ assetFocusPointer: '/ordering/styleOrder' });

    moveStyle('assets/a.css', 'ArrowDown');
    await clock.advance(5_000);
    moveStyle('assets/a.css', 'ArrowDown');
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
      moveStyle('assets/a.css', 'ArrowDown');
      fireEvent.click(await screen.findByRole('button', { name: t('styleeditor.deleteStyle') }));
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

      expect(styleOrder()).toEqual(['assets/b.css', 'assets/c.css']);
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
    api.deleteStyle.mockReset().mockRejectedValue(new DraftMutationRequestError('Offline'));
    renderWorkspace({
      selectedStyle: { draftId, revision: 1, path: 'assets/a.css', content: '.a {}', byteLength: 5 },
    }, <AutosaveStatus />);
    fireEvent.click(await screen.findByRole('button', { name: t('styleeditor.deleteStyle') }));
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
    api.getAssets.mockReset().mockResolvedValue({ ...assets, revision: 2 });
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
    upload([imageFile('portrait.webp')]);
    await waitFor(() => expect(reportProgress).toBeDefined());
    return screen.getByRole('button', { name: t('imagelibrary.uploadImages') });
  }

  it('disables Upload and reports progress while an image uploads', async () => {
    const button = await startUpload();

    expect(button).toBeDisabled();
    act(() => reportProgress?.(42));
    expect(screen.getByRole('status')).toHaveTextContent(t('assetstylesworkspace.uploadProgress', { value1: '42' }));
    act(() => reportProgress?.(100));
    expect(screen.getByRole('status')).toHaveTextContent(t('assetstylesworkspace.processingImage'));
  });

  it('confirms a finished upload', async () => {
    const button = await startUpload();
    await act(async () => { resolveUpload({ attached: { revision: 2 } }); });

    expect(screen.getByRole('status')).toHaveTextContent(t('assetstylesworkspace.imageUploaded'));
    expect(button).toBeEnabled();
  });

  it('reports a failed upload and lets another be sent', async () => {
    const button = await startUpload();
    await act(async () => { rejectUpload(new DraftMutationRequestError('Offline')); });

    expect(workspaceAlert()).toBeInTheDocument();
    expect(button).toBeEnabled();
  });
});

describe('AssetStylesWorkspace upload paths', () => {
  const existingAsset = {
    assetId: '019f7920-0000-7000-8000-0000000000a1',
    label: '既有图片',
    path: 'assets/characters/su/image.webp',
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
    api.getAssets.mockReset().mockResolvedValue(occupiedAssets);
  });

  it('names a new image after its file and saves it in the open folder under a free path', async () => {
    api.uploadAndAttachImage.mockResolvedValue({ attached: { revision: 2 } });
    renderWorkspace({ assets: occupiedAssets });
    fireEvent.click(screen.getByRole('button', { name: /^characters/ }));
    fireEvent.click(screen.getByRole('button', { name: /^su/ }));

    upload([imageFile('Image.PNG')]);

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith(expect.objectContaining({
      operation: { kind: 'create', label: 'Image', path: 'assets/characters/su/image-2.webp' },
    })));
  });

  it('reserves each uploaded path and reads the assets once after the batch', async () => {
    let revision = 1;
    api.getAssets.mockImplementation(async () => ({ ...occupiedAssets, revision }));
    api.uploadAndAttachImage.mockImplementation(async (input: Readonly<{ expectedRevision: number }>) => {
      revision = input.expectedRevision + 1;
      return { attached: { revision } };
    });
    renderWorkspace({ assets: occupiedAssets });

    upload([imageFile('first.webp'), imageFile('first.webp')]);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(t('assetstylesworkspace.imagesUploaded')));
    expect(api.uploadAndAttachImage.mock.calls.map(([input]) => [input.expectedRevision, input.operation.path])).toEqual([
      [1, 'assets/first.webp'],
      [2, 'assets/first-2.webp'],
    ]);
    expect(api.getAssets).toHaveBeenCalledOnce();
  });

  it('names the image that already holds the uploaded file', async () => {
    const copy = { ...existingAsset, assetId: 'copy', path: 'assets/copy.webp' };
    api.getAssets.mockResolvedValue({ ...occupiedAssets, revision: 2, assets: [existingAsset, copy] });
    api.uploadAndAttachImage.mockResolvedValue({ attached: { revision: 2, assetId: copy.assetId } });
    renderWorkspace({ assets: occupiedAssets });

    upload([imageFile('copy.webp')]);

    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent(
      t('assetstylesworkspace.sameFileInDraft', { paths: existingAsset.path }),
    ));
  });

  it('replaces the current image with a new file', async () => {
    api.uploadAndAttachImage.mockResolvedValue({ attached: { revision: 2 } });
    renderWorkspace({ assets: occupiedAssets });

    fireEvent.change(screen.getByTestId('asset-replace-input'), { target: { files: [imageFile('new.webp')] } });

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith(expect.objectContaining({
      operation: { kind: 'replace', assetId: existingAsset.assetId },
    })));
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
      upload([imageFile('second.webp')]);
      await waitFor(() => {
        expect(workspaceAlert()).toHaveTextContent(authoringText('failure.assetPathConflict'));
      });
    }

    it('keeps the failure visible and does not re-send the image on an ordinary save retry', async () => {
      await failAttach();
      fireEvent.click(screen.getByRole('button', { name: t('stateCopy.saveFailedClickToRetry') }));

      await waitFor(() => {
        expect(screen.getByRole('button', { name: t('stateCopy.saveFailedClickToRetry') })).toBeInTheDocument();
      });
      expect(workspaceAlert()).toHaveTextContent(authoringText('failure.assetPathConflict'));
      expect(api.uploadAndAttachImage).toHaveBeenCalledTimes(1);
    });

    it('names the failed operation in the save failure details for log correlation', async () => {
      await failAttach();
      fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.viewSaveFailureDetails') }));

      expect(screen.getByRole('dialog', { name: t('autosavestatus.saveDidNotComplete') })).toHaveTextContent('attach_image');
    });
  });
});
