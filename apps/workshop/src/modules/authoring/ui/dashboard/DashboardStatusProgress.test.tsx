// @vitest-environment jsdom

import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringDashboardStageV1 } from '@/modules/authoring/domain';

import {
  dashboardProgressStates,
  DashboardStatusProgress,
  type DashboardProgressStepState,
} from './DashboardStatusProgress';

describe('DashboardStatusProgress', () => {
  it.each<[
    WorkshopAuthoringDashboardStageV1,
    readonly DashboardProgressStepState[],
  ]>([
    ['draft', ['current', 'pending', 'pending']],
    ['awaiting_review', ['done', 'current', 'pending']],
    ['rejected', ['done', 'failed', 'pending']],
    ['publishing', ['done', 'done', 'current']],
    ['publish_failed', ['done', 'done', 'failed']],
    ['published', ['done', 'done', 'done']],
    ['removed', ['done', 'done', 'done']],
  ])('maps %s to the expected three-stage lifecycle', (stage, states) => {
    expect(dashboardProgressStates(stage)).toEqual(states);
  });

  it('renders a labelled, numbered and semantically current failed stage', () => {
    render(<DashboardStatusProgress stage="rejected" />);

    const progress = screen.getByRole('list', { name: '发布进度：已驳回' });
    const steps = within(progress).getAllByRole('listitem');

    expect(progress).toHaveAttribute('data-tone', 'danger');
    expect(progress).toHaveTextContent('编辑草稿');
    expect(progress).toHaveTextContent('提交审核');
    expect(progress).toHaveTextContent('发布上线');
    expect(steps).toHaveLength(3);
    expect(steps[0]).toHaveAttribute('data-state', 'done');
    expect(steps[1]).toHaveAttribute('data-state', 'failed');
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
    expect(steps[2]).toHaveAttribute('data-state', 'pending');
  });
});
