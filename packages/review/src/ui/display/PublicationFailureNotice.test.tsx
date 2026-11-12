/** @vitest-environment jsdom */

import { act, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { PublicationFailureNotice } from './PublicationFailureNotice';

afterEach(() => { act(() => { setClientLocale('en'); }); });

describe('PublicationFailureNotice', () => {
  it.each([
    {
      failure: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'PRIVATE_PROVIDER_MARKER',
      },
      en: 'Publication service is temporarily unavailable',
      zh: '发布服务暂时不可用',
    },
    {
      failure: {
        code: 'PUBLICATION_EXECUTION_LEASE_EXPIRED',
        classification: 'infrastructure',
        retryable: true,
        safeMessage: 'The publication execution lease expired before completion',
      },
      en: 'Publication stopped before completion',
      zh: '发布在完成前已停止',
    },
  ] as const)('localizes $failure.code without rendering its diagnostic message', ({ failure, en, zh }) => {
    render(<LocaleProvider initialLocale="en"><PublicationFailureNotice failure={failure} /></LocaleProvider>);
    expect(screen.getByRole('alert')).toHaveTextContent(en);
    expect(screen.getByRole('alert')).not.toHaveTextContent(failure.safeMessage);
    act(() => { setClientLocale('zh'); });
    expect(screen.getByRole('alert')).toHaveTextContent(zh);
    expect(screen.getByRole('alert')).toHaveTextContent('可重试');
    expect(screen.getByRole('alert')).not.toHaveTextContent(failure.safeMessage);
  });
});
