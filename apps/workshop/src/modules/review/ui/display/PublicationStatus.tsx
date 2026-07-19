import { ReviewBadge as Badge } from './ReviewBadge';

import type { ReviewPublicationView } from '../contracts';
import { formatWorkshopDate } from './format';
import styles from './display.module.css';

export interface PublicationStatusProps {
  publication: ReviewPublicationView;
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
  source_integrity: '冻结来源完整性',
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

export function PublicationStatus({ publication }: PublicationStatusProps) {
  const presentation = statusPresentation[publication.status];
  const visibleAttemptOffset = publication.attemptCount - publication.attempts.length;

  return (
    <section className={styles.section} aria-labelledby="review-publication-title">
      <div className={styles.sectionHeading}>
        <div>
          <p className={styles.eyebrow}>Durable publication</p>
          <h2 id="review-publication-title">发布状态</h2>
        </div>
        <div className={styles.badgeRow}>
          <Badge variant={presentation.variant}>{presentation.label}</Badge>
          {publication.canRetry ? <Badge variant="outline">允许重试</Badge> : null}
        </div>
      </div>

      <dl className={styles.factGrid}>
        <div>
          <dt>目标包</dt>
          <dd><code>{publication.packageId}@{publication.version}</code></dd>
        </div>
        <div>
          <dt>发布记录</dt>
          <dd><code>{publication.releasePublicationId}</code></dd>
        </div>
        <div>
          <dt>创建时间</dt>
          <dd>
            <time dateTime={publication.createdAt}>
              {formatWorkshopDate(publication.createdAt)}
            </time>
          </dd>
        </div>
        <div>
          <dt>更新时间</dt>
          <dd>
            <time dateTime={publication.updatedAt}>
              {formatWorkshopDate(publication.updatedAt)}
            </time>
          </dd>
        </div>
        {publication.releaseId ? (
          <div>
            <dt>正式版本</dt>
            <dd><code>{publication.releaseId}</code></dd>
          </div>
        ) : null}
      </dl>

      <div className={styles.subsectionHeading}>
        <h3>发布尝试</h3>
        <Badge variant="outline">{publication.attemptCount} 次</Badge>
      </div>
      {publication.attempts.length === 0 ? (
        <p className={styles.empty}>尚未登记发布尝试。</p>
      ) : (
        <>
          {publication.attemptCount > publication.attempts.length ? (
            <p className={styles.securityNote}>
              当前展示最近 {publication.attempts.length} 次尝试；数据库共记录{' '}
              {publication.attemptCount} 次。
            </p>
          ) : null}
          <ol className={styles.attemptList}>
            {publication.attempts.map((attempt, index) => {
              const attemptPresentation = statusPresentation[attempt.status];
              return (
                <li className={styles.attempt} key={attempt.attemptId}>
                  <div className={styles.attemptMarker} aria-hidden="true">
                    {visibleAttemptOffset + index + 1}
                  </div>
                  <div>
                    <div className={styles.attemptHeading}>
                      <Badge variant={attemptPresentation.variant}>
                        {attemptPresentation.label}
                      </Badge>
                      <span>{attempt.reason === 'initial' ? '首次尝试' : '人工重试'}</span>
                    </div>
                    <code className={styles.breakableCode}>{attempt.attemptId}</code>
                    <dl className={styles.attemptFacts}>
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
                      <div className={styles.failure}>
                        <strong>{attempt.failure.safeMessage}</strong>
                        <code>{attempt.failure.code}</code>
                        <span>
                          {failureClassificationLabels[attempt.failure.classification]} ·{' '}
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
    </section>
  );
}
