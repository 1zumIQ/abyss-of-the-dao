/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RelationsPreview } from './RelationsPreview';
import type { WorkshopDraftResolutionPreviewV1 } from '@daoyuan/editor/authoring/domain';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';

const projection = vi.hoisted(() => ({
  isLoading: false,
  isValidating: false,
  error: undefined as Error | undefined,
  mutate: vi.fn(async () => undefined),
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
  } as Pick<WorkshopDraftResolutionPreviewV1, 'revision' | 'resolvable' | 'compatibleCoreVersions' | 'attempts'>,
}));

vi.mock('../data/relations-data', () => ({
  useDraftResolutionPreviewProjection: () => projection,
}));

const resolvedPreview = projection.data;

beforeEach(() => {
  projection.isLoading = false;
  projection.isValidating = false;
  projection.error = undefined;
  projection.data = resolvedPreview;
  projection.mutate.mockReset().mockResolvedValue(undefined);
});

afterEach(() => { act(() => { setClientLocale('en'); }); });

function preview(revision: number | null) {
  return <RelationsPreview draftId="fixture" revision={revision} />;
}

describe('RelationsPreview refresh', () => {
  it('localizes resolver diagnostics without losing structured targets and ranges', () => {
    projection.data = {
      revision: 1, resolvable: false, compatibleCoreVersions: [], attempts: [{
        coreVersion: '5.2.0', status: 'failed', issues: [{
          code: 'DEPENDENCY_RANGE_UNSATISFIED', message: 'Private internal English resolver diagnostic',
          decisionTrail: [], dependencyPath: [], availableVersions: ['1.0.0'],
          declaration: { declaredById: 'mod:pub.parent', targetId: 'mod:pub.child', range: '^2.0.0' },
        }],
      }],
    };
    render(<LocaleProvider initialLocale="en">{preview(1)}</LocaleProvider>);
    expect(screen.getByText(/No version of mod:pub.child satisfies \^2.0.0/u)).toBeInTheDocument();
    act(() => { setClientLocale('zh'); });
    expect(screen.getByText(/mod:pub.child.*mod:pub.parent.*\^2.0.0.*调整范围/u)).toBeInTheDocument();
    expect(screen.queryByText('Private internal English resolver diagnostic')).not.toBeInTheDocument();
  });

  it('keeps the current results and expanded details during revalidation', () => {
    const view = render(preview(1));
    fireEvent.click(screen.getByText(/View dependency details/i));
    expect(screen.getByText('mod:example.fixture')).toBeVisible();

    projection.isValidating = true;
    view.rerender(preview(1));
    expect(screen.getByText("Checking")).toHaveAttribute('aria-busy', 'true');
    expect(screen.getByText('mod:example.fixture')).toBeVisible();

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
    expect(screen.queryByText(/View dependency details/i)).not.toBeInTheDocument();
  });

  it('withdraws failed results and restores them after retry', async () => {
    const view = render(preview(1));
    projection.error = new Error('Unavailable');
    view.rerender(preview(1));
    expect(screen.queryByText("DaoYuan Core 5.2.0")).not.toBeInTheDocument();
    const retry = screen.getByRole('button', { name: "Retry checks" });
    expect(retry).toBeEnabled();
    await act(async () => { fireEvent.click(retry); });
    expect(projection.mutate).toHaveBeenCalledOnce();

    projection.error = undefined;
    view.rerender(preview(1));
    expect(screen.getByText("Checks passed")).toBeInTheDocument();
    expect(screen.getByText("DaoYuan Core 5.2.0")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: "Retry checks" })).not.toBeInTheDocument();
  });
});
