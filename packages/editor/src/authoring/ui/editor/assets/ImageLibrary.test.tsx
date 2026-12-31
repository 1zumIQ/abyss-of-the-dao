/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { TooltipProvider } from '@daoyuan/ui/tooltip';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { ImageLibrary, type ImageLibraryProps } from './ImageLibrary';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);
const draftId = '019f7920-0000-7000-8000-000000000001';

/** Each image holds its own file unless it names another image's. */
function asset(path: string, label: string, width = 8, height = 8, file = path): WorkshopAuthoringAssetDescriptorV1 {
  const assetId = `asset_${label}`;
  return {
    assetId,
    label,
    path,
    source: 'draft_private',
    mimeType: 'image/webp',
    width,
    height,
    byteLength: 8,
    previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: file },
  };
}

const assets = [
  asset('assets/cover.webp', 'cover', 16, 9),
  asset('assets/characters/su/default/front.webp', 'front', 8, 12),
  asset('assets/characters/su/battle/side.webp', 'side', 12, 8),
  asset('assets/characters/su/battle/icon.webp', 'icon'),
  asset('assets/scenes/gate.webp', 'gate', 16, 9),
];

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

function renderLibrary(props: Partial<ImageLibraryProps> = {}) {
  const onDelete = vi.fn();
  render(
    <TooltipProvider>
      <ImageLibrary
        assets={assets}
        busy={false}
        editable
        focusAssetId={null}
        issuesById={new Map()}
        onDelete={onDelete}
        onRename={vi.fn()}
        onReplace={vi.fn()}
        onUpload={vi.fn()}
        {...props}
      />
    </TooltipProvider>,
  );
  return { onDelete };
}

const tiles = () => screen.queryAllByRole('img').map((image) => image.getAttribute('alt')).filter(Boolean);
const filterButton = () => screen.getByRole('button', { name: new RegExp(`^${t('imagelibrary.filterImages')}`, 'u') });

/** A chip or menu item: its label, then its count. */
const counted = (label: string, count: number) => new RegExp(`^${label}\\s?${count}$`, 'u');

function openFilter() {
  fireEvent.click(filterButton());
  return screen.getByRole('dialog', { name: t('imagelibrary.filterImages') });
}

describe('ImageLibrary details', () => {
  it('opens the image that holds the same file as the current one', () => {
    renderLibrary({ assets: [...assets, asset('assets/characters/su/default/copy.webp', 'copy', 16, 9, 'assets/cover.webp')], focusAssetId: 'asset_cover' });
    const details = screen.getByRole('complementary', { name: t('imagelibrary.imageDetails') });
    fireEvent.click(within(details).getByRole('button', { name: 'assets/characters/su/default/copy.webp' }));

    expect(within(details).getByRole('heading', { name: 'copy' })).toBeInTheDocument();
    expect(within(details).getByRole('button', { name: 'assets/cover.webp' })).toBeInTheDocument();
  });

  it('names no other image for a file that only one image holds', () => {
    renderLibrary({ focusAssetId: 'asset_cover' });

    expect(screen.queryByText(t('imagelibrary.sameFile'))).not.toBeInTheDocument();
  });
});

describe('ImageLibrary toolbar', () => {
  it('keeps the filter inside the search field, then Sort, Select and Upload', () => {
    renderLibrary();
    const search = screen.getByRole('searchbox', { name: t('imagelibrary.searchLabel') });
    expect(search).toHaveAttribute('placeholder', t('imagelibrary.searchPlaceholder'));
    expect(search.parentElement).toContainElement(filterButton());
    expect(screen.getByRole('button', { name: t('imagelibrary.sortBy', { sort: t('imagelibrary.sortPath') }) })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('imagelibrary.selectImages') })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('imagelibrary.uploadImages') })).toBeEnabled();
  });

  it('narrows the images by shape and theme, counts each group under the others, and shows removable chips', () => {
    renderLibrary();
    let popover = openFilter();
    // Every image is WebP, so there is no format to choose.
    expect(within(popover).queryByText(t('imagelibrary.format'))).not.toBeInTheDocument();
    expect(within(popover).getByRole('button', { name: counted(t('imagelibrary.themeDefault'), 1) })).toBeInTheDocument();
    expect(within(popover).getByRole('button', { name: counted('battle', 2) })).toBeInTheDocument();

    fireEvent.click(within(popover).getByRole('button', { name: t('imagelibrary.shapeLandscape') }));
    expect(within(popover).getByRole('button', { name: counted('battle', 1) })).toBeInTheDocument();
    expect(within(popover).getByRole('button', { name: counted(t('imagelibrary.themeDefault'), 0) })).toBeInTheDocument();
    fireEvent.click(within(popover).getByRole('button', { name: counted('battle', 1) }));

    expect(filterButton()).toHaveAccessibleName(t('imagelibrary.filterImagesOn', { count: 2 }));
    fireEvent.click(within(popover).getByRole('button', { name: t('imagelibrary.showOneImage') }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(tiles()).toContain('side');
    expect(tiles()).not.toContain('gate');

    const chips = screen.getByRole('group', { name: t('imagelibrary.filters') });
    fireEvent.click(within(chips).getByRole('button', { name: t('imagelibrary.removeFilter', { label: 'battle' }) }));
    expect(tiles()).toEqual(expect.arrayContaining(['side', 'gate', 'cover']));
    fireEvent.click(within(screen.getByRole('group', { name: t('imagelibrary.filters') })).getByRole('button', { name: t('imagelibrary.clearAll') }));
    expect(screen.queryByRole('group', { name: t('imagelibrary.filters') })).not.toBeInTheDocument();

    popover = openFilter();
    expect(within(popover).getByRole('button', { name: t('imagelibrary.clear') })).toBeDisabled();
  });

  it('selects every shown image and never deletes the cover', () => {
    const { onDelete } = renderLibrary();
    fireEvent.click(screen.getByRole('button', { name: t('imagelibrary.selectImages') }));
    fireEvent.click(screen.getByRole('checkbox', { name: t('imagelibrary.selectAllShown') }));
    expect(screen.getByRole('status')).toHaveTextContent(t('imagelibrary.selected', { count: 5 }));
    fireEvent.click(screen.getByRole('button', { name: t('imagelibrary.deleteSelected') }));
    const deleted = onDelete.mock.calls[0]?.[0] as WorkshopAuthoringAssetDescriptorV1[];
    expect(deleted.map((image) => image.label)).toEqual(['front', 'side', 'icon', 'gate']);
  });

  it('chooses a scope or folder from the crumb row\'s folder menu', async () => {
    renderLibrary();
    fireEvent.pointerDown(screen.getByRole('button', { name: t('imagelibrary.folderMenu', { folder: t('imagelibrary.allImages') }) }), {
      button: 0,
      ctrlKey: false,
    });
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByText(t('imagelibrary.folders'))).toBeInTheDocument();
    fireEvent.click(within(menu).getByRole('menuitemradio', { name: counted('scenes', 1) }));
    expect(screen.getByRole('button', { name: t('imagelibrary.folderMenu', { folder: 'scenes' }) })).toBeInTheDocument();
    expect(tiles()).toEqual(['gate']);
  });
});
