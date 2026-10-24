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

import type { WorkshopAuthoringAssetDescriptorV1 } from '@/modules/authoring/domain';
import { WorkshopAuthoringApiError } from '@/modules/authoring/ui/failures';

import { EntryImagePicker } from './EntryImagePicker';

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
  it('uses roving listbox focus, arrows/Home/End, and typeahead', async () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Entity images' }));

    const dialog = await screen.findByRole('dialog', { name: "Select image" });
    const clear = within(dialog).getByRole('option', { name: "No image" });
    const alpha = within(dialog).getByRole('option', { name: /Alpha/u });
    const beta = within(dialog).getByRole('option', { name: /Beta/u });
    await waitFor(() => expect(beta).toHaveFocus());
    expect(beta).toHaveAttribute('tabindex', '0');
    expect(alpha).toHaveAttribute('tabindex', '-1');

    fireEvent.keyDown(beta, { key: 'Home' });
    expect(clear).toHaveFocus();
    fireEvent.keyDown(clear, { key: 'ArrowLeft' });
    expect(beta).toHaveFocus();
    fireEvent.keyDown(beta, { key: 'a' });
    expect(alpha).toHaveFocus();
  });

  it('restores the opener after either choosing an option or closing', async () => {
    render(<Harness />);
    const trigger = screen.getByRole('button', { name: 'Entity images' });

    fireEvent.click(trigger);
    let dialog = await screen.findByRole('dialog', { name: "Select image" });
    fireEvent.click(within(dialog).getByRole('option', { name: /Alpha/u }));
    await waitFor(() => expect(trigger).toHaveFocus());
    expect(trigger).toHaveTextContent('Alpha');

    fireEvent.click(trigger);
    dialog = await screen.findByRole('dialog', { name: "Select image" });
    fireEvent.click(within(dialog).getByRole('button', { name: "Close" }));
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('locks the picker during upload and ignores completion after unmount', async () => {
    const pending = deferred<string>();
    const onChange = vi.fn();
    const onQuickUpload = vi.fn(() => pending.promise);
    const { unmount } = render(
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
    const dialog = await screen.findByRole('dialog', { name: "Select image" });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: "Select entry image" }), {
      dataTransfer: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Upload" }));

    await waitFor(() => expect(onQuickUpload).toHaveBeenCalledWith(
      file,
      expect.any(Function),
    ));
    expect(within(dialog).queryByRole('button', { name: "Close" })).not.toBeInTheDocument();
    for (const option of within(dialog).getAllByRole('option')) {
      expect(option).toBeDisabled();
    }
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(dialog).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('option', { name: /Alpha/u }));
    expect(onChange).not.toHaveBeenCalled();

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
    const dialog = await screen.findByRole('dialog', { name: "Select image" });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: "Select entry image" }), {
      dataTransfer: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Upload" }));

    await waitFor(() => expect(onChange).toHaveBeenCalledWith(alphaId));
    expect(screen.queryByRole('dialog', { name: "Select image" })).not.toBeInTheDocument();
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
    const dialog = await screen.findByRole('dialog', { name: "Select image" });
    const file = new File(['portrait'], 'portrait.png', { type: 'image/png' });
    fireEvent.drop(within(dialog).getByRole('button', { name: "Select entry image" }), {
      dataTransfer: { files: [file] },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: "Upload" }));

    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: "Close" })).toBeEnabled();
    for (const option of within(dialog).getAllByRole('option')) {
      expect(option).toBeEnabled();
    }
  });

  it('uploads an image dropped on the trigger without opening the dialog', async () => {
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
    await waitFor(() => expect(onChange).toHaveBeenCalledWith(alphaId));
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
    fireEvent.click(within(alert).getByRole('button', { name: 'Copy error' }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith(expect.stringContaining(failureId)));
  });
});
