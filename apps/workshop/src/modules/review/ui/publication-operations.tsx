'use client';

import type { ReactNode } from 'react';

import type {
  WorkshopPublicationOperationsData,
} from '@/modules/publication/domain/browser-transport';
import { reviewPublicationPagePath } from '@/modules/review/ui/routes';

import { ReviewBadge as Badge } from './display/ReviewBadge';
import {
  getPublicationExecutionAttention,
  getPublicationStatusPresentation,
  PublicationFailureNotice,
} from './display/PublicationFailureNotice';
import { formatAbsoluteTime, formatRelativeTime } from './display/format';
import { ReviewNavigationLink } from './review-navigation-link';

export function PublicationOperations({
  operations,
  hasPreviousPage,
  onNextPage,
  onPreviousPage,
  renderRetry,
}: Readonly<{
  operations: WorkshopPublicationOperationsData;
  hasPreviousPage: boolean;
  onNextPage: (() => void) | null;
  onPreviousPage: () => void;
  renderRetry: (operation: WorkshopPublicationOperationsData['items'][number]) => ReactNode;
}>) {
  return (
    <section aria-label="发布任务" className="c-panel c-review-section">
      <div className="c-panel__head c-review-section__head">
        <div>
          <h2 className="c-panel__title">发布任务</h2>
          <p className="c-panel__meta">等待、运行中及失败的发布会保留在这里。</p>
        </div>
      </div>
      <div className="c-panel__body">
        {operations.items.length === 0 ? (
          <p className="c-review-empty">当前没有需要关注的发布任务。</p>
        ) : (
          <ul className="c-rowlist">
            {operations.items.map((operation) => {
              const attention = getPublicationExecutionAttention(operation);
              const displayFailure = operation.failure ?? attention;
              const presentation = getPublicationStatusPresentation(
                operation.status,
                attention,
              );
              return (
                <li className="c-rowlist__row" key={operation.releasePublicationId}>
                  <div className="c-review-row__main">
                    <div className="c-review-row__title">
                      <h3 className="c-review-row__name">
                        {operation.packageId}@{operation.version}
                      </h3>
                      <Badge variant={presentation.variant}>{presentation.label}</Badge>
                    </div>
                    <p className="c-review-row__id c-mono c-truncate">
                      {operation.releasePublicationId}
                    </p>
                    <p className="c-panel__meta" title={formatAbsoluteTime(operation.updatedAt)}>
                      更新于 {formatRelativeTime(operation.updatedAt)}
                    </p>
                    {displayFailure ? (
                      <PublicationFailureNotice
                        failure={displayFailure}
                      />
                    ) : null}
                  </div>
                  <div className="c-review-row__actions">
                    <ReviewNavigationLink
                      className="c-button c-button--outline"
                      href={reviewPublicationPagePath(operation.releasePublicationId)}
                    >
                      查看详情
                    </ReviewNavigationLink>
                    {renderRetry(operation)}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {hasPreviousPage || onNextPage ? (
          <nav aria-label="发布任务分页" className="c-review-pagination">
            {hasPreviousPage ? (
              <button
                className="c-button c-button--outline"
                onClick={onPreviousPage}
                type="button"
              >
                上一页
              </button>
            ) : null}
            {onNextPage ? (
              <button
                className="c-button c-button--outline"
                onClick={onNextPage}
                type="button"
              >
                下一页
              </button>
            ) : null}
          </nav>
        ) : null}
      </div>
    </section>
  );
}
