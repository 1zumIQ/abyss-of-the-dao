/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RelationsPreview } from './RelationsPreview';

const projection = vi.hoisted(() => ({
  isLoading: false,
  isValidating: false,
  error: undefined as Error | undefined,
  data: {
    revision: 1,
    resolvable: true,
    compatibleCoreVersions: ['5.2.0'],
    attempts: [{
      coreVersion: '5.2.0',
      status: 'resolved',
      dependencyPath: [],
      dependencyDeclarations: [],
      loadOrder: [{ id: 'mod:example.fixture', kind: 'package' }],
    }],
  },
}));

vi.mock('../data/relations-data', () => ({
  useDraftResolutionPreviewProjection: () => projection,
}));

beforeEach(() => {
  projection.isLoading = false;
  projection.isValidating = false;
  projection.error = undefined;
});

function preview(revision: number | null) {
  return <RelationsPreview draftId="fixture" revision={revision} dependencyCount={1} conflictCount={0} />;
}

describe('RelationsPreview refresh', () => {
  it('keeps the current results and expanded details during revalidation', () => {
    const view = render(preview(1));
    fireEvent.click(screen.getByText(/依赖检查详情/));
    expect(screen.getByText('mod:example.fixture')).toBeVisible();

    projection.isValidating = true;
    view.rerender(preview(1));
    expect(screen.getByText('检查中')).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('mod:example.fixture')).toBeVisible();
    expect(screen.queryByText(/正在读取已发布内容/)).not.toBeInTheDocument();

    projection.isValidating = false;
    view.rerender(preview(1));
    expect(screen.getByText('检查通过')).toBeInTheDocument();
    expect(screen.getByText('mod:example.fixture')).toBeVisible();
  });

  it.each([2, null])('withdraws results when the current revision is %s', (revision) => {
    const view = render(preview(1));
    projection.isValidating = true;
    view.rerender(preview(revision));
    expect(screen.queryByText('道渊核心 5.2.0')).not.toBeInTheDocument();
    expect(screen.queryByText(/依赖检查详情/)).not.toBeInTheDocument();
  });

  it('withdraws results and exposes retry when the projection fails', () => {
    const view = render(preview(1));
    projection.error = new Error('Unavailable');
    view.rerender(preview(1));
    expect(screen.queryByText('道渊核心 5.2.0')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试检查' })).toBeEnabled();
  });
});
