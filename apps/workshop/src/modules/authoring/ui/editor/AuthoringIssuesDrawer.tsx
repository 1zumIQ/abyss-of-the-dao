'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useMemo, useState } from 'react';

import {
  WorkshopNavigationLink,
} from '@/modules/shell/ui';
import {
  WorkshopDrawer,
  WorkshopDrawerClose,
  WorkshopDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopDrawerTrigger,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import { EDITOR_SECTIONS, editorSectionForLocator, validationLocatorPath } from '../routes';
import { useDraftCoordinatorSelector } from '../state';
import { useAuthoringValidation, type AuthoringIssue } from './AuthoringIssues';
import {
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from './authoring-validation-state';
import { locatorLinkLabel } from './issue-presentation';

const SEVERITY_COPY = { error: '错误', warning: '警告', info: '提示' } as const;

function IssuesIcon() {
  return (
    <svg
      className="c-ed-topbar__issues-icon"
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      aria-hidden="true"
    >
      <circle cx="8" cy="8" r="5.75" stroke="currentColor" strokeWidth="1.5" />
      <path
        d="M8 4.75v3.5m0 2.5h.01"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}

function CompactIssuesIndicator({
  count,
  mobileShell,
}: {
  count: number;
  mobileShell: boolean;
}) {
  if (mobileShell) {
    return (
      <>
        <IssuesIcon />
        {count > 0 ? (
          <Badge
            variant="secondary"
            className="c-mobile-topbar__action-badge"
            aria-hidden="true"
          >
            {count}
          </Badge>
        ) : null}
      </>
    );
  }

  return (
    <>
      <IssuesIcon />
      <span className="c-ed-topbar__issues-value" aria-hidden="true">
        {count > 0 ? count : null}
        <span className="c-ed-topbar__issues-label">
          {count > 0 ? ' 个问题' : '暂无问题'}
        </span>
      </span>
    </>
  );
}

function validationStatus(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): string {
  if (!validation) return '还没有进行完整检查';
  if (validation.purpose === 'submission_evidence') return '提交时的检查结果（只读）';
  if (validation.status === 'queued') return '正在等待检查';
  if (validation.status === 'running') return '正在检查';
  if (validation.status === 'failed') return `检查未完成：${validation.failure.message}`;
  if (isAuthoringValidationStale(validation, currentRevision)) return '内容已更改，需要重新检查';
  return validation.summary.gate === 'passed' ? '当前内容已通过检查' : '当前内容还有问题';
}

function IssueRow({ draftId, issue }: { draftId: string; issue: AuthoringIssue }) {
  return (
    <li className="c-ed-issues__item" data-issue-code={issue.code}>
      <div className="c-ed-issues__meta">
        <Badge variant={issue.severity === 'error' ? 'destructive' : 'outline'}>
          {SEVERITY_COPY[issue.severity]}
        </Badge>
        {issue.source === 'review' ? <Badge variant="outline">人工审核</Badge> : null}
        {!issue.currentForFields && issue.source === 'validation' ? (
          <Badge variant="outline">结果已过期</Badge>
        ) : null}
      </div>
      <p className="c-ed-issues__message">{issue.message}</p>
      <WorkshopDrawerClose asChild>
        <WorkshopNavigationLink
          className="c-ed-issues__link"
          href={validationLocatorPath(draftId, issue.locator)}
        >
          前往{locatorLinkLabel(issue.locator)}
        </WorkshopNavigationLink>
      </WorkshopDrawerClose>
    </li>
  );
}

export interface AuthoringIssuesDrawerProps {
  draftId: string;
  /** Trigger presentation for the editor sidebar, tablet toolbar, or shared mobile shell. */
  appearance?: 'default' | 'compact' | 'mobile-shell';
}

/** 「N 个问题」入口 + 右侧问题抽屉，按编辑区分组展示。 */
export function AuthoringIssuesDrawer({
  draftId,
  appearance = 'default',
}: AuthoringIssuesDrawerProps) {
  const mobileShell = appearance === 'mobile-shell';
  const compact = appearance !== 'default';
  const [open, setOpen] = useState(false);
  const revision = useDraftCoordinatorSelector((snapshot) => snapshot.revision);
  const {
    issues,
    validation,
    findings,
    nextOffset,
    totalFindings,
    loadingMore,
    loadError,
    loadMoreFindings,
  } = useAuthoringValidation();
  const stale = isAuthoringValidationStale(validation, revision);
  const triggerLabel = issues.length > 0 ? `${issues.length} 个问题` : '暂无问题';
  const triggerClassName = mobileShell
    ? 'c-mobile-topbar__action c-ed-mobile-chrome__issues'
    : compact
      ? 'c-ed-topbar__issues'
      : 'c-ed-issues-trigger';
  const triggerSize = mobileShell ? 'icon' : compact ? 'sm' : 'default';
  const groups = useMemo(
    () => EDITOR_SECTIONS
      .map((section) => ({
        section,
        items: issues.filter((issue) => editorSectionForLocator(issue.locator) === section.id),
      }))
      .filter((group) => group.items.length > 0),
    [issues],
  );

  return (
    <WorkshopDrawer open={open} onOpenChange={setOpen}>
      <WorkshopDrawerTrigger asChild>
        <Button
          type="button"
          variant={compact ? 'ghost' : 'outline'}
          size={triggerSize}
          className={triggerClassName}
          aria-label={compact ? triggerLabel : undefined}
          title={compact ? triggerLabel : undefined}
          data-has-issues={issues.length > 0 ? 'true' : 'false'}
          disabled={issues.length === 0}
        >
          {compact ? (
            <CompactIssuesIndicator count={issues.length} mobileShell={mobileShell} />
          ) : triggerLabel}
        </Button>
      </WorkshopDrawerTrigger>
      <WorkshopDrawerContent
        className="c-ed-issues"
        aria-label="问题清单"
        closeLabel="关闭问题清单"
      >
        <WorkshopOverlayHeader>
          <WorkshopDrawerTitle>问题清单</WorkshopDrawerTitle>
          <WorkshopDrawerDescription>
            {validationStatus(validation, revision)}
          </WorkshopDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody className="c-ed-issues__body">
          {stale ? (
            <p className="c-ed-note c-ed-note--warning" role="status">
              内容已在最近一次检查后发生变化，请到「版本与提交」重新检查。
            </p>
          ) : null}
          {groups.length === 0 ? (
            <div className="c-empty">
              <p className="c-empty__title">当前没有校验问题</p>
            </div>
          ) : (
            groups.map(({ section, items }) => (
              <section className="c-ed-issues__group" key={section.id}>
                <h3 className="c-section-label">{section.label}</h3>
                <ul className="c-ed-issues__list">
                  {items.map((issue) => (
                    <IssueRow draftId={draftId} issue={issue} key={issue.id} />
                  ))}
                </ul>
              </section>
            ))
          )}
          {loadError ? (
            <p className="c-ed-issues__error" role="alert">{loadError}</p>
          ) : null}
          {nextOffset !== null ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={loadingMore}
              onClick={() => void loadMoreFindings()}
            >
              {loadingMore ? '正在载入…' : `载入其余问题（已显示 ${findings.length} / ${totalFindings}）`}
            </Button>
          ) : null}
        </WorkshopOverlayBody>
      </WorkshopDrawerContent>
    </WorkshopDrawer>
  );
}
