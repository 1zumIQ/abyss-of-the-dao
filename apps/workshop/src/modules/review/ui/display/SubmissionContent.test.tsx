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
            enabled: true,
            excludeRecursion: true,
            preventRecursion: true,
            recursionWarning: false,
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

  it('renders grouped entries with recursion badges and enabled state', () => {
    render(
      <SubmissionContent
        onSelectSection={noopSelectSection}
        renderEntry={renderEntry}
        section={{
          kind: 'entries',
          items: [
            {
              entryId,
              type: 'worldbook',
              label: '雪原世界书',
              position: 0,
              enabled: true,
              excludeRecursion: false,
              preventRecursion: false,
              recursionWarning: true,
            },
            {
              entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a04',
              type: 'character',
              label: '雪原少女',
              position: 1,
              enabled: false,
              excludeRecursion: true,
              preventRecursion: true,
              recursionWarning: false,
            },
          ],
          total: 2,
          nextOffset: null,
        }}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    expect(screen.getByText('开启递归激活')).toBeInTheDocument();
    expect(screen.getByText('递归已禁用')).toBeInTheDocument();
    expect(screen.getByText('停用')).toBeInTheDocument();
  });

  it('renders a return to entries list button when viewing a single entry', () => {
    const onSelectSection = vi.fn();
    render(
      <SubmissionContent
        onSelectSection={onSelectSection}
        renderEntry={() => <div>entry body</div>}
        section={{
          kind: 'entry',
          entryId,
          type: 'worldbook',
          preview: '{"name":"test"}',
          sourceByteLength: 15,
          truncated: false,
        }}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    const backButton = screen.getByRole('link', { name: /返回条目清单/u });
    expect(backButton).toBeInTheDocument();
    fireEvent.click(backButton);
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'entries', offset: 0 });
  });

  it('renders previous and next entry navigation when multiple entries exist in locator options', () => {
    const onSelectSection = vi.fn();
    const entryId1 = 'entry_01890d57-02d8-7cc1-98a1-123456789a01';
    const entryId2 = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
    const entryId3 = 'entry_01890d57-02d8-7cc1-98a1-123456789a03';

    render(
      <SubmissionContent
        locatorOptions={{
          entries: [
            { id: entryId1, label: '条目一' },
            { id: entryId2, label: '条目二' },
            { id: entryId3, label: '条目三' },
          ],
          assets: [],
          styles: [],
          relations: { dependency: [], conflict: [] },
          truncated: false,
        }}
        onSelectSection={onSelectSection}
        renderEntry={() => <div>entry body</div>}
        section={{
          kind: 'entry',
          entryId: entryId2,
          type: 'worldbook',
          preview: '{"name":"test"}',
          sourceByteLength: 15,
          truncated: false,
        }}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    expect(screen.getByText('第 2 / 3 项')).toBeInTheDocument();
    const prevLink = screen.getByRole('link', { name: /上一项（条目一）/u });
    const nextLink = screen.getByRole('link', { name: /下一项（条目三）/u });
    expect(prevLink).toBeInTheDocument();
    expect(nextLink).toBeInTheDocument();

    fireEvent.click(nextLink);
    expect(onSelectSection).toHaveBeenCalledWith({ kind: 'entry', entryId: entryId3 });
  });

  it('renders SafeReadme for readme section', () => {
    render(
      <SubmissionContent
        onSelectSection={vi.fn()}
        renderEntry={renderEntry}
        section={{
          kind: 'readme',
          preview: '# 欢迎来到道渊\n\n这是 README 正文内容。',
          sourceByteLength: 50,
          truncated: false,
        }}
        submissionId={submissionId}
        summary={summary}
      />,
    );

    expect(screen.getByText('README.md')).toBeInTheDocument();
    expect(screen.getByText('欢迎来到道渊')).toBeInTheDocument();
    expect(screen.getByText('这是 README 正文内容。')).toBeInTheDocument();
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
