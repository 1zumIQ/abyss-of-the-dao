'use client';

import { Button } from '@daoyuan/ui/button';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import type {
  WorkshopAuthoringDashboardActionV1,
  WorkshopAuthoringDashboardPackageV1,
} from '@/modules/authoring/domain';
import { workshopPackagePagePath } from '@/modules/registry/domain';

import {
  createNextVersionDraft,
  createRejectedRevision,
  getSubmissionRejection,
} from '../api';
import { draftEditorPath } from '../routes';

type PendingAction = 'next_version' | 'revise' | null;

function actionHref(
  action: Exclude<WorkshopAuthoringDashboardActionV1, { kind: 'next_version' | 'revise' }>,
  item: WorkshopAuthoringDashboardPackageV1,
): string {
  switch (action.kind) {
    case 'edit':
      return draftEditorPath(action.draftId, 'basic');
    case 'validation':
      return draftEditorPath(action.draftId, 'release');
    case 'review':
      return draftEditorPath(action.draftId, 'release');
    case 'publication':
      return draftEditorPath(action.draftId, 'release');
    case 'release':
      return workshopPackagePagePath(item.packageId);
  }
}

const ACTION_LABELS: Readonly<Record<WorkshopAuthoringDashboardActionV1['kind'], string>> = {
  edit: '继续编辑',
  validation: '查看校验进度',
  review: '查看审核状态',
  revise: '处理驳回',
  publication: '查看发布状态',
  release: '查看正式版本',
  next_version: '创建下一版本',
};

export interface DashboardPackageActionsProps {
  item: WorkshopAuthoringDashboardPackageV1;
}

export function DashboardPackageActions({ item }: DashboardPackageActionsProps) {
  const router = useRouter();
  const [pending, setPending] = useState<PendingAction>(null);
  const [message, setMessage] = useState<string | null>(null);

  async function nextVersion(packageRecordId: string) {
    setPending('next_version');
    setMessage(null);
    try {
      const draft = await createNextVersionDraft(packageRecordId);
      router.push(draftEditorPath(draft.draftId, 'basic'));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时无法创建下一版本');
      setPending(null);
    }
  }

  async function revise(submissionId: string) {
    setPending('revise');
    setMessage(null);
    try {
      const rejection = await getSubmissionRejection(submissionId);
      const draft = await createRejectedRevision(
        submissionId,
        rejection.revisionCasToken,
      );
      router.push(draftEditorPath(draft.draftId, 'basic'));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时无法创建修订草稿');
      setPending(null);
    }
  }

  return (
    <div className="c-authoring-package-card__actions">
      {item.actions.map((action, index) => {
        if (action.kind === 'next_version' || action.kind === 'revise') {
          const isPending = pending === action.kind;
          return (
            <Button
              key={action.kind}
              type="button"
              variant={index === 0 ? 'default' : 'outline'}
              disabled={pending !== null}
              onClick={() => {
                if (action.kind === 'next_version') {
                  void nextVersion(action.packageRecordId);
                  return;
                }
                void revise(action.submissionId);
              }}
            >
              {isPending ? '正在创建…' : ACTION_LABELS[action.kind]}
            </Button>
          );
        }
        return (
          <Button
            key={action.kind}
            asChild
            variant={index === 0 ? 'default' : 'outline'}
          >
            <a href={actionHref(action, item)}>{ACTION_LABELS[action.kind]}</a>
          </Button>
        );
      })}
      {message ? <p className="c-inline-message c-inline-message--error" role="alert">{message}</p> : null}
    </div>
  );
}
