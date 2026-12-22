/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import { EntryImagesEditor } from './EntryImagesEditor';
import { messages as assetMessages } from '../assets/messages';
import { IMAGE_COMMENT_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { messages } from './messages';

// Tooltips measure their trigger; jsdom has no ResizeObserver.
vi.stubGlobal('ResizeObserver', class {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
});

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAssets = (key: keyof typeof assetMessages.en, parameters?: MessageParameters) =>
  translate(assetMessages, 'en', key, parameters);

type Images = ComponentProps<typeof EntryImagesEditor>['images'];

const uploadedId = 'asset_018f0000-0000-7000-8000-000000000004';

function Harness({
  initial,
  onImages,
  onQuickUpload,
}: {
  initial: Images;
  onImages: (images: Images) => void;
  onQuickUpload: ComponentProps<typeof EntryImagesEditor>['onQuickUpload'];
}) {
  const [images, setImages] = useState<Images>(initial);
  return (
    <EntryImagesEditor
      assets={[]}
      disabled={false}
      idPrefix="entry"
      images={images}
      onChange={(next) => {
        setImages(next);
        onImages(next);
      }}
      onDirectUploadChange={async () => undefined}
      onQuickUpload={onQuickUpload}
    />
  );
}

describe('EntryImagesEditor', () => {
  it('counts an image note as its limit does, by characters', () => {
    render(<Harness
      initial={[{ assetId: null, theme: 'default', tags: [], comment: '雪😀𠮷' }]}
      onImages={vi.fn()}
      onQuickUpload={async () => uploadedId}
    />);

    expect(screen.getByText(t('fields.characterCount', { value1: '3', value2: String(IMAGE_COMMENT_MAX_LENGTH) }))).toBeInTheDocument();
  });

  it.each([
    { assetId: null },
    { url: 'https://content.example/portrait.webp' },
  ])('replaces %o with the uploaded asset while keeping edits made during the upload', async (source) => {
    let finishUpload!: (assetId: string) => void;
    const onImages = vi.fn();
    render(
      <Harness
        initial={[
          { ...source, theme: 'default', tags: [], comment: 'before' },
          { assetId: null, theme: 'second', tags: [] },
        ]}
        onImages={onImages}
        onQuickUpload={() => new Promise<string>((resolve) => {
          finishUpload = resolve;
        })}
      />,
    );

    fireEvent.drop(screen.getByRole('button', { name: t('fields.changeImageNumber', { value1: 1 }) }), {
      dataTransfer: { files: [new File(['portrait'], 'portrait.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(finishUpload).toBeTypeOf('function'));
    fireEvent.change(screen.getByRole('textbox', { name: t('fields.theme') }), { target: { value: 'night' } });
    fireEvent.change(screen.getByRole('textbox', { name: t('fields.noteOptional') }), { target: { value: 'edited' } });

    await act(async () => {
      finishUpload(uploadedId);
    });

    expect(onImages).toHaveBeenLastCalledWith([
      { assetId: uploadedId, theme: 'night', tags: [], comment: 'edited' },
      { assetId: null, theme: 'second', tags: [] },
    ]);
  });

  it('adds the library images picked in the dialog after the existing ones, in pick order', async () => {
    const onImages = vi.fn();
    const asset = (assetId: string, label: string) => ({
      assetId,
      label,
      path: `assets/characters/snow/${label}.webp`,
      source: 'draft_private' as const,
      mimeType: 'image/webp' as const,
      width: 768,
      height: 1024,
      byteLength: 12_345,
      previewTarget: {
        kind: 'draft_asset' as const,
        draftId: '018f0000-0000-7000-8000-000000000001',
        assetId,
        contentVersion: 'c'.repeat(64),
      },
    });
    const first = 'asset_018f0000-0000-7000-8000-000000000005';
    const second = 'asset_018f0000-0000-7000-8000-000000000006';
    const third = 'asset_018f0000-0000-7000-8000-000000000007';
    render(
      <EntryImagesEditor
        assets={[asset(first, 'first'), asset(second, 'second'), asset(third, 'third')]}
        disabled={false}
        entryName="Snow"
        idPrefix="entry"
        images={[{ assetId: first, theme: 'default', tags: [] }]}
        onChange={onImages}
        onDirectUploadChange={async () => undefined}
        onQuickUpload={async () => uploadedId}
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: t('fields.addImage') }));
    const dialog = await screen.findByRole('dialog', { name: t('fields.pickerAddTitle', { value1: 'Snow' }) });
    expect(within(dialog).getByRole('option', { name: /first/u })).toHaveAttribute('aria-disabled', 'true');
    fireEvent.click(within(dialog).getByRole('option', { name: /third/u }));
    fireEvent.click(within(dialog).getByRole('option', { name: /second/u }));
    fireEvent.click(within(dialog).getByRole('button', { name: tAssets('imagepicker.addImages', { count: '2' }) }));

    expect(onImages).toHaveBeenLastCalledWith([
      { assetId: first, theme: 'default', tags: [] },
      { assetId: third, theme: 'default', tags: [] },
      { assetId: second, theme: 'default', tags: [] },
    ]);
  });
});
