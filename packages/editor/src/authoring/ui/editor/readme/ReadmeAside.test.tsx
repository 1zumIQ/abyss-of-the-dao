/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';

import { messages } from './messages';
import { ReadmeAside } from './ReadmeAside';
import { readmeFacts } from './readme-model';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

const draftId = '018f0000-0000-7000-8000-000000000001';

function asset(index: number): WorkshopAuthoringAssetDescriptorV1 {
  const assetId = `asset_018f0000-0000-7000-8000-${String(index).padStart(12, '0')}`;
  return {
    assetId,
    label: `Image ${index}`,
    path: `assets/gallery/image-${index}.webp`,
    source: 'draft_private',
    mimeType: 'image/webp',
    width: 512,
    height: 512,
    byteLength: 1_024,
    previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion: 'c'.repeat(64) },
  };
}

const assets = Array.from({ length: 30 }, (_, index) => asset(index + 1));

function renderAside(readme: string, onInsert = vi.fn(), editable = true) {
  render(<ReadmeAside assets={assets} editable={editable} facts={readmeFacts(readme)} onInsert={onInsert} />);
  return onInsert;
}

describe('ReadmeAside', () => {
  it('outlines headings with their lines', () => {
    renderAside('# Sect\n\n## Contents\n');
    expect(screen.getByText('Sect')).toBeTruthy();
    expect(screen.getByText(t('readmeeditor.outlineLine', { line: 3 }))).toBeTruthy();
  });

  it('shows a hint when the README has no headings', () => {
    renderAside('plain text');
    expect(screen.getByText(t('readmeeditor.outlineEmpty'))).toBeTruthy();
  });

  it('pages images 24 at a time and marks the ones in the README', () => {
    renderAside('![Image 2](assets/gallery/image-2.webp)');
    const grid = document.querySelector('.c-readme__insert-grid') as HTMLElement;
    expect(within(grid).getAllByRole('button', { name: /^Insert / })).toHaveLength(24);
    expect(within(grid).getAllByRole('img', { name: t('readmeeditor.inReadme') })).toHaveLength(1);

    fireEvent.click(screen.getByRole('button', { name: t('readmeeditor.showMore', { count: '6', left: '6' }) }));
    expect(within(grid).getAllByRole('button', { name: /^Insert / })).toHaveLength(30);
  });

  it('inserts the clicked image', () => {
    const onInsert = renderAside('');
    fireEvent.click(screen.getByRole('button', { name: t('readmeeditor.insertNamed', { name: 'Image 3' }) }));
    expect(onInsert).toHaveBeenCalledWith(assets[2]);
  });

  it('filters by search and scope, and clears both', () => {
    renderAside('![Image 2](assets/gallery/image-2.webp)');
    fireEvent.change(screen.getByRole('combobox', { name: t('readmeeditor.showImages') }), { target: { value: 'readme' } });
    expect(screen.getAllByRole('button', { name: /^Insert / })).toHaveLength(1);
    expect(screen.getByText('1 / 30')).toBeTruthy();

    fireEvent.change(screen.getByRole('searchbox', { name: t('readmeeditor.searchImages') }), { target: { value: 'image-9' } });
    expect(screen.queryAllByRole('button', { name: /^Insert / })).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: t('readmeeditor.clearFilters') }));
    expect(screen.getAllByRole('button', { name: /^Insert / })).toHaveLength(24);
  });

  it('disables insertion when the draft is read-only', () => {
    const onInsert = renderAside('', vi.fn(), false);
    const button = screen.getByRole('button', { name: t('readmeeditor.insertNamed', { name: 'Image 1' }) });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button);
    expect(onInsert).not.toHaveBeenCalled();
  });
});
