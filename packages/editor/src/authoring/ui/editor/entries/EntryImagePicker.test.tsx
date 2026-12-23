/** @vitest-environment jsdom */

import { DraftMutationRequestError } from '../../failures';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { StrictMode, useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { uiMessages } from '@daoyuan/ui/messages';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload';

import type { WorkshopAuthoringAssetDescriptorV1 } from '@daoyuan/editor/authoring/domain';
import { WorkshopAuthoringApiError } from '../../failures';

import { EntryImagePicker } from './EntryImagePicker';
import { messages as assetMessages } from '../assets/messages';
import { messages } from './messages';

// Tooltips measure their trigger; jsdom has no ResizeObserver.
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
vi.stubGlobal('ResizeObserver', ResizeObserverStub);

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const tAssets = (key: keyof typeof assetMessages.en, parameters?: MessageParameters) =>
  translate(assetMessages, 'en', key, parameters);
const changeImageDialog = t('fields.changeImage');
const dropZone = new RegExp(tAssets('imagepicker.dropImage'), 'u');
const useImage = tAssets('imagepicker.useThisImage');
const close = translate(uiMessages, 'en', 'close');
// @daoyuan/ui keeps the diagnostics catalog private to its CopyErrorButton.
const copyError = 'Copy diagnostics';

const draftId = '018f0000-0000-7000-8000-000000000001';
const alphaId = 'asset_018f0000-0000-7000-8000-000000000002';
const betaId = 'asset_018f0000-0000-7000-8000-000000000003';
const gammaId = 'asset_018f0000-0000-7000-8000-000000000004';

function asset(
  assetId: string,
  label: string,
  path: string,
  source: WorkshopAuthoringAssetDescriptorV1['source'] = 'draft_private',
): WorkshopAuthoringAssetDescriptorV1 {
  return {
    assetId,
    label,
    path,
    source,
    mimeType: 'image/webp',
    width: 768,
    height: 1024,
    byteLength: 12_345,
    previewTarget: {
      kind: 'draft_asset',
      draftId,
      assetId,
      contentVersion: 'c'.repeat(64),
    },
  };
}

const assets = [
  asset(alphaId, 'Alpha', 'assets/alpha.webp'),
  asset(betaId, 'Beta', 'assets/beta.webp'),
  asset(gammaId, 'Gamma', 'assets/characters/snow/night/gamma.webp', 'inherited_release'),
];

function deferred<Value>() {
  let resolve!: (value: Value | PromiseLike<Value>) => void;
  const promise = new Promise<Value>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

function Harness() {
  const [value, setValue] = useState<string | null>(betaId);
  return (
    <EntryImagePicker
      ariaLabel="Entity images"
      assets={assets}
      disabled={false}
      id="entity-image"
      onChange={setValue}
      value={value}
    />
  );
}

describe('EntryImagePicker library', () => {
  async function openPicker() {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Entity images' });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: changeImageDialog });
    return {
      trigger,
      dialog,
      alpha: within(dialog).getByRole('option', { name: /Alpha/u }),
      beta: within(dialog).getByRole('option', { name: /Beta/u }),
      gamma: within(dialog).getByRole('option', { name: /Gamma/u }),
    };
  }

  it('starts with the search focused and the current image selected', async () => {
    const { alpha, beta } = await openPicker();

    expect(screen.getByRole('searchbox', { name: tAssets('imagepicker.searchLabel') })).toHaveFocus();
    expect(beta).toHaveAttribute('aria-selected', 'true');
    expect(beta).toHaveAttribute('tabindex', '0');
    expect(alpha).toHaveAttribute('tabindex', '-1');
  });

  it('moves focus with Home and wraps arrows past the first option', async () => {
    const { alpha, beta, gamma } = await openPicker();
    act(() => beta.focus());

    fireEvent.keyDown(beta, { key: 'Home' });
    expect(alpha).toHaveFocus();
    fireEvent.keyDown(alpha, { key: 'ArrowLeft' });
    expect(gamma).toHaveFocus();
  });

  it('moves focus to the option a typed letter starts', async () => {
    const { alpha, beta } = await openPicker();
    act(() => beta.focus());

    fireEvent.keyDown(beta, { key: 'a' });

    expect(alpha).toHaveFocus();
  });

  it('narrows the library by search and by images new in the Draft', async () => {
    const { dialog } = await openPicker();

    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: 'night' } });
    expect(within(within(dialog).getByRole('listbox')).getAllByRole('option').map((option) => option.textContent)).toEqual([
      expect.stringContaining('Gamma'),
    ]);
    expect(within(dialog).getByText('night')).toHaveClass('c-theme-tag');

    fireEvent.change(within(dialog).getByRole('searchbox'), { target: { value: '' } });
    fireEvent.click(within(dialog).getByRole('button', { name: tAssets('imagepicker.newInDraft') }));
    expect(within(dialog).queryByRole('option', { name: /Gamma/u })).not.toBeInTheDocument();
    expect(within(dialog).getByText('2 / 3')).toBeInTheDocument();
  });

  it('folds a folder group in place at once when motion is reduced', async () => {
    const matchMedia = vi.fn((query: string) => ({ matches: query.includes('reduce'), media: query }));
    vi.stubGlobal('matchMedia', matchMedia);
    const { dialog } = await openPicker();

    fireEvent.click(within(dialog).getByRole('button', { name: tAssets('imagegroups.collapse', { folder: 'characters/snow' }) }));

    expect(within(dialog).queryByRole('option', { name: /Gamma/u })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: tAssets('imagegroups.expand', { folder: 'characters/snow' }) }))
      .toHaveAttribute('aria-expanded', 'false');
    vi.unstubAllGlobals();
    vi.stubGlobal('ResizeObserver', ResizeObserverStub);
  });

  it('uses the picked image and restores the opener', async () => {
    const { alpha, dialog, trigger } = await openPicker();

    fireEvent.click(alpha);
    fireEvent.click(within(dialog).getByRole('button', { name: useImage }));

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveTextContent('Alpha');
  });

  it('restores the opener after closing', async () => {
    const { dialog, trigger } = await openPicker();

    fireEvent.click(within(dialog).getByRole('button', { name: close }));

    await waitFor(() => expect(trigger).toHaveFocus());
  });
});

