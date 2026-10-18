import type { WorkshopAuthoringDashboardStageV1 } from '@/modules/authoring/domain';

import './DashboardStatusProgress.css';

export const DASHBOARD_STAGE_COPY: Readonly<Record<WorkshopAuthoringDashboardStageV1, string>> = {
  draft: '草稿',
  validating: '正在校验',
  submitted: '已提交',
  awaiting_review: '等待审核',
  rejected: '已驳回',
  approved: '已批准',
  publishing: '正在发布',
  publish_failed: '发布失败',
  published: '已发布',
  removed: '已移除',
};

export const DASHBOARD_STAGE_OPTIONS = [
  'draft',
  'validating',
  'submitted',
  'awaiting_review',
  'rejected',
  'approved',
  'publishing',
  'publish_failed',
  'published',
  'removed',
] as const satisfies readonly WorkshopAuthoringDashboardStageV1[];

const DASHBOARD_PROGRESS_STEPS = [
  { id: 'draft', label: '编辑草稿' },
  { id: 'review', label: '提交审核' },
  { id: 'publish', label: '发布上线' },
] as const;

export type DashboardProgressStepState = 'pending' | 'done' | 'current' | 'failed';

const PROGRESS_STATE_COPY: Readonly<Record<DashboardProgressStepState, string>> = {
  pending: '尚未开始',
  done: '已完成',
  current: '当前阶段',
  failed: '未通过',
};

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
    case 'submitted':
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
  if (stage === 'submitted' || stage === 'awaiting_review') return 'info';
  if (stage === 'published') return 'success';
  if (stage === 'removed') return 'muted';
  return 'gold';
}

export interface DashboardStatusProgressProps {
  stage: WorkshopAuthoringDashboardStageV1;
}

export function DashboardStatusProgress({ stage }: DashboardStatusProgressProps) {
  const states = dashboardProgressStates(stage);

  return (
    <ol
      aria-label={`发布进度：${DASHBOARD_STAGE_COPY[stage]}`}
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
