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
  return <RelationsPreview draftId="fixture" revision={revision} />;
}

describe('RelationsPreview refresh', () => {
  it('keeps the current results and expanded details during revalidation', () => {
    const view = render(preview(1));
    fireEvent.click(screen.getByText(/Dependency check details/i));
    expect(screen.getByText('mod:example.fixture')).toBeVisible();

    projection.isValidating = true;
    view.rerender(preview(1));
    expect(screen.getByText("Checking")).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('mod:example.fixture')).toBeVisible();
    expect(screen.queryByText(/正在读取已发布内容/)).not.toBeInTheDocument();

    projection.isValidating = false;
    view.rerender(preview(1));
    expect(screen.getByText("Checks passed")).toBeInTheDocument();
    expect(screen.getByText('mod:example.fixture')).toBeVisible();
  });

  it.each([2, null])('withdraws results when the current revision is %s', (revision) => {
    const view = render(preview(1));
    projection.isValidating = true;
    view.rerender(preview(revision));
    expect(screen.queryByText("DaoYuan Core 5.2.0")).not.toBeInTheDocument();
    expect(screen.queryByText(/Dependency check details/i)).not.toBeInTheDocument();
  });

  it('withdraws results and exposes retry when the projection fails', () => {
    const view = render(preview(1));
    projection.error = new Error('Unavailable');
    view.rerender(preview(1));
    expect(screen.queryByText("DaoYuan Core 5.2.0")).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Retry checks" })).toBeEnabled();
  });
});
