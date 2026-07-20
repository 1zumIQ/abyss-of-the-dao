'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import {
  Sheet,
  SheetClose,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from '@daoyuan/ui/sheet';
import Link from 'next/link';
import { useMemo, useState } from 'react';

import { EDITOR_SECTIONS, editorSectionForLocator, validationLocatorPath } from '../routes';
import { useDraftCoordinatorSnapshot } from '../state';
import { useAuthoringValidation, type AuthoringIssue } from './AuthoringIssues';
import {
  isAuthoringValidationStale,
  type AuthoringValidationView,
} from './authoring-validation-state';
import { locatorLinkLabel } from './issue-presentation';

const SEVERITY_COPY = { error: '错误', warning: '警告', info: '提示' } as const;

function validationStatus(
  validation: AuthoringValidationView | null,
  currentRevision: number,
): string {
  if (!validation) return '尚未运行完整校验';
  if (validation.purpose === 'submission_evidence') return '不可变的提交校验证据';
  if (validation.status === 'queued') return '完整校验已排队';
  if (validation.status === 'running') return '正在运行完整校验';
  if (validation.status === 'failed') return `校验未完成：${validation.failure.message}`;
  if (isAuthoringValidationStale(validation, currentRevision)) return '完整校验报告已过期';
  return validation.summary.gate === 'passed' ? '当前完整校验已通过' : '当前完整校验未通过';
}

function IssueRow({ draftId, issue }: { draftId: string; issue: AuthoringIssue }) {
  return (
    <li className="c-ed-issues__item">
      <div className="c-ed-issues__meta">
        <Badge variant={issue.severity === 'error' ? 'destructive' : 'outline'}>
          {SEVERITY_COPY[issue.severity]}
        </Badge>
        {issue.source === 'review' ? <Badge variant="outline">人工审核</Badge> : null}
      </div>
      <p className="c-ed-issues__message">{issue.message}</p>
      <p className="c-ed-issues__code">
        {issue.code}
        {!issue.currentForFields && issue.source === 'validation' ? ' · 已过期' : ''}
      </p>
      <SheetClose asChild>
        <Link
          className="c-ed-issues__link"
          href={validationLocatorPath(draftId, issue.locator)}
        >
          {locatorLinkLabel(issue.locator)}
        </Link>
      </SheetClose>
    </li>
  );
}

export interface AuthoringIssuesDrawerProps {
  draftId: string;
  /** Compact trigger styling for the narrow top bar on small viewports. */
  compact?: boolean;
}

/** 「N 个问题」 trigger + right-side sheet listing issues grouped by section. */
export function AuthoringIssuesDrawer({ draftId, compact = false }: AuthoringIssuesDrawerProps) {
  const [open, setOpen] = useState(false);
  const coordinator = useDraftCoordinatorSnapshot();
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
  const stale = isAuthoringValidationStale(validation, coordinator.revision);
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
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size={compact ? 'sm' : 'default'}
          className={compact ? undefined : 'c-ed-issues-trigger'}
          disabled={issues.length === 0}
        >
          {issues.length > 0 ? `${issues.length} 个问题` : '暂无问题'}
        </Button>
      </SheetTrigger>
      <SheetContent side="right" className="c-ed-issues" aria-label="问题清单">
        <SheetHeader className="c-ed-issues__head">
          <SheetTitle>问题清单</SheetTitle>
          <SheetDescription>
            {validationStatus(validation, coordinator.revision)}
          </SheetDescription>
        </SheetHeader>
        {stale ? (
          <p className="c-ed-note c-ed-note--warning" role="status">
            内容已在最近一次校验后发生变化，建议到「版本与提交」重新校验。
          </p>
        ) : null}
        <div className="c-ed-issues__body">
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
        </div>
      </SheetContent>
    </Sheet>
  );
}
