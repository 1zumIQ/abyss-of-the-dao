// @vitest-environment jsdom

import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import type { WorkshopAuthoringDashboardStageV1 } from '@daoyuan/editor/authoring/domain';

import { messages } from './messages';
import {
  dashboardProgressStates,
  StatusProgress,
  type DashboardProgressStepState,
} from './StatusProgress';

const t = (key: keyof typeof messages.en, value1?: string) =>
  translate(messages, 'en', key, value1 === undefined ? undefined : { value1 });

describe('StatusProgress', () => {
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

  it('renders a labelled list of three steps that marks a failed stage as current', () => {
    render(<StatusProgress stage="rejected" />);

    const progress = screen.getByRole('list', {
      name: t('dashboardstatusprogress.publicationProgress', t('dashboardStageCopy.rejected')),
    });
    const steps = within(progress).getAllByRole('listitem');
    expect(steps).toHaveLength(3);
    expect(steps[1]).toHaveAttribute('aria-current', 'step');
  });
});
