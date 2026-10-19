'use client';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/dashboard/messages';
import type { WorkshopAuthoringDashboardStageV1 } from '@/modules/authoring/domain';

import './DashboardStatusProgress.css';

export function getDashboardStageCopy(locale: Locale = DEFAULT_LOCALE): Readonly<Record<WorkshopAuthoringDashboardStageV1, string>> {
  return {
  draft: translate(messages, locale, "dashboardStageCopy.draft"),
  validating: translate(messages, locale, "dashboardStageCopy.validating"),
  awaiting_review: translate(messages, locale, "dashboardStageCopy.awaitingReview"),
  rejected: translate(messages, locale, "dashboardStageCopy.rejected"),
  approved: translate(messages, locale, "dashboardStageCopy.approved"),
  publishing: translate(messages, locale, "dashboardStageCopy.publishing"),
  publish_failed: translate(messages, locale, "dashboardStageCopy.publicationFailed"),
  published: translate(messages, locale, "dashboardStatItems.published"),
  removed: translate(messages, locale, "dashboardStageCopy.removed"),
};
}

export const DASHBOARD_STAGE_OPTIONS = [
  'draft',
  'validating',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
  'published',
  'removed',
] as const satisfies readonly WorkshopAuthoringDashboardStageV1[];



export type DashboardProgressStepState = 'pending' | 'done' | 'current' | 'failed';



export function dashboardProgressStates(
  stage: WorkshopAuthoringDashboardStageV1,
): readonly [
  DashboardProgressStepState,
  DashboardProgressStepState,
  DashboardProgressStepState,
] {
  switch (stage) {
    case 'draft':
    case 'validating':
      return ['current', 'pending', 'pending'];
    case 'awaiting_review':
      return ['done', 'current', 'pending'];
    case 'rejected':
      return ['done', 'failed', 'pending'];
    case 'approved':
    case 'publishing':
      return ['done', 'done', 'current'];
    case 'publish_failed':
      return ['done', 'done', 'failed'];
    case 'published':
    case 'removed':
      return ['done', 'done', 'done'];
  }
}

function progressTone(
  stage: WorkshopAuthoringDashboardStageV1,
): 'gold' | 'info' | 'danger' | 'success' | 'muted' {
  if (stage === 'rejected' || stage === 'publish_failed') return 'danger';
  if (stage === 'awaiting_review') return 'info';
  if (stage === 'published') return 'success';
  if (stage === 'removed') return 'muted';
  return 'gold';
}

export interface DashboardStatusProgressProps {
  stage: WorkshopAuthoringDashboardStageV1;
}

export function DashboardStatusProgress({ stage }: DashboardStatusProgressProps) {
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const DASHBOARD_PROGRESS_STEPS = [
  { id: 'draft', label: translateCopy("dashboardProgressSteps.editDraft") },
  { id: 'review', label: translateCopy("dashboardProgressSteps.submitForReview") },
  { id: 'publish', label: translateCopy("dashboardProgressSteps.publish") },
] as const;
  const PROGRESS_STATE_COPY: Readonly<Record<DashboardProgressStepState, string>> = {
  pending: translateCopy("progressStateCopy.notStarted"),
  done: translateCopy("progressStateCopy.completed"),
  current: translateCopy("progressStateCopy.currentStage"),
  failed: translateCopy("progressStateCopy.failed"),
};
  const states = dashboardProgressStates(stage);

  return (
    <ol
      aria-label={translateCopy("dashboardstatusprogress.publicationProgress", { value1: String(getDashboardStageCopy(locale)[stage]) })}
      className="c-dashboard-progress"
      data-stage={stage}
      data-tone={progressTone(stage)}
    >
      {DASHBOARD_PROGRESS_STEPS.map((step, index) => {
        const state = states[index];
        const isActive = state === 'current' || state === 'failed';
        return (
          <li
            aria-current={isActive ? 'step' : undefined}
            className="c-dashboard-progress__step"
            data-state={state}
            key={step.id}
          >
            <span aria-hidden="true" className="c-dashboard-progress__marker">
              {index + 1}
            </span>
            <span className="c-dashboard-progress__label">
              {step.label}
              <span className="sr-only">，{PROGRESS_STATE_COPY[state]}</span>
            </span>
          </li>
        );
      })}
    </ol>
  );
}
