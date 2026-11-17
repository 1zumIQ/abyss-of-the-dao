/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import {
  workshopPublicationStatusDataSchemaV1,
  type WorkshopPublicationStatusDataV1,
} from '@daoyuan/publication/domain/browser-transport';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { messages } from './messages';
import { PublicationStatus } from './PublicationStatus';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);

type Attempt = WorkshopPublicationStatusDataV1['attempts'][number];

const packageId = `mod:pub_v1_${'a'.repeat(32)}.example`;
const releaseId = '01890d57-02d8-7cc1-98a1-123456789a09';

const failedAttempt: Attempt = {
  attemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
  reason: 'initial',
  status: 'failed',
  createdAt: '2026-08-20T01:00:00.000Z',
  startedAt: '2026-08-20T01:00:01.000Z',
  finishedAt: '2026-08-20T01:02:00.000Z',
  failure: {
    code: 'PUBLICATION_WORKFLOW_TERMINATED_UNSETTLED',
    classification: 'infrastructure',
    retryable: true,
    safeMessage: 'The publication Workflow ended before settling the attempt',
  },
};

/** A failed, retryable publication; overrides must still satisfy the transport schema. */
function publication(overrides: Record<string, unknown> = {}): WorkshopPublicationStatusDataV1 {
  return workshopPublicationStatusDataSchemaV1.parse({
    releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a01',
    packageId,
    version: '1.0.0',
    status: 'failed',
    canRetry: true,
    releaseId: null,
    attemptCount: 1,
    attempts: [failedAttempt],
    createdAt: '2026-08-20T01:00:00.000Z',
    updatedAt: '2026-08-20T01:02:00.000Z',
    ...overrides,
  });
}

const statusRegion = () => screen.getByRole('region', { name: t('publicationstatus.publicationStatus') });

/** The value listed under a publication fact's term. */
function fact(term: string): HTMLElement | undefined {
  const index = screen.getAllByRole('term').findIndex((element) => element.textContent === term);
  return index === -1 ? undefined : screen.getAllByRole('definition')[index];
}

describe('PublicationStatus', () => {
  it('shows the recorded failure code of a failed attempt', () => {
    render(<PublicationStatus publication={publication()} />);

    const status = statusRegion();
    expect(within(status).getAllByText(t('statuspresentation.publicationFailed')).length).toBeGreaterThan(0);
    expect(within(status).getByRole('alert')).toHaveTextContent(failedAttempt.failure!.code);
  });

  it.each([
    { canRetry: true, shown: true },
    { canRetry: false, shown: false },
  ])('says a retry is allowed only when it is (canRetry $canRetry)', ({ canRetry, shown }) => {
    const attempt = { ...failedAttempt, failure: { ...failedAttempt.failure!, retryable: canRetry } };
    render(<PublicationStatus publication={publication({ canRetry, attempts: [attempt] })} />);

    expect(within(statusRegion()).queryByText(t('publicationstatus.retryAllowed')) !== null).toBe(shown);
  });

  it('names the target package with its version', () => {
    render(<PublicationStatus publication={publication()} />);

    const target = fact(t('publicationstatus.targetPackage'))!;
    expect(within(target).getByTitle(packageId)).toHaveTextContent(/^example@1\.0\.0$/u);
  });

  it('lists the published version once a release exists', () => {
    render(<PublicationStatus publication={publication({
      status: 'succeeded',
      canRetry: false,
      releaseId,
      attempts: [{ ...failedAttempt, status: 'succeeded', failure: null }],
    })} />);

    expect(fact(t('publicationstatus.publishedVersion'))).toHaveTextContent(releaseId);
  });

  it('lists no published version before a release exists', () => {
    render(<PublicationStatus publication={publication()} />);

    expect(fact(t('publicationstatus.publishedVersion'))).toBeUndefined();
  });

  it('says how many of the recorded attempts it shows when older ones are left out', () => {
    render(<PublicationStatus publication={publication({ attemptCount: 3 })} />);

    expect(within(statusRegion()).getByText(t('publicationstatus.recentAttempts', { value1: 1, value2: 3 })))
      .toBeVisible();
  });

  it('says when no attempt has been registered yet', () => {
    render(<PublicationStatus publication={publication({ status: 'pending', canRetry: false, attemptCount: 0, attempts: [] })} />);

    expect(within(statusRegion()).getByText(t('publicationstatus.noPublicationAttemptsRegistered'))).toBeVisible();
  });

  it.each([
    { reason: 'initial', label: 'publicationstatus.firstAttempt' },
    { reason: 'manual_retry', label: 'publicationstatus.manualRetry' },
  ] as const)('labels a $reason attempt by what started it', ({ reason, label }) => {
    render(<PublicationStatus publication={publication({ attempts: [{ ...failedAttempt, reason }] })} />);

    expect(within(statusRegion()).getByRole('listitem')).toHaveTextContent(t(label));
  });
});