describe('EntryImagePicker uploads', () => {
  async function startPendingUpload(onChange = vi.fn()) {
    const pending = deferred<string>();
    const onQuickUpload = vi.fn(() => pending.promise);
    const view = render(
      <EntryImagePicker
        ariaLabel="Entity images"
        assets={assets}
        disabled={false}
        id="entity-image"
        onChange={onChange}
        onQuickUpload={onQuickUpload}
        value={null}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Entity images' }));
    const dialog = await screen.findByRole('dialog', { name: changeImageDialog });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: dropZone }), {
      dataTransfer: { files: [file] },
    });
    await waitFor(() => expect(onQuickUpload).toHaveBeenCalledWith(file, expect.any(Function), 'assets'));
    return { dialog, pending, unmount: view.unmount };
  }

  it('locks the picker during an upload', async () => {
    const onChange = vi.fn();
    const { dialog } = await startPendingUpload(onChange);

    expect(within(dialog).queryByRole('button', { name: close })).not.toBeInTheDocument();
    for (const option of within(within(dialog).getByRole('listbox')).getAllByRole('option')) {
      expect(option).toBeDisabled();
    }
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('option', { name: /Alpha/u }));
    expect(onChange).not.toHaveBeenCalled();
  });

  it('ignores an upload that completes after unmount', async () => {
    const onChange = vi.fn();
    const { pending, unmount } = await startPendingUpload(onChange);

    unmount();
    await act(async () => {
      pending.resolve(alphaId);
      await pending.promise;
    });

    expect(onChange).not.toHaveBeenCalled();
  });

  it('completes uploads after Strict Mode effect replay', async () => {
    const onChange = vi.fn();
    render(
      <StrictMode>
        <EntryImagePicker
          ariaLabel="Entity images"
          assets={assets}
          disabled={false}
          id="entity-image"
          onChange={onChange}
          onQuickUpload={() => Promise.resolve(alphaId)}
          value={null}
        />
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Entity images' }));
    const dialog = await screen.findByRole('dialog', { name: changeImageDialog });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: dropZone }), {
      dataTransfer: { files: [file] },
    });

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(alphaId));
    expect(screen.queryByRole('dialog', { name: changeImageDialog })).not.toBeInTheDocument();
  });

  it('uploads every dropped image when adding, in order', async () => {
    const onAdd = vi.fn();
    const uploaded = [alphaId, betaId];
    const onQuickUpload = vi.fn(() => Promise.resolve(uploaded.shift()!));
    render(
      <EntryImagePicker
        ariaLabel="Add image"
        assets={assets}
        disabled={false}
        id="entity-image-add"
        dialogTitle="Add images"
        attachedAssetIds={new Set([gammaId])}
        onAdd={onAdd}
        onChange={vi.fn()}
        onQuickUpload={onQuickUpload}
        value={null}
        variant="add-block"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Add image' }));
    const dialog = await screen.findByRole('dialog', { name: 'Add images' });
    const files = [
      new File(['one'], 'one.png', { type: 'image/png' }),
      new File(['two'], 'two.png', { type: 'image/png' }),
    ];
    fireEvent.drop(within(dialog).getByRole('button', { name: new RegExp(tAssets('imagepicker.dropImages'), 'u') }), {
      dataTransfer: { files },
    });

    await waitFor(() => expect(onAdd).toHaveBeenCalledWith([alphaId, betaId]));
    expect(onQuickUpload).toHaveBeenNthCalledWith(1, files[0], expect.any(Function), 'assets/characters/snow');
    expect(onQuickUpload).toHaveBeenNthCalledWith(2, files[1], expect.any(Function), 'assets/characters/snow');
  });

  it('reports failures and unlocks the picker after Strict Mode effect replay', async () => {
    render(
      <StrictMode>
        <EntryImagePicker
          ariaLabel="Entity images"
          assets={assets}
          disabled={false}
          id="entity-image"
          onChange={vi.fn()}
          onQuickUpload={() => Promise.reject(new DraftMutationRequestError('upload unavailable'))}
          value={null}
        />
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Entity images' }));
    const dialog = await screen.findByRole('dialog', { name: changeImageDialog });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: dropZone }), {
      dataTransfer: { files: [file] },
    });

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: close })).toBeEnabled();
    for (const option of within(within(dialog).getByRole('listbox')).getAllByRole('option')) {
      expect(option).toBeEnabled();
    }
  });

  it('uploads an image dropped on the trigger for its slot without opening the dialog', async () => {
    const onChange = vi.fn();
    const onQuickUpload = vi.fn(() => Promise.resolve(alphaId));
    render(
      <EntryImagePicker
        ariaLabel="Entity images"
        assets={assets}
        disabled={false}
        id="entity-image"
        onChange={onChange}
        onQuickUpload={onQuickUpload}
        slot="first-image"
        value={null}
      />,
    );

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: 'Entity images' }), {
      dataTransfer: { files: [file] },
    });

    await waitFor(() => expect(onQuickUpload).toHaveBeenCalledWith(
      file,
      expect.any(Function),
    ));
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(alphaId, 'first-image'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('reports a trigger drop-upload failure in place', async () => {
    const onChange = vi.fn();
    render(
      <EntryImagePicker
        ariaLabel="Entity images"
        assets={assets}
        disabled={false}
        id="entity-image"
        onChange={onChange}
        onQuickUpload={() => Promise.reject(new DraftMutationRequestError('upload unavailable'))}
        value={null}
      />,
    );

    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(screen.getByRole('button', { name: 'Entity images' }), {
      dataTransfer: { files: [file] },
    });

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps the copyable report in the add tile bubble', async () => {
    const failureId = '018f0000-0000-7000-8000-0000000000ff';
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
    render(
      <EntryImagePicker
        ariaLabel="Entity images"
        assets={assets}
        disabled={false}
        id="entity-image"
        onChange={vi.fn()}
        onQuickUpload={() => Promise.reject(new WorkshopAuthoringApiError(503, 'SERVICE_UNAVAILABLE', 'down', failureId))}
        value={null}
        variant="add-tile"
      />,
    );

    fireEvent.drop(screen.getByRole('button', { name: 'Entity images' }), {
      dataTransfer: { files: [new File(['portrait'], 'portrait.png', { type: 'image/png' })] },
    });

    const alert = await screen.findByRole('alert');
    fireEvent.click(within(alert).getByRole('button', { name: copyError }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining(failureId)));
  });
  it('keeps the add tile bubble copy-only where the deployment can send diagnostics', async () => {
    render(
      <DiagnosticsUploadAvailability available>
        <EntryImagePicker
          ariaLabel="Entity images"
          assets={assets}
          disabled={false}
          id="entity-image"
          onChange={vi.fn()}
          onQuickUpload={() => Promise.reject(new WorkshopAuthoringApiError(503, 'SERVICE_UNAVAILABLE', 'down'))}
          value={null}
          variant="add-tile"
        />
      </DiagnosticsUploadAvailability>,
    );

    fireEvent.drop(screen.getByRole('button', { name: 'Entity images' }), {
      dataTransfer: { files: [new File(['portrait'], 'portrait.png', { type: 'image/png' })] },
    });

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('button', { name: copyError })).toBeEnabled();
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
