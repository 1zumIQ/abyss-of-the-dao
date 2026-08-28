import {
  publicationAttemptLeaseExpiredFailureV1,
} from '@/modules/publication/domain/attempt';
import type {
  PublicationFailureV1,
} from '@/modules/publication/domain/shared';

const statusPresentation = Object.freeze({
  pending: { label: '等待发布', variant: 'outline' },
  running: { label: '发布中', variant: 'secondary' },
  failed: { label: '发布失败', variant: 'destructive' },
  succeeded: { label: '发布成功', variant: 'secondary' },
} as const);

const interruptedPresentation = Object.freeze({
  label: '等待重试',
  variant: 'destructive',
} as const);

const failureClassificationLabels: Readonly<
Record<PublicationFailureV1['classification'], string>
> = Object.freeze({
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

type PublicationPresentationStatus = keyof typeof statusPresentation;

export function getPublicationExecutionAttention(publication: Readonly<{
  status: PublicationPresentationStatus;
  canRetry: boolean;
  retryAvailableAt: string | null;
}>): PublicationFailureV1 | null {
  return publication.status === 'running'
    && (publication.canRetry || publication.retryAvailableAt !== null)
    ? publicationAttemptLeaseExpiredFailureV1
    : null;
}

export function getPublicationStatusPresentation(
  status: PublicationPresentationStatus,
  attention: PublicationFailureV1 | null,
) {
  return attention === null ? statusPresentation[status] : interruptedPresentation;
}

export function PublicationFailureNotice({
  failure,
}: Readonly<{ failure: PublicationFailureV1 }>) {
  return (
    <div className="c-review-failure" role="alert">
      <strong>{failure.safeMessage}</strong>
      <span className="c-review-failure__meta">
        <code className="c-mono">{failure.code}</code>
        {' · '}
        {failureClassificationLabels[failure.classification]}
        {' · '}
        {failure.retryable ? '可重试' : '不可重试'}
      </span>
    </div>
  );
}
