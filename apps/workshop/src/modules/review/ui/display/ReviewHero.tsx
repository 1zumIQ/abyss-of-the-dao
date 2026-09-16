'use client';

import { PackageTypeBadge } from '@/modules/registry/ui/PackageTypeBadge';
import { PackageTags } from '@/modules/registry/ui/PackageTags';
import { RegistryBadge } from '@/modules/registry/ui/RegistryBadge';
import type { ReviewSubmissionDetailTransportV2 } from '@/modules/review/domain';
import { formatWorkshopDate } from './format';
import { ReviewIdentifier } from './ReviewIdentifier';

export interface ReviewHeroProps {
  submission: ReviewSubmissionDetailTransportV2['submission'];
  summary?: string;
  tags?: ReviewSubmissionDetailTransportV2['tags'];
  decision: ReviewSubmissionDetailTransportV2['decision'];
}

/**
 * 审核提交页头:与 package release 页的 c-pub-hero 同构。
 * review-package / review-version 锚点供校验定位深链使用。
 */
export function ReviewHero({
  decision,
  submission,
  summary,
  tags,
}: Readonly<ReviewHeroProps>) {
  const statusBadge = decision === null ? (
    <RegistryBadge tone="default">待审核</RegistryBadge>
  ) : decision.outcome === 'approved' ? (
    <RegistryBadge tone="secondary">已通过</RegistryBadge>
  ) : (
    <RegistryBadge tone="secondary">已驳回</RegistryBadge>
  );

  return (
    <header className="c-pub-hero">
      <div className="c-pub-hero__heading">
        <p className="c-pub-hero__kicker" aria-hidden="true">
          Workshop / Submission
        </p>
        <div className="c-pub-hero__identity">
          <div className="c-pub-hero__badges">
            <PackageTypeBadge type={submission.packageType ?? 'mod'} />
            <span id="review-version">
              <RegistryBadge tone="outline">v{submission.version}</RegistryBadge>
            </span>
            {statusBadge}
          </div>
          <p className="c-pub-hero__package-id" id="review-package">
            作品编号：<code>{submission.packageId}</code>
          </p>
          <p className="c-pub-hero__package-id">
            提交编号：<ReviewIdentifier value={submission.submissionId} />
          </p>
        </div>
        <h1 className="c-pub-hero__title">{submission.displayName}</h1>
        {summary && summary.length > 0 ? (
          <p className="c-pub-hero__summary">{summary}</p>
        ) : null}
        {tags && tags.length > 0 ? (
          <PackageTags tags={tags} />
        ) : null}
      </div>

      <div className="c-pub-hero__actions">
        <a className="c-button c-button--primary" href="#review-section-decision">
          前往审核决定
        </a>
      </div>

      <div className="c-pub-hero__meta">
        <span>
          所有者：
          {submission.owner
            ? submission.owner.kind === 'official'
              ? 'DaoYuan 官方'
              : submission.owner.publisherId
            : '未知'}
        </span>
        {submission.submittedAt ? (
          <time dateTime={submission.submittedAt}>
            提交于 {formatWorkshopDate(submission.submittedAt)}
          </time>
        ) : null}
      </div>
    </header>
  );
}
