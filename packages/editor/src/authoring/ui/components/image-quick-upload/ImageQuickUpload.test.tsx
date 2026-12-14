/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';

import { ImageQuickUpload } from './ImageQuickUpload';
import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

import { recordImageUploadFailureStep } from '../../api/image-upload-step';
import { WorkshopAuthoringApiError } from '../../failures';
import { messages } from '../../messages';

const t = (key: keyof typeof messages.en, locale: Locale = 'en') => translate(messages, locale, key);
const uploadLabel = 'Cover upload';
const pickerLabel = 'Select cover';
const errorTone = translate(uiMessages, 'en', 'error');
const viewUploadError = { name: translate(uiMessages, 'en', 'viewFeedback', { label: uploadLabel, tone: errorTone }) };
const uploadErrorDetails = { name: translate(uiMessages, 'en', 'feedbackDetails', { label: uploadLabel, tone: errorTone }) };
const uploadButton = (scope: Pick<typeof screen, 'getByRole'> = screen) =>
  scope.getByRole('button', { name: t('imagequickupload.upload') });

function coverFile() {
  return new File(['image'], 'cover.png', { type: 'image/png' });
}

function dropFile(file: File, scope: Pick<typeof screen, 'getByRole'> = screen) {
  fireEvent.drop(scope.getByRole('button', { name: pickerLabel }), { dataTransfer: { files: [file] } });
}

function renderInline(onUpload: Parameters<typeof ImageQuickUpload>[0]['onUpload']) {
  return render(<ImageQuickUpload ariaLabel={uploadLabel} pickerAriaLabel={pickerLabel} disabled={false} onUpload={onUpload} />);
}

function renderDialog(onUpload: Parameters<typeof ImageQuickUpload>[0]['onUpload']) {
  return render(
    <ImageQuickUpload
      ariaLabel={uploadLabel}
      pickerAriaLabel={pickerLabel}
      dialogDescription="Shown at 16:9."
      disabled={false}
      onUpload={onUpload}
      presentation="dialog"
    />,
  );
}

afterEach(() => {
  act(() => { setClientLocale('en'); });
});

describe('ImageQuickUpload feedback', () => {
  it.each(['en', 'zh'] as const)('presents a retained expired-upload failure in %s without retrying', async (locale) => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockRejectedValue(new WorkshopAuthoringApiError(
      410, 'UPLOAD_INTENT_EXPIRED', 'private upload diagnostic',
    ));
    render(<LocaleProvider initialLocale="en"><ImageQuickUpload
      ariaLabel={uploadLabel} pickerAriaLabel={pickerLabel} disabled={false} onUpload={onUpload}
    /></LocaleProvider>);
    dropFile(coverFile());
    await user.click(uploadButton());
    await screen.findByRole('alert');

    act(() => { setClientLocale(locale); });

    expect(screen.getByRole('alert')).toHaveTextContent(t('failure.uploadIntentExpired', locale));
    expect(screen.getByRole('alert')).not.toHaveTextContent('private upload diagnostic');
    expect(onUpload).toHaveBeenCalledOnce();
  });

  it('reports a failed upload without exposing the exception prose', async () => {
    const user = userEvent.setup();
    renderInline(vi.fn().mockRejectedValue(new Error('private exception prose')));
    dropFile(coverFile());

    await user.click(uploadButton());

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(t('imagequickupload.imageUploadFailed')));
    await user.click(screen.getByRole('button', viewUploadError));
    expect(screen.getByRole('dialog', uploadErrorDetails)).not.toHaveTextContent('private exception prose');
  });

  it('retries the same failed file and clears the failure', async () => {
    const user = userEvent.setup();
    const onUpload = vi.fn().mockRejectedValueOnce(new Error('private exception prose')).mockResolvedValue(undefined);
    renderInline(onUpload);
    const file = coverFile();
    dropFile(file);
    await user.click(uploadButton());
    await screen.findByRole('button', viewUploadError);

    await user.click(uploadButton());

    await waitFor(() => expect(uploadButton()).toBeDisabled());
    expect(onUpload).toHaveBeenCalledTimes(2);
    expect(onUpload.mock.calls[1]?.[0]).toBe(file);
    expect(screen.queryByRole('button', viewUploadError)).not.toBeInTheDocument();
  });

  it('names the upload request that failed in the copyable diagnostics', async () => {
    const user = userEvent.setup();
    const failureId = '0b6f1f8e-3c55-4c8f-9d3e-2f6a1b7c9d10';
    const rejection = new WorkshopAuthoringApiError(413, 'SOURCE_SIZE_EXCEEDED', 'The image is too large.', failureId);
    renderInline(vi.fn(() => runPromise(recordImageUploadFailureStep('normalize_image_upload', Effect.fail(rejection)))));
    dropFile(coverFile());
    await user.click(uploadButton());

    await user.click(await screen.findByRole('button', viewUploadError));

    const report = within(screen.getByRole('dialog', uploadErrorDetails)).getByText(new RegExp(failureId, 'u'));
    expect(report).toHaveTextContent('normalize_image_upload');
    expect(report).toHaveTextContent('rejected');
    expect(report).toHaveTextContent('413');
  });
});

describe('ImageQuickUpload dialog', () => {
  it('keeps the picker off the page until the described dialog opens', async () => {
    const user = userEvent.setup();
    renderDialog(vi.fn());
    expect(screen.queryByRole('button', { name: pickerLabel })).not.toBeInTheDocument();

    await user.click(uploadButton());

    const dialog = screen.getByRole('dialog', { name: uploadLabel });
    expect(dialog).toHaveAccessibleDescription('Shown at 16:9.');
    expect(within(dialog).getByRole('button', { name: pickerLabel })).toBeInTheDocument();
  });

  describe('while an upload is running', () => {
    let finishUpload!: () => void;
    const onUpload = vi.fn(() => new Promise<void>((resolve) => { finishUpload = resolve; }));

    async function startUpload(file: File) {
      const user = userEvent.setup();
      onUpload.mockClear();
      renderDialog(onUpload);
      await user.click(uploadButton());
      const dialog = screen.getByRole('dialog', { name: uploadLabel });
      dropFile(file, within(dialog));
      await user.click(uploadButton(within(dialog)));
      return { dialog, user };
    }

    it('keeps the dialog open when dismissed', async () => {
      const { dialog, user } = await startUpload(coverFile());

      await user.keyboard('{Escape}');

      expect(dialog).toBeVisible();
    });

    it('uploads the dropped file and closes the dialog once it succeeds, returning focus', async () => {
      const file = coverFile();
      await startUpload(file);

      finishUpload();

      await waitFor(() => expect(screen.queryByRole('dialog', { name: uploadLabel })).not.toBeInTheDocument());
      expect(uploadButton()).toHaveFocus();
      expect(onUpload).toHaveBeenCalledWith(file, expect.any(Function));
    });
  });

  it('restores focus to the Upload button when the dialog is dismissed', async () => {
    const user = userEvent.setup();
    renderDialog(vi.fn());
    const trigger = uploadButton();
    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: uploadLabel })).toBeVisible();

    await user.keyboard('{Escape}');

    await waitFor(() => expect(screen.queryByRole('dialog', { name: uploadLabel })).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
  });
});
