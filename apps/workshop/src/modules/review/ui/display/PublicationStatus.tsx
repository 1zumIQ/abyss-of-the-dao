'use client';

import type { ReactNode } from 'react';

import { ReviewBadge as Badge } from './ReviewBadge';

import type { WorkshopPublicationStatusDataV1 } from '@/modules/publication/domain/browser-transport';
import {
  getPublicationExecutionAttention,
  getPublicationStatusPresentation,
  PublicationFailureNotice,
} from './PublicationFailureNotice';
import { formatWorkshopDate } from './format';

export interface PublicationStatusProps {
  publication: WorkshopPublicationStatusDataV1;
  children?: ReactNode;
}

export function PublicationStatus({ publication, children }: PublicationStatusProps) {
  const executionAttention = getPublicationExecutionAttention(publication);
  const presentation = getPublicationStatusPresentation(
    publication.status,
    executionAttention,
  );

  return (
    <section
      aria-labelledby="review-publication-title"
      className="c-panel c-review-section"
      id="review-section-publication"
    >
      <div className="c-panel__head c-review-section__head">
        <h2 className="c-panel__title" id="review-publication-title">发布状态</h2>
        <div className="c-review-section__badges">
          <Badge variant={presentation.variant}>{presentation.label}</Badge>
          {publication.canRetry ? <Badge variant="outline">允许重试</Badge> : null}
        </div>
      </div>

      <div className="c-panel__body c-review-section__body">
        <dl className="c-facts">
          <div className="c-facts__row">
            <dt>目标包</dt>
            <dd><code className="c-mono">{publication.packageId}@{publication.version}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>发布记录</dt>
            <dd><code className="c-mono">{publication.releasePublicationId}</code></dd>
          </div>
          <div className="c-facts__row">
            <dt>创建时间</dt>
            <dd>
              <time dateTime={publication.createdAt}>
                {formatWorkshopDate(publication.createdAt)}
              </time>
            </dd>
          </div>
          <div className="c-facts__row">
            <dt>更新时间</dt>
            <dd>
              <time dateTime={publication.updatedAt}>
                {formatWorkshopDate(publication.updatedAt)}
              </time>
            </dd>
          </div>
          {publication.retryAvailableAt ? (
            <div className="c-facts__row">
              <dt>可重试时间</dt>
              <dd>
                <time aria-label="可重试时间" dateTime={publication.retryAvailableAt}>
                  {formatWorkshopDate(publication.retryAvailableAt)}
                </time>
              </dd>
            </div>
          ) : null}
          {publication.releaseId ? (
            <div className="c-facts__row">
              <dt>正式版本</dt>
              <dd><code className="c-mono">{publication.releaseId}</code></dd>
            </div>
          ) : null}
        </dl>

        {children}

        {executionAttention ? (
          <PublicationFailureNotice failure={executionAttention} />
        ) : null}

        <div className="c-review-subsection">
          <div className="c-review-subsection__head">
            <h3>尝试历史</h3>
            <Badge variant="outline">{publication.attemptCount} 次</Badge>
          </div>
          {publication.attempts.length === 0 ? (
            <p className="c-review-empty">尚未登记发布尝试。</p>
          ) : (
            <>
              {publication.attemptCount > publication.attempts.length ? (
                <p className="c-review-note">
                  当前展示最近 {publication.attempts.length} 次尝试;共记录{' '}
                  {publication.attemptCount} 次。
                </p>
              ) : null}
              <ol className="c-review-attempts">
                {publication.attempts.map((attempt) => {
                  const attemptPresentation = getPublicationStatusPresentation(
                    attempt.status,
                    attempt.status === 'running' ? executionAttention : null,
                  );
                  return (
                    <li className="c-review-attempt" key={attempt.attemptId}>
                      <div className="c-review-attempt__marker" aria-hidden="true">
                        <span
                          className="c-review-attempt__dot"
                          data-state={attempt.status}
                        />
                      </div>
                      <div className="c-review-attempt__body">
                        <div className="c-review-attempt__head">
                          <Badge variant={attemptPresentation.variant}>
                            {attemptPresentation.label}
                          </Badge>
                          <span className="c-review-attempt__reason">
                            {attempt.reason === 'initial' ? '首次尝试' : '人工重试'}
                          </span>
                        </div>
                        <code className="c-mono c-faint">{attempt.attemptId}</code>
                        <dl className="c-review-attempt__facts">
                          <div>
                            <dt>发起</dt>
                            <dd>
                              <time dateTime={attempt.createdAt}>
                                {formatWorkshopDate(attempt.createdAt)}
                              </time>
                            </dd>
                          </div>
                          {attempt.startedAt ? (
                            <div>
                              <dt>开始</dt>
                              <dd>
                                <time dateTime={attempt.startedAt}>
                                  {formatWorkshopDate(attempt.startedAt)}
                                </time>
                              </dd>
                            </div>
                          ) : null}
                          {attempt.finishedAt ? (
                            <div>
                              <dt>结束</dt>
                              <dd>
                                <time dateTime={attempt.finishedAt}>
                                  {formatWorkshopDate(attempt.finishedAt)}
                                </time>
                              </dd>
                            </div>
                          ) : null}
                        </dl>
                        {attempt.failure ? (
                          <PublicationFailureNotice failure={attempt.failure} />
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
