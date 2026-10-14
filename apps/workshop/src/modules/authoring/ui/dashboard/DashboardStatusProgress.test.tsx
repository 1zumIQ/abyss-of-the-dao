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

    const progress = screen.getByRole('list', { name: "Publication progress: Rejected" });
    const steps = within(progress).getAllByRole('listitem');

    expect(progress).toHaveTextContent("Edit draft");
    expect(progress).toHaveTextContent("Submit for review");
    expect(progress).toHaveTextContent("Publish");
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
  });
});
