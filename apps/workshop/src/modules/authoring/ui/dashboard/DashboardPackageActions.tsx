'use client';

import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { Button } from '@daoyuan/ui/button';
import type { Route } from 'next';
import { useState } from 'react';
import { useSWRConfig } from 'swr';

import type {
  WorkshopAuthoringDashboardActionV1,
  WorkshopAuthoringDashboardPackageV1,
} from '@/modules/authoring/domain/dashboard';
import { workshopDataInvalidations } from '@/modules/client-data';
import { packagePageRoute } from '@/modules/registry/domain/presentation';
import { refreshWorkshopProjection } from '@/modules/shell/ui/client-http';
import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui/WorkshopNavigationLink';
import {
  WorkshopModal,
  WorkshopModalClose,
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import {
  createNextVersionDraft,
  createRejectedRevision,
  deleteUnpublishedPackage,
  getSubmissionRejection,
} from '../api/packages';
import { presentWorkshopAuthoringFailure } from '../api/request';
import { useOpenCreatedDraft } from '../open-created-draft';
import { draftEditorPath } from '../routes';
import {
  DashboardActionMenu,
  DashboardActionMenuItem,
  DashboardActionMenuSeparator,
} from './DashboardActionMenu';
import { formatAbsoluteTime, formatRelativeTime } from './format';

type PendingAction = 'next_version' | 'revise' | 'delete' | null;

function actionHref(
  action: Exclude<WorkshopAuthoringDashboardActionV1, { kind: 'next_version' | 'revise' }>,
  item: WorkshopAuthoringDashboardPackageV1,
): Route {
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
      return packagePageRoute(item.packageId);
  }
}

const ACTION_LABELS: Readonly<Record<WorkshopAuthoringDashboardActionV1['kind'], string>> = {
  edit: '继续编辑',
  validation: '查看校验进度',
  review: '查看审核状态',
  revise: '处理驳回',
  publication: '查看发布状态',
  release: '查看正式版本',
  next_version: '编辑',
};

export interface DashboardPackageActionsProps {
  item: WorkshopAuthoringDashboardPackageV1;
  disabled?: boolean;
}

