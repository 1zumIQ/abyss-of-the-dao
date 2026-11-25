/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';
import { selectMessage, translate } from '@daoyuan/i18n/core';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { messages as cleanupMessages } from '../cleanup-messages';
import { messages as publisherMessages } from '../publisher-messages';
import { messages as sharedMessages } from '../shared-messages';
import { AdministrationNotice, type AdministrationNoticeState } from './administration-notice';

beforeEach(() => { setClientLocale('en'); });

function LocaleSwitch() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('zh')}>中文</button>;
}

function renderNotice(notice: AdministrationNoticeState) {
  render(<LocaleProvider initialLocale="en"><>
    <AdministrationNotice notice={notice} />
    <LocaleSwitch />
  </></LocaleProvider>);
}

const switchToChinese = () => fireEvent.click(screen.getByRole('button', { name: '中文' }));

const failed = selectMessage(publisherMessages, 'publishersecurityactionsform.theActionDidNotCompleteCheckTheReasonAnd');
const recorded = selectMessage(publisherMessages, 'publishersecurityactionsform.actionRecordedCurrentStateRefreshed');

describe('administration notices', () => {
  it.each([
    ['a stored failure', { tone: 'error', text: failed, error: new Error('secret internal diagnostic') }],
    ['a committed success', { tone: 'success', text: recorded }],
  ] as const)('relocalizes %s after the locale changes', (_, notice) => {
    renderNotice(notice);
    expect(screen.getByText(notice.text.en)).toBeInTheDocument();

    switchToChinese();

    expect(screen.getByText(notice.text.zh)).toBeInTheDocument();
  });

  it('hides untrusted server prose behind its own failure text', () => {
    renderNotice({ tone: 'error', text: failed, error: new Error('secret internal diagnostic') });

    expect(screen.getByText(failed.en)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('secret internal diagnostic');
  });

  it('names a capability conflict precisely and localizes it on rerender', () => {
    renderNotice({
      tone: 'error',
      text: selectMessage(cleanupMessages, 'cleanupreprocessaction.reprocessingWasNotRegisteredReloadTheStateAndRetry'),
      error: new WorkshopMutationError('do not show', 409, 'CLEANUP_STATE_CONFLICT'),
    });
    expect(screen.getByText(translate(sharedMessages, 'en', 'conflictmessages.cleanupStateChangedRefreshAndRetry')))
      .toBeInTheDocument();

    switchToChinese();

    expect(screen.getByText(translate(sharedMessages, 'zh', 'conflictmessages.cleanupStateChangedRefreshAndRetry')))
      .toBeInTheDocument();
  });
});
