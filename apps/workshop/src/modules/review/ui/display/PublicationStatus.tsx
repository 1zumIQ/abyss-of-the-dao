import type { ReactNode } from 'react';

import { ReviewBadge as Badge } from './ReviewBadge';

import type { WorkshopPublicationStatusDataV1 } from '@/modules/publication/domain/browser-transport';
import { formatWorkshopDate } from './format';

export interface PublicationStatusProps {
  publication: WorkshopPublicationStatusDataV1;
  children?: ReactNode;
}

const statusPresentation = {
  pending: { label: '等待发布', variant: 'outline' },
  running: { label: '发布中', variant: 'secondary' },
  failed: { label: '发布失败', variant: 'destructive' },
  succeeded: { label: '发布成功', variant: 'secondary' },
} as const;

const failureClassificationLabels = Object.freeze({
  workflow_start: '工作流启动',
  configuration: '发布配置',
  source_integrity: '来源内容完整性',
  content_build: '内容构建',
  artifact_build: '发布物构建',
  signing: '签名',
  object_write: '对象写入',
  object_verification: '对象复验',
  finalization: '最终确认',
  publication_terminated: '发布已终止',
  cleanup: '清理',
  infrastructure: '基础设施',
});

export function PublicationStatus({ publication, children }: PublicationStatusProps) {
  const presentation = statusPresentation[publication.status];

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
          {publication.releaseId ? (
            <div className="c-facts__row">
              <dt>正式版本</dt>
              <dd><code className="c-mono">{publication.releaseId}</code></dd>
            </div>
          ) : null}
        </dl>

        {children}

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
                  当前展示最近 {publication.attempts.length} 次尝试;数据库共记录{' '}
                  {publication.attemptCount} 次。
                </p>
              ) : null}
              <ol className="c-review-attempts">
                {publication.attempts.map((attempt) => {
                  const attemptPresentation = statusPresentation[attempt.status];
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
                          <div className="c-review-failure">
                            <strong>{attempt.failure.safeMessage}</strong>
                            <span className="c-review-failure__meta">
                              <code className="c-mono">{attempt.failure.code}</code>
                              {' · '}
                              {failureClassificationLabels[attempt.failure.classification]}
                              {' · '}
                              {attempt.failure.retryable ? '可重试' : '不可重试'}
                            </span>
                          </div>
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
