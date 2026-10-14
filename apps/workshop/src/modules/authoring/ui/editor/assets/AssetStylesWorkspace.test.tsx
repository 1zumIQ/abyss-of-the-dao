/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringAssetDescriptorV1,
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringStyleListV1,
} from '@/modules/authoring/domain';

import { WorkshopAuthoringApiError } from '../../api/request';
import { DraftEditorProvider } from '../../state';
import { AutosaveStatus } from '../AutosaveStatus';
import { AssetStylesWorkspace } from './AssetStylesWorkspace';

const api = vi.hoisted(() => ({
  reorderStyles: vi.fn(),
  uploadAndAttachImage: vi.fn(),
  getAssets: vi.fn(),
}));

vi.mock('../../api/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/assets')>()),
  reorderStyles: api.reorderStyles,
  getAssets: api.getAssets,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: api.uploadAndAttachImage,
}));
vi.mock('../AuthoringIssues', () => ({ useAuthoringFieldIssues: () => [] }));

const draftId = '019f7920-0000-7000-8000-000000000001';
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

describe('AssetStylesWorkspace asset library', () => {
  it('renders every asset card with preview, actions, and stable focus ids', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={libraryAssets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    // AssetGallery activates virtualization in a microtask; jsdom stays on the initial static grid without layout.
    await act(async () => { await Promise.resolve(); });

    expect(screen.getByText('角色主肖像')).toBeInTheDocument();
    expect(screen.getByText('场景底图')).toBeInTheDocument();
    expect(screen.getAllByRole('img', { name: '角色主肖像' })).toHaveLength(1);
    // Editor navigation focuses these DOM IDs, which must remain stable through layout changes.
    expect(document.getElementById('authoring-asset-asset_019f7920-0000-7000-8000-0000000000a1')).not.toBeNull();
    expect(document.getElementById('authoring-asset-asset_019f7920-0000-7000-8000-0000000000a1-rename')).not.toBeNull();
    expect(screen.getAllByRole('button', { name: "Change path" })).toHaveLength(2);
    expect(screen.getAllByRole('button', { name: "Delete" })).toHaveLength(2);
    expect(screen.getByText("Manage the cover in Basic information")).toBeInTheDocument();
  });

  it('keeps the full library static when an editor focus target is present', async () => {
    const manyAssets = {
      draftId,
      revision: 1,
      assets: Array.from({ length: 15 }, (_, index) => assetDescriptor({
        assetId: `asset_019f7920-0000-7000-8000-0000000000${(index + 16).toString(16).padStart(2, '0')}`,
        label: `图片 ${index + 1}`,
        path: `assets/image-${index + 1}.webp`,
      })),
    } satisfies WorkshopAuthoringAssetsReadModelV1;
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace
          assets={manyAssets}
          editable
          selectedAssetId="asset_019f7920-0000-7000-8000-000000000017"
          selectedStyle={null}
          styles={styles}
        />
      </DraftEditorProvider>,
    );
    await act(async () => { await Promise.resolve(); });

    // Virtualized focus targets are not mounted; the jsdom static fallback contains only the first 12 images.
    // Deep links render the complete set so any targeted card can receive DOM focus.
    expect(screen.getAllByRole('img')).toHaveLength(15);
    expect(document.getElementById('authoring-asset-asset_019f7920-0000-7000-8000-000000000017')).not.toBeNull();
  });
});

describe('AssetStylesWorkspace style ordering', () => {
  beforeEach(() => {
    api.reorderStyles.mockReset();
    api.reorderStyles.mockImplementation(async (input: Readonly<{
      expectedRevision: number;
    }>) => ({ revision: input.expectedRevision + 1, changed: true }));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes reorder failure and restores the saved order', async () => {
    api.reorderStyles.mockRejectedValue(new Error('Offline'));
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: "Move assets/a.css down" }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: "View Images and styles error" })); });
    expect(screen.getByRole('dialog', { name: "Images and styles error" })).toHaveTextContent('restored');
    expect(screen.getByRole('button', { name: "Move assets/a.css up" })).toBeDisabled();
  });

  it('saves only the final CSS order ten seconds after the latest move', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace
          assets={assets}
          editable
          selectedStyle={null}
          styles={styles}
        />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: "Move assets/a.css down" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    fireEvent.click(screen.getByRole('button', { name: "Move assets/a.css down" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });

    expect(api.reorderStyles).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(api.reorderStyles).toHaveBeenCalledOnce();
    expect(api.reorderStyles).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      styleOrder: ['assets/b.css', 'assets/c.css', 'assets/a.css'],
    });
  });
});


