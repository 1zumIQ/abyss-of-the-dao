/** @vitest-environment jsdom */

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

import { messages as authoringMessages } from '../../messages';
import { EntryImagePicker } from './EntryImagePicker';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) =>
  translate(messages, 'en', key, parameters);
const selectImageDialog = t('entryimagepicker.selectImage');
const dropZone = t('entryimagequickupload.selectEntryImage');
const upload = translate(authoringMessages, 'en', 'imagequickupload.upload');
const close = translate(uiMessages, 'en', 'close');
// @daoyuan/ui keeps the diagnostics catalog private to its CopyErrorButton.
const copyError = 'Copy error';

const draftId = '018f0000-0000-7000-8000-000000000001';
const alphaId = 'asset_018f0000-0000-7000-8000-000000000002';
const betaId = 'asset_018f0000-0000-7000-8000-000000000003';

function asset(
  assetId: string,
  label: string,
  path: string,
): WorkshopAuthoringAssetDescriptorV1 {
  return {
    assetId,
    label,
    path,
    source: 'draft_private',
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

describe('EntryImagePicker accessibility', () => {
  async function openPicker() {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Entity images' });
    fireEvent.click(trigger);
    const dialog = await screen.findByRole('dialog', { name: selectImageDialog });
    return {
      trigger,
      dialog,
      clear: within(dialog).getByRole('option', { name: t('entryimagepicker.noImage') }),
      alpha: within(dialog).getByRole('option', { name: /Alpha/u }),
      beta: within(dialog).getByRole('option', { name: /Beta/u }),
    };
  }

  it('focuses the selected option and keeps only it in the tab order', async () => {
    const { alpha, beta } = await openPicker();

    await waitFor(() => expect(beta).toHaveFocus());
    expect(beta).toHaveAttribute('tabindex', '0');
    expect(alpha).toHaveAttribute('tabindex', '-1');
  });

  it('moves focus with Home and wraps arrows past the first option', async () => {
    const { beta, clear } = await openPicker();
    await waitFor(() => expect(beta).toHaveFocus());

    fireEvent.keyDown(beta, { key: 'Home' });
    expect(clear).toHaveFocus();
    fireEvent.keyDown(clear, { key: 'ArrowLeft' });
    expect(beta).toHaveFocus();
  });

  it('moves focus to the option a typed letter starts', async () => {
    const { alpha, beta } = await openPicker();
    await waitFor(() => expect(beta).toHaveFocus());

    fireEvent.keyDown(beta, { key: 'a' });

    expect(alpha).toHaveFocus();
  });

  it('restores the opener after choosing an option', async () => {
    const { alpha, trigger } = await openPicker();

    fireEvent.click(alpha);

    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveTextContent('Alpha');
  });

  it('restores the opener after closing', async () => {
    const { dialog, trigger } = await openPicker();

    fireEvent.click(within(dialog).getByRole('button', { name: close }));

    await waitFor(() => expect(trigger).toHaveFocus());
  });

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
    const dialog = await screen.findByRole('dialog', { name: selectImageDialog });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: dropZone }), {
      dataTransfer: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: upload }));
    await waitFor(() => expect(onQuickUpload).toHaveBeenCalledWith(file, expect.any(Function)));
    return { dialog, pending, unmount: view.unmount };
  }

  it('locks the picker during an upload', async () => {
    const onChange = vi.fn();
    const { dialog } = await startPendingUpload(onChange);

    expect(within(dialog).queryByRole('button', { name: close })).not.toBeInTheDocument();
    for (const option of within(dialog).getAllByRole('option')) {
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
    const dialog = await screen.findByRole('dialog', { name: selectImageDialog });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: dropZone }), {
      dataTransfer: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: upload }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(alphaId));
    expect(screen.queryByRole('dialog', { name: selectImageDialog })).not.toBeInTheDocument();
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
          onQuickUpload={() => Promise.reject(new Error('upload unavailable'))}
          value={null}
        />
      </StrictMode>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Entity images' }));
    const dialog = await screen.findByRole('dialog', { name: selectImageDialog });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: dropZone }), {
      dataTransfer: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: upload }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: close })).toBeEnabled();
    for (const option of within(dialog).getAllByRole('option')) {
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
        onQuickUpload={() => Promise.reject(new Error('upload unavailable'))}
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
