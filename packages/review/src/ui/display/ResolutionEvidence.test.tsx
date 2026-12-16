/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import {
  WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS,
  type ReviewResolutionSummaryTransportV1,
} from '@daoyuan/review/domain';

import { messages } from './messages';
import { ResolutionEvidence } from './ResolutionEvidence';

const t = (key: keyof typeof messages.en, parameters?: Readonly<Record<string, string>>) => (
  translate(messages, 'en', key, parameters)
);

const historicalId = `mod:pub_v1_${'c'.repeat(32)}.frost`;

function evidence(overrides: Partial<ReviewResolutionSummaryTransportV1> = {}): ReviewResolutionSummaryTransportV1 {
  return {
    resolverVersion: 2,
    resolvable: true,
    compatibleCoreVersions: ['5.2.0'],
    attemptCount: 1,
    failedAttemptCount: 0,
    ineligibleReleases: [],
    ineligibleReleaseCount: 0,
    ...overrides,
  };
}

describe('ResolutionEvidence', () => {
  it('shows the resolver version and no ineligible releases when there are none', () => {
    render(<ResolutionEvidence evidence={evidence()} />);

    expect(screen.getByText('v2')).toBeVisible();
    expect(screen.queryByText(t('resolutionevidence.ineligibleReleases'))).not.toBeInTheDocument();
  });

  it('names each ineligible release with the former card components it conflicts with', () => {
    render(<ResolutionEvidence evidence={evidence({
      resolvable: false,
      compatibleCoreVersions: [],
      failedAttemptCount: 1,
      // The transport names the first releases and counts them all.
      ineligibleReleases: Array.from({ length: WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS }, (_, index) => ({
        packageId: historicalId,
        version: `1.0.${index}`,
        componentIds: ['daoyuan.realm.immortal'],
      })),
      ineligibleReleaseCount: 40,
    })} />);

    const row = screen.getByText(`${historicalId}@1.0.0`).closest('li')!;
    expect(within(row).getByText('daoyuan.realm.immortal')).toBeVisible();
    expect(screen.getByText(t('resolutionevidence.ineligibleReleasesShown', {
      value1: String(WORKSHOP_REVIEW_INELIGIBLE_RELEASE_MAX_ITEMS),
      value2: '40',
    }))).toBeVisible();
  });
});
