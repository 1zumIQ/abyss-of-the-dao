/** @vitest-environment jsdom */

import { diagnosticsMessages, diagnosticsUploadMessages } from '@daoyuan/ui/messages';
import { DraftMutationRequestError } from '../failures';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';
import { writeErrorReportingPreference } from '@daoyuan/monitoring/error-reporting-preference';
import { createFakeBrowserFailureReporter } from '@daoyuan/monitoring/testing/browser-failure-reporter';
import { DiagnosticsUploadAvailability } from '@daoyuan/ui/diagnostics-upload-availability';
import { setWorkshopClientRemoteReporter } from '@daoyuan/workshop-observability/browser-reporter';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';


import {
  DraftEditorProvider,
  useDraftSection,
} from '../state';
import { WorkshopDataError } from '@daoyuan/workshop-client/data';
import { DraftRevisionConflictError } from '../failures';
import { requestData, WorkshopAuthoringApiError } from '../api/request';
import { messages as authoringMessages } from '../messages';
import { AutosaveStatus } from './AutosaveStatus';
import { messages } from './messages';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const authoring = (key: keyof typeof authoringMessages.en, locale: Locale = 'en') => (
  translate(authoringMessages, locale, key)
);

function EditableSections({ saveBasic, saveReadme }: Readonly<{
  saveBasic: (value: string, revision: number) => Promise<{
    revision: number;
    changed: boolean;
  }>;
  saveReadme: (value: string, revision: number) => Promise<{
    revision: number;
    changed: boolean;
  }>;
}>) {
  const basic = useDraftSection('basic', {
    revision: 1,
    value: 'basic-initial',
  }, {
    load: async () => ({ revision: 1, value: 'basic-initial' }),
    save: saveBasic,
  });
  const readme = useDraftSection('readme', {
    revision: 1,
    value: 'readme-initial',
  }, {
    load: async () => ({ revision: 1, value: 'readme-initial' }),
    save: saveReadme,
  });

  return (
    <>
      <button type="button" onClick={() => basic.update('basic-changed')}>{"Modify basic information"}</button>
      <button type="button" onClick={() => readme.update('readme-changed')}>{"Modify README"}</button>
    </>
  );
}

function StructuralSection({ failure }: Readonly<{ failure: 'reload' | 'cas' }>) {
  const section = useDraftSection('basic', { revision: 1, value: 'initial' }, {
    load: async () => {
      throw new WorkshopDataError('http-status', 'private read detail', 503, 'SERVICE_UNAVAILABLE');
    },
    save: async (_value, revision) => ({ revision, changed: false }),
  });
  return <button type="button" onClick={() => {
    void section.structural('attach_image', async (revision) => {
      if (failure === 'cas') throw new DraftRevisionConflictError();
      return { revision: revision + 1 };
    }).catch(() => undefined);
  }}>{"Update structure"}</button>;
}

const quotaFailure = () => new WorkshopAuthoringApiError(
  413,
  'MUTABLE_DRAFT_QUOTA_EXCEEDED',
  'private usage',
  '01890d57-02d8-7cc1-98a1-123456789aff',
);

