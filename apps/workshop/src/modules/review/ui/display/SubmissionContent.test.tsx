/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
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
  openingPresetCount: 0,
  dependencyCount: 1,
  conflictCount: 0,
  entryCount: 1,
  styleCount: 0,
  assetCount: 1,
  hasReadme: false,
};

const renderEntry: ComponentProps<typeof SubmissionContent>['renderEntry'] =
  () => null;

const noopSelectSection: ComponentProps<typeof SubmissionContent>['onSelectSection'] =
  () => {};

describe('SubmissionContent section chips', () => {
  it('shows a pure-preset submission and lets the reviewer inspect its complete narrative values', () => {
    const onSelectSection = vi.fn();
    const { rerender } = render(<SubmissionContent submissionId={submissionId} onSelectSection={onSelectSection} renderEntry={renderEntry}
      summary={{ ...summary, entryCount: 0, dependencyCount: 0, openingPresetCount: 1 }}
      section={{ kind: 'opening-presets', total: 1, nextOffset: null, items: [{ entryId, displayName: '青丘开局', scope: 'partial', position: 0 }] }} />);
    fireEvent.click(screen.getByRole('link', { name: '青丘开局' }));
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'opening-preset', entryId });
    rerender(<SubmissionContent submissionId={submissionId} onSelectSection={onSelectSection} renderEntry={renderEntry}
      summary={{ ...summary, entryCount: 0, dependencyCount: 0, openingPresetCount: 1 }}
      section={{ kind: 'opening-preset', entryId, preset: { displayName: '青丘开局', scope: 'partial', values: { protagonist: { race: '狐族' }, companion: { clothing: '青衫' } } } }} />);
    expect(screen.getByLabelText('青丘开局完整预设正文')).toHaveTextContent('狐族');
    expect(screen.getByLabelText('青丘开局完整预设正文')).toHaveTextContent('青衫');
  });
  it('carries the content summary counts inside the filter chips', () => {
    render(
      <SubmissionContent
        onSelectSection={noopSelectSection}
        renderEntry={renderEntry}
        submissionId={submissionId}
        summary={{
          openingPresetCount: 0,
          dependencyCount: 2,
          conflictCount: 1,
          entryCount: 5,
          styleCount: 0,
          assetCount: 4,
          hasReadme: true,
        }}
      />,
    );

    const navigation = screen.getByRole('navigation', { name: '本次提交内容区段' });
    expect(
      within(within(navigation).getByRole('link', { name: /依赖与冲突/u })).getByText('3'),
    ).toBeInTheDocument();
    expect(
      within(within(navigation).getByRole('link', { name: /^条目/u })).getByText('5'),
    ).toBeInTheDocument();
    expect(
      within(within(navigation).getByRole('link', { name: /图片/u })).getByText('4'),
    ).toBeInTheDocument();
  });

  it('selects a section through the callback instead of navigating', () => {
    const onSelectSection = vi.fn();
    render(
      <SubmissionContent
        onSelectSection={onSelectSection}
        renderEntry={renderEntry}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    const navigation = screen.getByRole('navigation', { name: '本次提交内容区段' });
    const chip = within(navigation).getByRole('link', { name: /^条目/u });
    expect(fireEvent.click(chip)).toBe(false);

    expect(onSelectSection).toHaveBeenCalledTimes(1);
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'entries', offset: 0 });
  });

  it('leaves modified clicks to the browser so the section can open in a new tab', () => {
    const onSelectSection = vi.fn();
    render(
      <SubmissionContent
        onSelectSection={onSelectSection}
        renderEntry={renderEntry}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    const navigation = screen.getByRole('navigation', { name: '本次提交内容区段' });
    fireEvent.click(within(navigation).getByRole('link', { name: /^条目/u }), {
      metaKey: true,
    });

    expect(onSelectSection).not.toHaveBeenCalled();
  });
});

describe('SubmissionContent entries list', () => {
  it('links each entry row to its inspector section with a reviewer-facing label', () => {
    render(
      <SubmissionContent
        onSelectSection={noopSelectSection}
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
        onSelectSection={noopSelectSection}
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