export function DashboardPackageActions({ item, disabled = false }: DashboardPackageActionsProps) {
  const { mutate } = useSWRConfig();
  const { openCreatedDraft, openReplayableCreatedDraft } = useOpenCreatedDraft();
  const [pending, setPending] = useState<PendingAction>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [previousDisabled, setPreviousDisabled] = useState(disabled);
  if (disabled !== previousDisabled) {
    setPreviousDisabled(disabled);
    if (disabled && deleteOpen) setDeleteOpen(false);
  }
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [showProfileId, setShowProfileId] = useState(false);

  const primaryAction = item.actions[0] ?? null;
  const nextVersionAction = item.actions.find(
    (action): action is Extract<WorkshopAuthoringDashboardActionV1, { kind: 'next_version' }> => (
      action.kind === 'next_version'
    ),
  );
  const rejection = item.stage === 'rejected' ? item.latestRejection : null;
  const createdByProfileId = item.createdByProfileId;
  // 删除与服务端前置条件对齐:从未发布(latestRelease 为空)且可变更的草稿。
  const deletable = item.stage === 'draft' && item.latestRelease === null && !item.isReadOnly;
  // 驳回行把「处理驳回」收进摘要区，操作区不再重复同一主操作。
  const primaryInRejection = rejection !== null && primaryAction?.kind === 'revise';

  async function nextVersion(packageRecordId: string) {
    if (disabled) return;
    setPending('next_version');
    setMessage(null);
    try {
      await openReplayableCreatedDraft(
        `next-version:${packageRecordId}`,
        (clientRequestId) => createNextVersionDraft(packageRecordId, clientRequestId),
      );
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '暂时无法打开编辑器'));
    } finally {
      setPending(null);
    }
  }

  async function revise(submissionId: string) {
    if (disabled) return;
    setPending('revise');
    setMessage(null);
    try {
      const rejectionDetails = await getSubmissionRejection(submissionId);
      await openCreatedDraft(() => createRejectedRevision(
        submissionId,
        rejectionDetails.revisionCasToken,
      ));
    } catch (error) {
      setMessage(presentWorkshopAuthoringFailure(error, '暂时无法创建修订草稿'));
    } finally {
      setPending(null);
    }
  }

  async function removePackage() {
    if (disabled) return;
    setPending('delete');
    setDeleteError(null);
    try {
      await deleteUnpublishedPackage(item.packageRecordId);
      setDeleteOpen(false);
      const refreshed = await refreshWorkshopProjection(() => Promise.all(
        workshopDataInvalidations.authoringPackageChanged()
          .map((key) => mutate(key)),
      ));
      if (!refreshed) {
        setMessage('草稿已删除，但作品列表刷新失败。请重新读取页面确认最新状态。');
      }
      setPending(null);
    } catch (error) {
      setDeleteError(presentWorkshopAuthoringFailure(error, '暂时无法删除草稿'));
      setPending(null);
    }
  }

  async function copyProfileId(profileId: string) {
    setCopied(false);
    try {
      await navigator.clipboard.writeText(profileId);
      setCopied(true);
      setShowProfileId(false);
    } catch {
      // 剪贴板不可用（非安全上下文等）时改为直接展示，便于手动选择复制。
      setShowProfileId(true);
    }
  }

  function renderPrimary(action: WorkshopAuthoringDashboardActionV1) {
    if (action.kind === 'next_version' || action.kind === 'revise') {
      const isPending = pending === action.kind;
      return (
        <Button
          type="button"
          size="sm"
          className="c-action-button"
          aria-busy={isPending}
          title={isPending ? '正在打开…' : undefined}
          disabled={disabled || pending !== null}
          onClick={() => {
            if (action.kind === 'next_version') {
              void nextVersion(action.packageRecordId);
              return;
            }
            void revise(action.submissionId);
          }}
        >
          <span>{ACTION_LABELS[action.kind]}</span>
          {isPending ? <LoadingIcon className="c-action-button__pending" /> : null}
        </Button>
      );
    }
    return (
      <Button asChild size="sm">
        <WorkshopNavigationLink href={actionHref(action, item)}>
          {ACTION_LABELS[action.kind]}
        </WorkshopNavigationLink>
      </Button>
    );
  }

  return (
    <>
      <div className="c-dashboard-row__actions">
        {primaryAction && !primaryInRejection ? renderPrimary(primaryAction) : null}
        <DashboardActionMenu disabled={disabled} label={`${item.displayName || item.slug} 的更多操作`}>
          {item.latestRelease ? (
            <DashboardActionMenuItem asChild>
              <WorkshopNavigationLink href={packagePageRoute(item.packageId)}>
                查看公开页
              </WorkshopNavigationLink>
            </DashboardActionMenuItem>
          ) : (
            <DashboardActionMenuItem disabled>
              查看公开页（尚未发布）
            </DashboardActionMenuItem>
          )}
          {nextVersionAction && item.stage === 'published' ? (
            <DashboardActionMenuItem
              disabled={disabled || pending !== null}
              onSelect={() => {
                void nextVersion(nextVersionAction.packageRecordId);
              }}
            >
              {pending === 'next_version' ? '正在打开…' : '编辑'}
            </DashboardActionMenuItem>
          ) : null}
          {createdByProfileId ? (
            <DashboardActionMenuItem
              onSelect={(event) => {
                event.preventDefault();
                void copyProfileId(createdByProfileId);
              }}
            >
              复制创建者档案 ID
            </DashboardActionMenuItem>
          ) : null}
          {copied ? <p className="c-menu__note">已复制到剪贴板。</p> : null}
          {showProfileId && createdByProfileId ? (
            <p className="c-menu__note c-mono">{createdByProfileId}</p>
          ) : null}
          {deletable ? (
            <>
              <DashboardActionMenuSeparator />
              <DashboardActionMenuItem
                className="c-menu__item--danger"
                onSelect={() => {
                  setDeleteError(null);
                  setDeleteOpen(true);
                }}
              >
                删除作品
              </DashboardActionMenuItem>
            </>
          ) : null}
        </DashboardActionMenu>
        {message ? (
          <p className="c-dashboard-message c-dashboard-message--error" role="alert">{message}</p>
        ) : null}
      </div>
      {rejection ? (
        <div className="c-dashboard-rejection">
          <div className="c-dashboard-rejection__head">
            <span className="c-dashboard-rejection__meta">
              驳回于 {formatRelativeTime(rejection.decidedAt)}
              <span className="c-faint">（{formatAbsoluteTime(rejection.decidedAt)}）</span>
            </span>
            {primaryAction?.kind === 'revise' ? renderPrimary(primaryAction) : null}
          </div>
          <p className="c-dashboard-rejection__reason">{rejection.reasonExcerpt}</p>
        </div>
      ) : null}
      <WorkshopModal open={!disabled && deleteOpen} onOpenChange={setDeleteOpen}>
        <WorkshopModalContent>
          <WorkshopOverlayHeader>
            <WorkshopModalTitle>删除作品？</WorkshopModalTitle>
            <WorkshopModalDescription>
              「{item.displayName || item.slug}」从未发布。删除后无法恢复，其作品ID会被释放，之后可以再次使用。
            </WorkshopModalDescription>
          </WorkshopOverlayHeader>
          <WorkshopOverlayBody>
            <p className="c-dashboard-dialog__id c-mono c-faint">作品编号：{item.packageId}</p>
            {deleteError ? (
              <p className="c-dashboard-message c-dashboard-message--error" role="alert">
                {deleteError}
              </p>
            ) : null}
          </WorkshopOverlayBody>
          <WorkshopOverlayFooter>
            <WorkshopModalClose asChild>
              <Button type="button" variant="outline">取消</Button>
            </WorkshopModalClose>
            <Button
              type="button"
              variant="destructive"
              disabled={disabled || pending === 'delete'}
              onClick={() => void removePackage()}
            >
              {pending === 'delete' ? '正在删除…' : '确认删除'}
            </Button>
          </WorkshopOverlayFooter>
        </WorkshopModalContent>
      </WorkshopModal>
    </>
  );
}