describe('AutosaveStatus quota failures', () => {
  afterEach(() => { act(() => setClientLocale('en')); });

  async function failOnQuota(locale: Locale = 'en') {
    let attempts = 0;
    act(() => setClientLocale(locale));
    render(<LocaleProvider>
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections saveBasic={async () => {
          attempts += 1;
          throw quotaFailure();
        }} saveReadme={async (_value, revision) => ({ revision, changed: false })} />
        <AutosaveStatus />
      </DraftEditorProvider>
    </LocaleProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Modify basic information' }));
    fireEvent.click(screen.getByRole('button', { name: translate(messages, locale, 'autosavestatus.saveChangesNow') }));
    fireEvent.click(await screen.findByRole('button', {
      name: translate(messages, locale, 'autosavestatus.savingIsLimitedByYourQuotaViewSolutions'),
    }));
    return { attempts: () => attempts };
  }

  it('opens quota recovery guidance instead of retrying', async () => {
    const { attempts } = await failOnQuota();

    const guidance = screen.getByRole('dialog', { name: t('autosavestatus.insufficientUnpublishedContentQuota') });
    expect(guidance).toHaveTextContent('01890d57-02d8-7cc1-98a1-123456789aff');
    expect(guidance).not.toHaveTextContent('private usage');
    expect(attempts()).toBe(1);
  });

  it.each(['en', 'zh'] as const)('presents quota recovery guidance in %s', async (locale) => {
    await failOnQuota(locale);

    const guidance = screen.getByRole('dialog', { name: translate(messages, locale, 'autosavestatus.insufficientUnpublishedContentQuota') });
    expect(guidance).toHaveTextContent(authoring('presentworkshopauthoringfailure.thisAccountHasInsufficientUnpublishedContentQuotaShortenContent', locale));
    expect(screen.getByRole('button', { name: translate(messages, locale, 'autosavestatus.quotaFreedSaveAgain') })).toBeEnabled();
  });

  it('keeps the open guidance and attempt count when the locale changes in place', async () => {
    const { attempts } = await failOnQuota();

    act(() => setClientLocale('zh'));

    expect(screen.getByRole('dialog', { name: translate(messages, 'zh', 'autosavestatus.insufficientUnpublishedContentQuota') })).toBeInTheDocument();
    expect(attempts()).toBe(1);
  });
});

describe('AutosaveStatus reload-required failures', () => {
  const cases = [
    { compact: false, failure: 'reload', label: () => t('compactStateCopy.reloadRequired') },
    { compact: true, failure: 'cas', label: () => t('autosavestatus.versionConflict') },
  ] as const;

  async function failStructurally(failure: 'reload' | 'cas', compact: boolean, label: string) {
    render(<DraftEditorProvider draftId="draft-1" revision={1}>
      <StructuralSection failure={failure} />
      <AutosaveStatus compact={compact} />
    </DraftEditorProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Update structure' }));
    return screen.findByRole('button', { name: label });
  }

  it('labels a failed post-commit reload as reload required, not as a version conflict', async () => {
    await failStructurally('reload', false, t('compactStateCopy.reloadRequired'));

    expect(screen.queryByRole('button', { name: t('autosavestatus.versionConflict') })).not.toBeInTheDocument();
  });

  it('explains in the details that the change was applied before the reload failed', async () => {
    await failStructurally('reload', false, t('compactStateCopy.reloadRequired'));
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.viewSaveFailureDetails') }));

    const details = await screen.findByRole('dialog', { name: t('autosavestatus.reloadTheDraft') });
    expect(details).toHaveTextContent(authoring('failure.reloadAfterCommit'));
    expect(details).not.toHaveTextContent(authoring('presentworkshopauthoringfailure.theDraftActionDidNotComplete'));
    expect(details).not.toHaveTextContent(authoring('presentworkshopauthoringfailure.theActionOutcomeIsUnconfirmedReloadTheLatestState'));
  });

  it.each(cases)('offers only a return to the draft in the $failure details (compact=$compact)', async ({ compact, failure, label }) => {
    await failStructurally(failure, compact, label());
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.viewSaveFailureDetails') }));
    await screen.findByRole('dialog', { name: t('autosavestatus.reloadTheDraft') });

    expect(screen.queryByRole('button', { name: t('autosavestatus.saveAgain') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: t('autosavestatus.continueEditing') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.returnToDraft') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it.each(cases)('confirms a $failure reload before discarding unsaved changes (compact=$compact)', async ({ compact, failure, label }) => {
    const reload = await failStructurally(failure, compact, label());
    fireEvent.click(reload);

    const confirmation = await screen.findByRole('dialog', { name: t('autosavestatus.reloadTheDraft') });
    expect(confirmation).toHaveTextContent(t('autosavestatus.reloadingRetrievesTheLatestContentAndDiscardsUnsavedChanges'));
    expect(confirmation).not.toHaveTextContent(authoring('drafteditorprovider.thisDraftWasChangedElsewhereReloadingRetrievesTheLatest'));
    expect(within(confirmation).getByRole('button', { name: t('autosavestatus.reload') })).toBeEnabled();
  });

  it.each(cases)('keeps the $failure reload available after the confirmation is cancelled', async ({ compact, failure, label }) => {
    const reload = await failStructurally(failure, compact, label());
    fireEvent.click(reload);
    const confirmation = await screen.findByRole('dialog', { name: t('autosavestatus.reloadTheDraft') });

    // ConfirmDialog's Cancel label lives in a catalog workshop-client does not export; Escape cancels the same way.
    fireEvent.keyDown(confirmation, { key: 'Escape' });

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: label() })).toBeEnabled();
  });
});

describe('AutosaveStatus failure send', () => {
  const diagnostics = diagnosticsMessages.en.diagnostics;

  afterEach(() => {
    // Unmount first: the switch follows the stored preference.
    cleanup();
    writeErrorReportingPreference(false);
    vi.unstubAllGlobals();
  });

  it('sends a failed save under the diagnostic ID its details show', async () => {
    const failureId = '01890d57-02d8-7cc1-98a1-1234567890ab';
    const reporter = createFakeBrowserFailureReporter<SanitizedWorkshopFailure>();
    setWorkshopClientRemoteReporter(reporter);
    // The save goes through the authoring request client, which reports a server failure.
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({
      schemaVersion: 1, data: { code: 'DRAFT_DATA_INVALID', message: 'private detail' },
    }), { status: 503, headers: { 'X-DaoYuan-Failure-Id': failureId } })));
    render(<DiagnosticsUploadAvailability available>
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections saveBasic={async () => {
          await requestData('/workshop/api/drafts/draft-1/basic', z.unknown(), { subsystem: 'authoring', operation: 'updateBasic' }, { method: 'PATCH' });
          throw new Error('expected the save to fail');
        }} saveReadme={async (_value, revision) => ({ revision, changed: false })} />
        <AutosaveStatus />
      </DraftEditorProvider>
    </DiagnosticsUploadAvailability>);
    fireEvent.click(screen.getByRole('button', { name: 'Modify basic information' }));
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') }));
    fireEvent.click(await screen.findByRole('button', { name: t('autosavestatus.viewSaveFailureDetails') }));
    const details = await screen.findByRole('dialog', { name: t('autosavestatus.saveDidNotComplete') });
    fireEvent.click(within(details).getByText(diagnostics, { selector: 'summary' }));

    await act(async () => { fireEvent.click(within(details).getByRole('switch', { name: diagnosticsUploadMessages.en.sendAutomatically })); });

    expect(details).toHaveTextContent(failureId);
    await waitFor(() => expect(reporter.reports.at(-1)?.failure).toMatchObject({
      failureId, subsystem: 'authoring', operation: 'updateBasic', endpoint: '/workshop/api/drafts/draft-1/basic',
    }));
  });
});

