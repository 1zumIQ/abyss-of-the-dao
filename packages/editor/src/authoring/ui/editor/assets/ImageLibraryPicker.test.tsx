/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { ImageLibraryPicker, type ImageLibraryPickerProps } from './ImageLibraryPicker';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => translate(messages, 'en', key, parameters);
const draftId = '019f7920-0000-7000-8000-000000000001';

function asset(path: string, label: string): WorkshopAuthoringAssetDescriptorV1 {
  const assetId = `asset_${label}`;
  return {
    assetId,
    label,
    path,
    source: 'draft_private',
    mimeType: 'image/webp',
    width: 8,
    height: 8,
    byteLength: 8,
    previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: 'a'.repeat(64) },
  };
}

const assets = [
  asset('assets/characters/su/portrait.webp', 'portrait'),
  asset('assets/characters/su/smile.webp', 'smile'),
  asset('assets/characters/su/battle/side.webp', 'side'),
  asset('assets/scenes/gate.webp', 'gate'),
];

function renderPicker(props: Partial<ImageLibraryPickerProps> = {}) {
  const onConfirm = vi.fn();
  const onOpenChange = vi.fn();
  render(
    <ImageLibraryPicker
      assets={assets}
      description="Pick images"
      mode="add"
      open
      title="Add images to 苏晚晴"
      onConfirm={onConfirm}
      onOpenChange={onOpenChange}
      {...props}
    />,
  );
  return { onConfirm, onOpenChange };
}

function option(label: string) {
  return within(screen.getByRole('listbox', { name: t('imagepicker.library') })).getByRole('option', { name: label });
}

describe('ImageLibraryPicker', () => {
  it('adds images in the order they were clicked and numbers them', () => {
    const { onConfirm } = renderPicker();

    fireEvent.click(option('gate'));
    fireEvent.click(option('smile'));
    expect(within(option('gate')).getByText('1')).toBeInTheDocument();
    expect(within(option('smile')).getByText('2')).toBeInTheDocument();
    expect(screen.getByText(t('imagepicker.imagesSelected', { count: 2 }))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('imagepicker.addImages', { count: 2 }) }));

    expect(onConfirm).toHaveBeenCalledWith(['asset_gate', 'asset_smile']);
  });

  it('marks images the entry already has as added and keeps them out of the selection', () => {
    renderPicker({ attachedAssetIds: new Set(['asset_portrait']) });

    const added = option('portrait');
    expect(within(added).getByText(t('imagepicker.added'))).toBeInTheDocument();
    fireEvent.click(added);
    expect(added).toHaveAttribute('aria-selected', 'false');
    expect(screen.getByRole('button', { name: t('imagepicker.addImage') })).toBeDisabled();
  });

  it('starts in the folder of the entry\'s images and tags theme subfolders', () => {
    renderPicker({ attachedAssetIds: new Set(['asset_portrait']) });

    expect(screen.getByRole('combobox', { name: t('imagepicker.folder') })).toHaveValue('assets/characters/su');
    expect(within(screen.getByRole('listbox', { name: t('imagepicker.library') })).queryByRole('option', { name: 'gate' }))
      .not.toBeInTheDocument();
    expect(within(option('side')).getByText('battle')).toBeInTheDocument();
  });

  it('starts in the folder of an image one level below assets', () => {
    renderPicker({ attachedAssetIds: new Set(['asset_gate']) });

    expect(screen.getByRole('combobox', { name: t('imagepicker.folder') })).toHaveValue('assets/scenes');
  });

  it('narrows by search and clears the selection', () => {
    renderPicker();

    fireEvent.change(screen.getByRole('searchbox', { name: t('imagepicker.searchLabel') }), { target: { value: 'gate' } });
    expect(within(screen.getByRole('listbox', { name: t('imagepicker.library') })).getAllByRole('option')).toHaveLength(1);
    fireEvent.click(option('gate'));
    fireEvent.click(screen.getByRole('button', { name: t('imagepicker.clear') }));
    expect(screen.getByText(t('imagepicker.selectImagesToAdd'))).toBeInTheDocument();
  });

  it('picks one image when replacing', () => {
    const { onConfirm } = renderPicker({ mode: 'replace' });

    fireEvent.click(option('gate'));
    fireEvent.click(option('smile'));
    fireEvent.click(screen.getByRole('button', { name: t('imagepicker.useThisImage') }));

    expect(onConfirm).toHaveBeenCalledWith(['asset_smile']);
  });

  it('hands dropped files to the upload with the open folder', () => {
    const onUpload = vi.fn();
    renderPicker({ onUpload });
    const file = new File(['image'], 'new.webp', { type: 'image/webp' });

    fireEvent.drop(screen.getByRole('button', { name: new RegExp(t('imagepicker.dropImages')) }), {
      dataTransfer: { files: [file] },
    });

    expect(onUpload).toHaveBeenCalledWith([file], 'assets');
  });
});
