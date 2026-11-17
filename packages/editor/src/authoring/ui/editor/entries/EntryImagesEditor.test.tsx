/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useState, type ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';

import { EntryImagesEditor } from './EntryImagesEditor';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);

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
  it('keeps theme and note edits made while a dropped image uploads', async () => {
    let finishUpload!: (assetId: string) => void;
    const onImages = vi.fn();
    render(
      <Harness
        initial={[
          { assetId: null, theme: 'default', tags: [], comment: 'before' },
          { assetId: null, theme: 'second', tags: [] },
        ]}
        onImages={onImages}
        onQuickUpload={() => new Promise<string>((resolve) => {
          finishUpload = resolve;
        })}
      />,
    );

    fireEvent.drop(screen.getByRole('button', { name: t('entryimageseditor.entryImage', { value1: 1 }) }), {
      dataTransfer: { files: [new File(['portrait'], 'portrait.png', { type: 'image/png' })] },
    });
    await waitFor(() => expect(finishUpload).toBeTypeOf('function'));
    fireEvent.change(screen.getByRole('textbox', { name: t('entryimageseditor.theme') }), { target: { value: 'night' } });
    fireEvent.change(screen.getByRole('textbox', { name: t('entryimageseditor.noteOptional') }), { target: { value: 'edited' } });

    await act(async () => {
      finishUpload(uploadedId);
    });

    expect(onImages).toHaveBeenLastCalledWith([
      { assetId: uploadedId, theme: 'night', tags: [], comment: 'edited' },
      { assetId: null, theme: 'second', tags: [] },
    ]);
    expect(screen.getByRole('textbox', { name: t('entryimageseditor.theme') })).toHaveValue('night');
    expect(screen.getByRole('textbox', { name: t('entryimageseditor.noteOptional') })).toHaveValue('edited');
  });
});