describe('AutosaveStatus pending changes', () => {
  it('uses the dirty status itself to save every pending section immediately', async () => {
    let savedBasic = 'basic-initial';
    let savedReadme = 'readme-initial';
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections
          saveBasic={async (value, revision) => {
            savedBasic = value;
            return { revision: revision + 1, changed: true };
          }}
          saveReadme={async (value, revision) => {
            savedReadme = value;
            return { revision: revision + 1, changed: true };
          }}
        />
        <AutosaveStatus compact />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Modify basic information' }));
    fireEvent.click(screen.getByRole('button', { name: 'Modify README' }));
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(t('compactStateCopy.saved'));
    });
    expect(savedBasic).toBe('basic-changed');
    expect(savedReadme).toBe('readme-changed');
  });

  it('keeps pending values and retries every failed section from the same status', async () => {
    let basicAttempts = 0;
    let readmeAttempts = 0;
    let savedBasic = 'basic-initial';
    let savedReadme = 'readme-initial';
    render(
      <DraftEditorProvider draftId="draft-1" revision={1}>
        <EditableSections
          saveBasic={async (value, revision) => {
            basicAttempts += 1;
            if (basicAttempts === 1) throw new DraftMutationRequestError('basic save failed');
            savedBasic = value;
            return { revision: revision + 1, changed: true };
          }}
          saveReadme={async (value, revision) => {
            readmeAttempts += 1;
            if (readmeAttempts === 1) throw new DraftMutationRequestError('readme save failed');
            savedReadme = value;
            return { revision: revision + 1, changed: true };
          }}
        />
        <AutosaveStatus compact />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Modify basic information' }));
    fireEvent.click(screen.getByRole('button', { name: 'Modify README' }));
    fireEvent.click(screen.getByRole('button', { name: t('autosavestatus.saveChangesNow') }));
    await waitFor(() => {
      expect(basicAttempts).toBe(1);
      expect(readmeAttempts).toBe(1);
    });
    await screen.findByRole('button', { name: t('stateCopy.saveFailedClickToRetry') });
    expect(savedBasic).toBe('basic-initial');
    expect(savedReadme).toBe('readme-initial');

    fireEvent.click(screen.getByRole('button', { name: t('stateCopy.saveFailedClickToRetry') }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(t('compactStateCopy.saved'));
    });
    expect(savedBasic).toBe('basic-changed');
    expect(savedReadme).toBe('readme-changed');
  });
});
