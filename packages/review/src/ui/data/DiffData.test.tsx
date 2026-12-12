/** @vitest-environment jsdom */

import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { SWRConfig } from 'swr';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ReviewDiffDataTransport } from '@daoyuan/domain/content-diff';
import type { ReviewDiffMetadataTransportV1 } from '@daoyuan/review/domain';

import {
  reviewClientMessages as clientMessages,
  reviewDisplayMessages as displayMessages,
} from '@daoyuan/review/testing/messages';
import { workshopShellMessages } from '@daoyuan/workshop-client/testing/messages';

import { messages } from './messages';
import { DiffData } from './DiffData';

const t = (key: keyof typeof messages.en, parameters?: MessageParameters) => (
  translate(messages, 'en', key, parameters)
);
const shell = (key: keyof typeof workshopShellMessages.en, parameters?: MessageParameters) => (
  translate(workshopShellMessages, 'en', key, parameters)
);
const tc = (key: keyof typeof clientMessages.en, parameters?: MessageParameters) => (
  translate(clientMessages, 'en', key, parameters)
);
const td = (key: keyof typeof displayMessages.en, parameters?: MessageParameters) => (
  translate(displayMessages, 'en', key, parameters)
);

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const diffPath = `/workshop/api/review/submissions/${submissionId}/diff`;
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
const failureId = 'adaba7e9-acea-430e-a6f3-f56364f52f0d';
const currentPackage = {
  type: 'mod' as const,
  id: `mod:pub_v1_${'a'.repeat(32)}.snow`,
  name: `pub_v1_${'a'.repeat(32)}.snow`,
  version: '1.0.0',
  displayName: 'Snow',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
};
const metadata: ReviewDiffMetadataTransportV1 = {
  isInitialRelease: true,
  baselinePackage: null,
  currentPackage,
  summary: {
    packageFieldChanges: 1,
    relationChanges: 0,
    entryChanges: 1,
    assetChanges: 0,
    textFileChanges: 0,
  },
};
const diff: ReviewDiffDataTransport = {
  ...metadata,
  contentVersion: 2,
  packageChanges: [{ kind: 'added', pointer: '/displayName', after: 'Snow' }],
  relationChanges: [],
  entryChanges: [{ kind: 'added', entryId, afterType: 'worldbook', afterIndex: 0 }],
  assetChanges: [],
  readmeChange: null,
  styleChanges: [],
  sections: {
    packageChanges: { totalCount: 1, visibleCount: 1, truncated: false },
    relationChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    entryChanges: { totalCount: 1, visibleCount: 1, truncated: false },
    entryFieldChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    valueChanges: { totalCount: 1, visibleCount: 1, truncated: false },
    assetChanges: { totalCount: 0, visibleCount: 0, truncated: false },
    styleChanges: { totalCount: 0, visibleCount: 0, truncated: false },
  },
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) => new Response(
  JSON.stringify(body),
  { status, headers: { 'Content-Type': 'application/json', ...headers } },
);
const diffResponse = (data: ReviewDiffDataTransport) => json(200, { schemaVersion: 2, data });
const unavailable = () => json(
  503,
  { schemaVersion: 1, data: { code: 'SERVICE_UNAVAILABLE', message: 'Private provider detail' } },
  { 'X-Workshop-Failure-Id': failureId },
);

/** Diff reads as the browser sends them, answered in order; the last answer repeats. */
function serveDiff(...responses: (() => Response)[]) {
  const fetchStub = vi.fn(async (_input: RequestInfo | URL) => (
    responses.length > 1 ? responses.shift()! : responses[0]!
  )());
  vi.stubGlobal('fetch', fetchStub);
  return fetchStub;
}

function renderDiff() {
  render(
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0, shouldRetryOnError: false }}>
      <DiffData metadata={metadata} submissionId={submissionId} />
    </SWRConfig>,
  );
}

const expand = () => {
  fireEvent.click(screen.getByRole('button', { name: t('reviewdiffdata.viewCompleteDiff') }));
};
const summary = () => screen.getByRole('region', { name: td('reviewdiffsummary.changeSummary') });

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DiffData', () => {
  it('reads the complete diff only on expansion', async () => {
    const fetchStub = serveDiff(() => diffResponse(diff));
    renderDiff();
    expect(summary()).toBeInTheDocument();
    expect(fetchStub).not.toHaveBeenCalled();

    expand();

    expect(await screen.findByRole('tab', { name: (name) => name.startsWith(tc('diffTabs.workInformation')) }))
      .toBeInTheDocument();
    expect(screen.getByRole('tab', { name: (name) => name.startsWith(tc('reviewsubmissionmodal.entry')) }))
      .toBeInTheDocument();
    expect(screen.getByText('/displayName')).toBeInTheDocument();
    expect(fetchStub).toHaveBeenCalledWith(diffPath, expect.anything());
  });

  it('keeps the summary and offers diagnostics when the complete diff cannot be read', async () => {
    serveDiff(unavailable);
    renderDiff();

    expand();

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByRole('heading', { name: t('reviewerrorview.reviewDataIsTemporarilyUnavailable') }))
      .toBeInTheDocument();
    expect(alert).toHaveTextContent(t('reviewerrorview.noSubmissionOrPublicationTaskChangedRetryLaterIf'));
    expect(summary()).toBeInTheDocument();
    // The diagnostic labels are the canonical failure report's fixed English labels, which have no catalog.
    fireEvent.click(within(alert).getByText(shell('failuredetails.line')));
    const report = within(alert).getByText(/Diagnostic ID:/u);
    expect(report).toHaveTextContent(`Diagnostic ID: ${failureId}`);
    expect(report).toHaveTextContent('Code: SERVICE_UNAVAILABLE');
  });

  it('recovers a failed read on retry', async () => {
    const fetchStub = serveDiff(unavailable, () => diffResponse(diff));
    renderDiff();
    expand();
    const alert = await screen.findByRole('alert');

    fireEvent.click(within(alert).getByRole('button', { name: shell('failurestate.tryAgain') }));

    expect(await screen.findByText('/displayName')).toBeInTheDocument();
    expect(fetchStub).toHaveBeenCalledTimes(2);
  });

  it('keeps the summary instead of rendering a complete diff for a different version', async () => {
    serveDiff(() => diffResponse({ ...diff, currentPackage: { ...currentPackage, version: '2.0.0' } }));
    renderDiff();

    expand();

    const alert = await screen.findByRole('alert');
    expect(summary()).toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    fireEvent.click(within(alert).getByText(shell('failuredetails.line')));
    expect(within(alert).getByText(/REVIEW_DATA_INTEGRITY_FAILED/u)).toBeVisible();
  });
});
