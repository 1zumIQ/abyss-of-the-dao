/** @vitest-environment jsdom */
import { fireEvent, render, screen } from '@testing-library/react';
import { LocaleProvider, useLocale } from '@daoyuan/i18n/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { WorkshopMutationError } from '@daoyuan/workshop-client/shell/client-http';
import { selectMessage } from '@daoyuan/i18n/core';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { messages } from '../messages';
import { AdministrationNotice } from './administration-notice';

beforeEach(() => { setClientLocale('en'); });

function LocaleSwitch() {
  const { setLocale } = useLocale();
  return <button onClick={() => setLocale('zh')}>中文</button>;
}

describe('administration notices', () => {
  it('localizes a stored failure after a locale change and hides untrusted server prose', () => {
    const fallback = selectMessage(messages, 'publishersecurityactionsform.theActionDidNotCompleteCheckTheReasonAnd');
    render(<LocaleProvider initialLocale="en"><>
      <AdministrationNotice notice={{ tone: 'error', text: fallback,
        error: new Error('secret internal diagnostic') }} />
      <LocaleSwitch />
    </></LocaleProvider>);
    expect(screen.getByText(fallback.en)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '中文' }));
    expect(screen.getByText(fallback.zh)).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('secret internal diagnostic');
  });

  it('keeps capability conflict wording precise and localizes it on rerender', () => {
    const fallback = selectMessage(messages, 'cleanupreprocessaction.reprocessingWasNotRegisteredReloadTheStateAndRetry');
    render(<LocaleProvider initialLocale="en"><>
      <AdministrationNotice notice={{ tone: 'error', text: fallback,
        error: new WorkshopMutationError('do not show', 409, 'CLEANUP_STATE_CONFLICT') }} />
      <LocaleSwitch />
    </></LocaleProvider>);
    expect(screen.getByText(/cleanup task state changed/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '中文' }));
    expect(screen.getByText(/清理任务状态已变化/u)).toBeInTheDocument();
  });

  it('relocalizes a committed success notice after the locale changes', () => {
    const success = selectMessage(messages, 'publishersecurityactionsform.actionRecordedCurrentStateRefreshed');
    render(<LocaleProvider initialLocale="en"><>
      <AdministrationNotice notice={{ tone: 'success', text: success }} />
      <LocaleSwitch />
    </></LocaleProvider>);
    expect(screen.getByText(success.en)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '中文' }));
    expect(screen.getByText(success.zh)).toBeInTheDocument();
  });
});