describe('AssetStylesWorkspace upload feedback', () => {
  beforeEach(() => {
    api.uploadAndAttachImage.mockReset();
    api.getAssets.mockReset();
  });

  it.each(['success', 'failure'] as const)('keeps upload feedback on the button until %s', async (outcome) => {
    let reportProgress: ((percentage: number) => void) | undefined;
    let resolveUpload!: (value: { attached: { revision: number } }) => void;
    let rejectUpload!: (error: Error) => void;
    api.uploadAndAttachImage.mockImplementationOnce((input: {
      onProgress: (percentage: number) => void;
    }) => {
      reportProgress = input.onProgress;
      return new Promise((resolve, reject) => {
        resolveUpload = resolve;
        rejectUpload = reject;
      });
    });
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    fireEvent.change(screen.getByRole('textbox', { name: "Image name" }), {
      target: { value: '封面' },
    });
    fireEvent.drop(screen.getByRole('button', { name: "Select, drop, or paste an image" }), {
      dataTransfer: { files: [new File(['image'], 'cover.webp', { type: 'image/webp' })] },
    });
    const upload = screen.getByRole('button', { name: "Upload image" });
    fireEvent.click(upload);
    await waitFor(() => expect(reportProgress).toBeDefined());
    expect(upload).toBeDisabled();
    expect(upload).toHaveAttribute('aria-busy', 'true');
    act(() => reportProgress?.(42));
    expect(within(upload).getByRole('status')).toHaveTextContent('42%');
    act(() => reportProgress?.(100));
    expect(within(upload).getByRole('status')).toHaveTextContent('Processing image');

    await act(async () => {
      if (outcome === 'success') resolveUpload({ attached: { revision: 2 } });
      else rejectUpload(new Error('Offline'));
    });
    expect(upload).toHaveAttribute('aria-busy', 'false');
    expect(within(upload).queryByRole('status')).not.toBeInTheDocument();
    if (outcome === 'success') {
      expect(screen.getByText("Image uploaded.")).toBeInTheDocument();
      expect(upload).toBeDisabled();
    } else {
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(upload).toBeEnabled();
    }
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

  function dropImage() {
    fireEvent.drop(screen.getByRole('button', { name: "Select, drop, or paste an image" }), {
      dataTransfer: { files: [new File(['image'], 'cover.webp', { type: 'image/webp' })] },
    });
  }

  // Flush AssetGallery virtualization activation after rendering so state updates stay inside act.
  async function flushGallery() {
    await act(async () => { await Promise.resolve(); });
  }

  it('prefills the create path with the next free asset path', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={occupiedAssets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    await flushGallery();
    expect(screen.getByRole('textbox', { name: "File path" })).toHaveValue('assets/image-2.webp');
  });

  it('refuses to upload a path that is already taken', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={occupiedAssets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    await flushGallery();
    fireEvent.change(screen.getByRole('textbox', { name: "Image name" }), {
      target: { value: '第二张' },
    });
    const pathInput = screen.getByRole('textbox', { name: "File path" });
    fireEvent.change(pathInput, { target: { value: 'assets/image.webp' } });

    expect(pathInput).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByRole('alert')).toHaveTextContent("already uses this file path");
    dropImage();
    expect(screen.getByRole('button', { name: "Upload image" })).toBeDisabled();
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
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    await flushGallery();
    fireEvent.change(screen.getByRole('textbox', { name: "Image name" }), {
      target: { value: '新图片' },
    });
    dropImage();
    fireEvent.click(screen.getByRole('button', { name: "Upload image" }));

    await screen.findByText("Image uploaded.");
    expect(api.uploadAndAttachImage).toHaveBeenCalledWith(expect.objectContaining({
      operation: { kind: 'create', label: '新图片', path: 'assets/image.webp' },
    }));
    await waitFor(() => {
      expect(screen.getByRole('textbox', { name: "File path" })).toHaveValue('assets/image-2.webp');
    });
  });

  it('keeps an attach failure visible instead of clearing it on retry-save', async () => {
    api.uploadAndAttachImage.mockRejectedValue(new WorkshopAuthoringApiError(
      409,
      'ASSET_PATH_CONFLICT',
      'The Workshop asset path is already in use',
    ));
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={occupiedAssets} editable selectedStyle={null} styles={styles} />
        <AutosaveStatus />
      </DraftEditorProvider>,
    );
    await flushGallery();
    fireEvent.change(screen.getByRole('textbox', { name: "Image name" }), {
      target: { value: '第二张' },
    });
    dropImage();
    fireEvent.click(screen.getByRole('button', { name: "Upload image" }));

    await waitFor(() => {
      expect(screen.getAllByText(/already uses this file path/i).length).toBeGreaterThan(0);
    });
    const retrySave = screen.getByRole('button', { name: "Save failed; click to retry" });
    fireEvent.click(retrySave);

    // Ordinary saving neither hides this failure as saved nor retries image uploads.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: "Save failed; click to retry" })).toBeInTheDocument();
    });
    expect(screen.getAllByText(/already uses this file path/i).length).toBeGreaterThan(0);
    expect(api.uploadAndAttachImage).toHaveBeenCalledTimes(1);

    // Failure details expose the real operation name for correlation with server logs.
    fireEvent.click(screen.getByRole('button', { name: "View save failure details" }));
    expect(screen.getByRole('dialog', { name: "Save did not complete" })).toHaveTextContent('attach_image');
  });
});
