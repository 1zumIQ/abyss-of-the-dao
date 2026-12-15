/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import type { WorkshopAuthoringAssetsReadModelV1 } from '@daoyuan/editor/authoring/domain';

import { DraftMutationRequestError } from '../../failures';
import { messages as authoringMessages } from '../../messages';
import { DraftEditorProvider, useDraftSectionSnapshot } from '../../state';
import { useDraftAssets } from '../use-draft-assets';
import { messages } from './messages';
import { PackageCoverControl } from './PackageCoverControl';

const message = (locale: Locale, key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, locale, key, parameters)
);
const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => message('en', key, parameters);
const authoring = (locale: Locale, key: keyof typeof authoringMessages.en) => translate(authoringMessages, locale, key);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) => translate(uiMessages, 'en', key, parameters);

const api = vi.hoisted(() => ({
  deleteCover: vi.fn(),
  getAssets: vi.fn(),
  uploadAndAttachImage: vi.fn(),
}));
vi.mock('../../api/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/assets')>()),
  deleteCover: api.deleteCover,
  getAssets: api.getAssets,
}));
vi.mock('../../api/image-upload', () => ({
  uploadAndAttachImage: api.uploadAndAttachImage,
}));

const draftId = '018f0000-0000-7000-8000-000000000001';
const assetId = 'asset_018f0000-0000-7000-8000-000000000002';
const contentVersion = 'a'.repeat(64);
const coverAsset = {
  assetId,
  label: '封面',
  path: 'assets/cover.webp',
  source: 'draft_private',
  mimeType: 'image/webp',
  width: 1_600,
  height: 900,
  byteLength: 4_096,
  previewTarget: { kind: 'draft_asset', draftId, assetId, contentVersion },
} satisfies WorkshopAuthoringAssetsReadModelV1['assets'][number];

function assets(withCover: boolean): WorkshopAuthoringAssetsReadModelV1 {
  return { draftId, revision: 7, assets: withCover ? [coverAsset] : [] };
}

/** Draft image store: the assets a refresh returns after each committed write. */
const server = {
  assets: [] as WorkshopAuthoringAssetsReadModelV1['assets'],
  refreshFails: false,
};

/** Another image action on the same draft whose outcome the server never confirmed. */
function UnconfirmedImageAction({ initial }: Readonly<{ initial: WorkshopAuthoringAssetsReadModelV1 }>) {
  const controller = useDraftAssets(initial);
  return (
    <button
      type="button"
      onClick={() => {
        void controller.structural('rename_draft_asset', async () => {
          throw new DraftMutationRequestError('private request detail', true);
        }).catch(() => undefined);
      }}
    >
      rename another image
    </button>
  );
}

function renderCover(withCover: boolean, extra: ReactNode = null) {
  const initial = assets(withCover);
  return render(
    <LocaleProvider>
      <DraftEditorProvider draftId={draftId} revision={7}>
        <PackageCoverControl editable initial={initial} />
        {extra}
      </DraftEditorProvider>
    </LocaleProvider>,
  );
}

function uploadCover(locale: Locale = 'en') {
  const coverUpload = message(locale, 'packagecovercontrol.uploadWorkCover');
  const upload = authoring(locale, 'imagequickupload.upload');
  fireEvent.click(screen.getByRole('button', { name: upload }));
  const dialog = screen.getByRole('dialog', { name: coverUpload });
  fireEvent.drop(within(dialog).getByRole('button', { name: message(locale, 'packagecovercontrol.selectCoverImage') }), {
    dataTransfer: {
      files: [new File(['cover'], 'cover.png', { type: 'image/png' })],
    },
  });
  fireEvent.click(within(dialog).getByRole('button', { name: upload }));
}

/** Opens the removal confirmation, then confirms it. */
function removeCover() {
  fireEvent.click(screen.getByRole('button', { name: t('packagecovercontrol.remove') }));
  const confirmation = screen.getByRole('dialog', { name: t('packagecovercontrol.removeWorkCover') });
  fireEvent.click(within(confirmation).getByRole('button', { name: t('packagecovercontrol.removeCover') }));
  return confirmation;
}

function coverStatus(role: 'status' | 'alert', locale: Locale = 'en') {
  return screen.findByRole(role, { name: message(locale, 'packagecovercontrol.workCoverActions') });
}

