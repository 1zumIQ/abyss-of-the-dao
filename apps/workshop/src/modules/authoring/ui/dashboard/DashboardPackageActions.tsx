'use client';

import { Button } from '@daoyuan/ui/button';
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@daoyuan/ui/dialog';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type MouseEvent } from 'react';

import type {
  WorkshopAuthoringDashboardActionV1,
  WorkshopAuthoringDashboardPackageV1,
} from '@/modules/authoring/domain';
import { packagePageRoute } from '@/modules/registry/domain';

import {
  createNextVersionDraft,
  createRejectedRevision,
  deleteUnpublishedPackage,
  getSubmissionRejection,
} from '../api';
import { draftEditorPath } from '../routes';
import { formatAbsoluteTime, formatRelativeTime } from './format';

type PendingAction = 'next_version' | 'revise' | 'delete' | null;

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
  next_version: '创建下一版本',
};

function closeMenu(event: MouseEvent<HTMLElement>) {
  event.currentTarget.closest('details')?.removeAttribute('open');
}

export interface DashboardPackageActionsProps {
  item: WorkshopAuthoringDashboardPackageV1;
}

export function DashboardPackageActions({ item }: DashboardPackageActionsProps) {
  const router = useRouter();
  const [pending, setPending] = useState<PendingAction>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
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
      const rejectionDetails = await getSubmissionRejection(submissionId);
      const draft = await createRejectedRevision(
        submissionId,
        rejectionDetails.revisionCasToken,
      );
      router.push(draftEditorPath(draft.draftId, 'basic'));
      router.refresh();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : '暂时无法创建修订草稿');
      setPending(null);
    }
  }

  async function removePackage() {
    setPending('delete');
    setDeleteError(null);
    try {
      await deleteUnpublishedPackage(item.packageRecordId);
      setDeleteOpen(false);
      router.refresh();
      setPending(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : '暂时无法删除草稿');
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
      <Button asChild size="sm">
        <a href={actionHref(action, item)}>{ACTION_LABELS[action.kind]}</a>
      </Button>
    );
  }

  return (
    <>
      <div className="c-dashboard-row__actions">
        {primaryAction && !primaryInRejection ? renderPrimary(primaryAction) : null}
        <details className="c-menu">
          <summary
            className="c-dashboard-menu-trigger"
            aria-label={`${item.displayName || item.slug} 的更多操作`}
          >
            •••
          </summary>
          <div className="c-menu__panel">
            {item.latestRelease ? (
              <Link
                className="c-menu__item"
                href={packagePageRoute(item.packageId)}
                onClick={closeMenu}
              >
                查看公开页
              </Link>
            ) : (
              <button className="c-menu__item" type="button" disabled>
                查看公开页（尚未发布）
              </button>
            )}
            {nextVersionAction && item.stage === 'published' ? (
              <button
                className="c-menu__item"
                type="button"
                disabled={pending !== null}
                onClick={(event) => {
                  closeMenu(event);
                  void nextVersion(nextVersionAction.packageRecordId);
                }}
              >
                {pending === 'next_version' ? '正在创建…' : '创建下一版本'}
              </button>
            ) : null}
            {createdByProfileId ? (
              <button
                className="c-menu__item"
                type="button"
                onClick={() => void copyProfileId(createdByProfileId)}
              >
                复制创建者档案 ID
              </button>
            ) : null}
            {copied ? <p className="c-menu__note">已复制到剪贴板。</p> : null}
            {showProfileId && createdByProfileId ? (
              <p className="c-menu__note c-mono">{createdByProfileId}</p>
            ) : null}
            {deletable ? (
              <>
                <div className="c-menu__separator" role="separator" />
                <button
                  className="c-menu__item c-menu__item--danger"
                  type="button"
                  onClick={(event) => {
                    closeMenu(event);
                    setDeleteError(null);
                    setDeleteOpen(true);
                  }}
                >
                  删除草稿
                </button>
              </>
            ) : null}
          </div>
        </details>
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
      <Dialog open={deleteOpen} onOpenChange={setDeleteOpen}>
        <DialogContent>
          <DialogTitle>删除这份草稿？</DialogTitle>
          <DialogDescription className="c-dashboard-dialog__description">
            「{item.displayName || item.slug}」从未发布。删除后无法恢复，其技术名称会被释放，之后可以再次使用。
          </DialogDescription>
          <p className="c-dashboard-dialog__id c-mono c-faint">{item.packageId}</p>
          {deleteError ? (
            <p className="c-dashboard-message c-dashboard-message--error" role="alert">
              {deleteError}
            </p>
          ) : null}
          <div className="c-dashboard-dialog__actions">
            <DialogClose asChild>
              <Button type="button" variant="outline">取消</Button>
            </DialogClose>
            <Button
              type="button"
              variant="destructive"
              disabled={pending === 'delete'}
              onClick={() => void removePackage()}
            >
              {pending === 'delete' ? '正在删除…' : '确认删除'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
