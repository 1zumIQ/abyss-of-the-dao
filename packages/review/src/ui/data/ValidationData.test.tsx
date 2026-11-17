/** @vitest-environment jsdom */
import { act, render, screen } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { ValidationFindingV1 } from '@daoyuan/rules/findings';
import { presentFindingCode } from '@daoyuan/rules/findings/presentation';

import { messages } from './messages';
import { ValidationData } from './ValidationData';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
const diagnostic = 'Private original English diagnostic from stored validation';
const base: ValidationFindingV1 = {
  source: 'validation', ruleId: 'script.code', ruleVersion: '1', severity: 'warning',
  code: 'script_dynamic_import_unsupported', message: diagnostic,
  locator: { area: 'entries', target: { kind: 'entry', entryId }, pointer: '/content',
    textRange: { start: { line: 3, column: 5 }, end: { line: 3, column: 9 } } },
  relatedLocators: [],
};
const findings: ValidationFindingV1[] = [
  base,
  { ...base, code: 'future_private_code' },
  {
    ...base, code: 'submission_schema_invalid', severity: 'error',
    locator: { area: 'package', target: { kind: 'package' }, pointer: '/summary' },
  },
];

beforeEach(() => {
  window.history.replaceState(null, '', '/');
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({
    schemaVersion: 3,
    data: { kind: 'validation', items: findings, total: findings.length, nextOffset: null },
  }), { status: 200, headers: { 'Content-Type': 'application/json' } })));
});

afterEach(() => {
  vi.unstubAllGlobals();
  act(() => { setClientLocale('en'); });
});

function renderValidation(locale: Locale = 'en') {
  act(() => { setClientLocale(locale); });
  render(
    <LocaleProvider initialLocale={locale}>
      <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
        <ValidationData submissionId={submissionId} validation={{
          findingCount: findings.length, rulesetVersion: 'test.v1', evidence: { isStale: false, staleReasons: [] },
          summary: { gate: 'blocked', errorCount: 1, warningCount: 2, infoCount: 0 },
        }} />
      </SWRConfig>
    </LocaleProvider>,
  );
}

/** The shared presentation of each finding, which replaces the stored diagnostic. */
const presented = (locale: Locale) => findings.map((finding) => presentFindingCode(finding, locale));

describe('review validation finding localization', () => {
  it.each(['en', 'zh'] as const)('presents stored findings with the shared %s presentation', async (locale) => {
    renderValidation(locale);

    for (const text of presented(locale)) expect(await screen.findByText(text)).toBeInTheDocument();
    expect(screen.queryByText(diagnostic)).not.toBeInTheDocument();
  });

  it('follows a locale change', async () => {
    renderValidation('en');
    await screen.findByText(presented('en')[0]!);

    act(() => { setClientLocale('zh'); });

    for (const text of presented('zh')) expect(screen.getByText(text)).toBeInTheDocument();
  });

  it('links a finding to its entry', async () => {
    renderValidation('en');
    const location = translate(messages, 'en', 'reviewvalidationdata.location');

    const [link] = await screen.findAllByRole('link', { name: (name) => name.startsWith(location) });

    expect(link).toHaveAttribute('href', `#review-entry-${entryId}`);
  });
});