describe('PackageCoverControl', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  beforeEach(() => {
    server.assets = [];
    server.refreshFails = false;
    api.getAssets.mockReset().mockImplementation(async () => {
      if (server.refreshFails) throw new Error('refresh failed');
      return { draftId, revision: 8, assets: server.assets };
    });
    api.uploadAndAttachImage.mockReset().mockImplementation(async () => {
      server.assets = [coverAsset];
      return { attached: { revision: 8 }, normalized: {} };
    });
    api.deleteCover.mockReset().mockImplementation(async () => {
      server.assets = [];
      return { revision: 8 };
    });
  });

  it('shows a read-only cover without registering it as the Draft images', () => {
    const shared: unknown[] = [];
    function SharedAssets() {
      shared.push(useDraftSectionSnapshot('assets'));
      return null;
    }
    render(
      <LocaleProvider>
        <DraftEditorProvider draftId={draftId} revision={7}>
          <PackageCoverControl editable={false} initial={assets(true)} />
          <SharedAssets />
        </DraftEditorProvider>
      </LocaleProvider>,
    );

    expect(screen.getByText('assets/cover.webp')).toBeVisible();
    expect(screen.getByRole('button', { name: t('packagecovercontrol.remove') })).toBeDisabled();
    expect(screen.getByRole('button', { name: authoring('en', 'imagequickupload.upload') })).toBeDisabled();
    expect(shared.every((snapshot) => snapshot === undefined)).toBe(true);
    expect(api.getAssets).not.toHaveBeenCalled();
  });

  it('creates only the reserved cover path at the current revision', async () => {
    renderCover(false);
    uploadCover();

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({
        draftId,
        expectedRevision: 7,
        operation: {
          kind: 'create',
          label: t('packagecovercontrol.packageCover'),
          path: 'assets/cover.webp',
        },
      }),
    ));
    expect(api.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );
  });

  it('confirms an upload in the cover status', async () => {
    renderCover(false);
    uploadCover();

    expect(await coverStatus('status')).toHaveTextContent(t('packagecovercontrol.coverUpdated'));
    expect(screen.getByRole('button', {
      name: ui('viewFeedback', { label: t('packagecovercontrol.workCoverActions'), tone: ui('success') }),
    })).toBeEnabled();
  });

  it.each(['en', 'zh'] as const)('names one committed-upload outcome in %s when the draft refresh fails', async (locale) => {
    server.refreshFails = true;
    act(() => setClientLocale(locale));
    renderCover(false);
    uploadCover(locale);

    const feedback = await coverStatus('alert', locale);
    expect(feedback).toHaveTextContent(message(locale, 'packagecovercontrol.coverUpdatedRefreshFailed'));
    expect(feedback).not.toHaveTextContent(authoring(locale, 'failure.reloadAfterCommit'));
  });

  it('keeps a committed removal explicit when the draft refresh fails', async () => {
    server.refreshFails = true;
    renderCover(true);
    removeCover();

    const feedback = await coverStatus('alert');
    expect(feedback).toHaveTextContent(t('packagecovercontrol.coverRemovedRefreshFailed'));
    expect(feedback).not.toHaveTextContent(authoring('en', 'failure.reloadAfterCommit'));
  });

  it('does not claim the cover was updated when the upload outcome is unconfirmed', async () => {
    api.uploadAndAttachImage.mockRejectedValue(new DraftMutationRequestError('private request detail', true));
    renderCover(false);
    uploadCover();

    const unconfirmed = authoring('en', 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState');
    expect((await screen.findAllByText(unconfirmed)).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('packagecovercontrol.coverUpdated'))).not.toBeInTheDocument();
    expect(screen.queryByText('private request detail', { exact: false })).not.toBeInTheDocument();
  });

  it('does not attribute a later unconfirmed image action to a previous successful cover upload', async () => {
    renderCover(false, <UnconfirmedImageAction initial={assets(false)} />);
    uploadCover();
    expect(await coverStatus('status')).toHaveTextContent(t('packagecovercontrol.coverUpdated'));

    fireEvent.click(screen.getByRole('button', { name: 'rename another image' }));

    const feedback = await coverStatus('alert');
    expect(feedback).toHaveTextContent(authoring('en', 'presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState'));
    expect(feedback).not.toHaveTextContent(t('packagecovercontrol.coverUpdated'));
  });

  it('shows a failed removal inside the open confirmation and keeps it retryable', async () => {
    api.deleteCover.mockRejectedValueOnce(new Error('Offline'));
    renderCover(true);
    const confirmation = removeCover();

    expect(await within(confirmation).findByRole('alert')).toHaveTextContent(t('packagecovercontrol.theCoverCouldNotBeRemoved'));
    expect(within(confirmation).getByRole('button', { name: t('packagecovercontrol.removeCover') })).toBeEnabled();
  });

  it('closes the confirmation and reports the removal once a retry succeeds', async () => {
    api.deleteCover.mockRejectedValueOnce(new Error('Offline'));
    renderCover(true);
    const confirmation = removeCover();
    await within(confirmation).findByRole('alert');

    fireEvent.click(within(confirmation).getByRole('button', { name: t('packagecovercontrol.removeCover') }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await coverStatus('status')).toHaveTextContent(t('packagecovercontrol.coverRemoved'));
  });

  it('keeps a failed removal visible on the page after the confirmation is cancelled', async () => {
    api.deleteCover.mockRejectedValue(new Error('Offline'));
    renderCover(true);
    const confirmation = removeCover();
    await within(confirmation).findByRole('alert');

    // The confirmation's Cancel label lives in a catalog workshop-client does not export; Escape cancels the same way.
    fireEvent.keyDown(confirmation, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    // The draft's own failure for the images section takes precedence over the cover-specific notice.
    expect(await coverStatus('alert'))
      .toHaveTextContent(authoring('en', 'presentworkshopauthoringfailure.theDraftActionDidNotComplete'));
  });

  it('previews the cover privately without image optimization', () => {
    renderCover(true);

    const image = screen.getByAltText('');
    const expected = `/workshop/api/drafts/${draftId}/assets/${assetId}/preview/${contentVersion}`;
    expect(new URL(image.getAttribute('src')!, window.location.href).href)
      .toBe(new URL(expected, window.location.href).href);
    expect(image).not.toHaveAttribute('srcset');
  });

  it('replaces the existing cover asset instead of creating another', async () => {
    renderCover(true);
    uploadCover();

    await waitFor(() => expect(api.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.objectContaining({ operation: { kind: 'replace', assetId } }),
    ));
    expect(api.uploadAndAttachImage).toHaveBeenCalledWith(
      expect.not.objectContaining({ purpose: expect.anything() }),
    );
  });

  it('removes the existing cover asset at the current revision', async () => {
    renderCover(true);
    removeCover();

    await waitFor(() => expect(api.deleteCover).toHaveBeenCalledWith({
      draftId,
      assetId,
      expectedRevision: 7,
    }));
  });
});
