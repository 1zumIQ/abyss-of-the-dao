/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { SubmissionContent } from './SubmissionContent';

vi.mock('next/link', () => ({
  default: ({ children, prefetch: _prefetch, scroll, ...props }: ComponentProps<'a'> & {
    prefetch?: boolean | null;
    scroll?: boolean;
  }) => (
    <a
      data-next-link=""
      {...scroll === false ? { 'data-scroll-off': '' } : {}}
      {...props}
    >
      {children}
    </a>
  ),
}));

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a03';

const summary = {
  dependencyCount: 1,
  conflictCount: 0,
  entryCount: 1,
  styleCount: 0,
  assetCount: 1,
  hasReadme: false,
};

const renderEntry: ComponentProps<typeof SubmissionContent>['renderEntry'] =
  () => null;

describe('SubmissionContent entries list', () => {
  it('links each entry row to its inspector section with a reviewer-facing label', () => {
    render(
      <SubmissionContent
        renderEntry={renderEntry}
        section={{
          kind: 'entries',
          items: [{
            entryId,
            type: 'worldbook',
            label: '雪原',
            position: 0,
          }],
          total: 1,
          nextOffset: null,
        }}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    const row = screen.getByRole('link', { name: /雪原/u });
    expect(row).toHaveAttribute(
      'href',
      `/workshop/review/submissions/${submissionId}?section=entry&entryId=${entryId}`,
    );
    expect(row).toHaveAttribute('data-scroll-off', '');
    expect(row).toHaveTextContent(entryId);
  });
});

describe('SubmissionContent assets list', () => {
  it('opens the full asset preview in a new tab from the thumbnail row', () => {
    render(
      <SubmissionContent
        renderEntry={renderEntry}
        section={{
          kind: 'assets',
          items: [{
            assetId,
            asset: {
              label: '雪原立绘',
              path: 'assets/snow.webp',
              preview: {
                origin: 'draft_private',
                mimeType: 'image/webp',
                width: 64,
                height: 64,
                byteLength: 4_096,
              },
            },
          }],
          total: 1,
          nextOffset: null,
        }}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    const preview = screen.getByRole('link', { name: /雪原立绘/u });
    expect(preview).toHaveAttribute(
      'href',
      `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`,
    );
    expect(preview).toHaveAttribute('target', '_blank');
    expect(preview).toHaveAttribute('rel', 'noopener');
  });
});
