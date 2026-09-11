'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';

import type { WorkshopDraftResolutionPreviewAttemptV1 } from '@/modules/authoring/domain';
import { LoadingIcon } from '@/modules/shell/ui/LoadingIcon';
import { WorkshopDataError } from '@/modules/client-data';

import { presentWorkshopAuthoringFailure } from '../../api/request';
import { useDraftResolutionPreviewProjection } from '../data/relations-data';

type ResolvedAttempt = Extract<WorkshopDraftResolutionPreviewAttemptV1, { status: 'resolved' }>;

export function DependencyPathList({
  path,
}: Readonly<{
  path: readonly Readonly<{ declaredById: string; targetId: string; range: string }>[];
}>) {
  return (
    <ol className="c-relations-path">
      {path.map(({ declaredById, targetId, range }) => (
        <li key={`${declaredById}:${targetId}:${range}`}>
          <code>{declaredById}</code>
          <span aria-hidden="true">→</span>
          <code>{targetId}</code>
          <span className="c-relations-path__range">{range}</span>
        </li>
      ))}
    </ol>
  );
}

const ISSUE_COPY: Readonly<Record<string, string>> = {
  CORE_VERSION_UNSUPPORTED: '核心版本不受支持',
  REQUESTED_PACKAGE_UNAVAILABLE: '目标作品不可用',
  PINNED_RELEASE_UNAVAILABLE: '固定版本不可用',
  RETAINED_RELEASE_UNAVAILABLE: '已安装版本不可继续保留',
  PACKAGE_EXCLUDED: '依赖目标已被排除',
  REPLACEABLE_COMPONENT_GROUP_INVALID: '可替换组件组无效',
  DEPENDENCY_TARGET_UNAVAILABLE: '缺少依赖目标',
  DEPENDENCY_RANGE_UNSATISFIED: '没有版本满足依赖范围',
  NO_COMPATIBLE_RELEASE: '没有兼容的正式版本',
  NODE_CONFLICT: '依赖图存在冲突',
  DEPENDENCY_CYCLE: '依赖图存在循环',
  CORE_UNREACHABLE: '缺少通往道渊核心的依赖',
};

function ResolvedAttemptDetails({ attempt }: { attempt: ResolvedAttempt }) {
  return (
    <div className="c-relations-attempt__details">
      <details>
        <summary>
          依赖检查详情 · {attempt.loadOrder.length} 项内容，{attempt.dependencyDeclarations.length} 条依赖
        </summary>
        <strong>道渊核心依赖路径</strong>
        <DependencyPathList path={attempt.dependencyPath} />
        <div className="c-relations-graph">
          <div>
            <strong>生效顺序</strong>
            <ol>
              {attempt.loadOrder.map(({ id, kind }) => (
                <li key={`${kind}:${id}`}>
                  <code>{id}</code>
                  <span>{kind === 'component' ? '系统组件' : '作品'}</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <strong>生效的依赖</strong>
            <ul>
              {attempt.dependencyDeclarations.map(({ declaredById, targetId, range }) => (
                <li key={`${declaredById}:${targetId}:${range}`}>
                  <code>{declaredById} → {targetId}</code>
                  <span>{range}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </details>
    </div>
  );
}

export function RelationsPreview({
  draftId,
  revision,
  dependencyCount,
  conflictCount,
}: Readonly<{
  draftId: string;
  revision: number | null;
  dependencyCount: number;
  conflictCount: number;
}>) {
  const previewState = useDraftResolutionPreviewProjection(draftId, revision);
  const projectionSafe = revision !== null;
  const checking = previewState.isLoading || previewState.isValidating;
  const preview = projectionSafe && !previewState.error
    && previewState.data?.revision === revision
    ? previewState.data
    : undefined;
  const status = !projectionSafe ? '等待保存'
    : checking ? '检查中'
      : previewState.error ? '检查暂不可用'
        : preview ? preview.resolvable ? '检查通过' : '存在问题' : '等待检查';
  const previewMessage = !projectionSafe ? '修改保存后将自动更新检查结果。'
    : checking ? '正在读取已发布内容，检查依赖与版本兼容性…'
      : previewState.error instanceof WorkshopDataError && previewState.error.status === 422
      ? '草稿仍有未完成字段；补全并保存后会重新检查。'
      : previewState.error
        ? presentWorkshopAuthoringFailure(previewState.error, '暂时无法检查依赖，请稍后重试。')
        : null;

  return (
    <section aria-labelledby="relations-preview-title" className="c-panel c-relations-preview">
      <div className="c-panel__head">
        <h3 className="c-panel__title" id="relations-preview-title">依赖检查</h3>
        <Badge variant={preview?.resolvable ? 'default' : 'outline'} aria-busy={checking}>
          {checking ? <LoadingIcon data-icon="inline-start" /> : null}
          {status}
        </Badge>
      </div>
      <div className="c-panel__body c-relations-preview__body">
        <p className="c-relations-preview__summary">
          当前直接声明 {dependencyCount} 项依赖、{conflictCount} 项冲突。
          保存后自动检查依赖是否齐全、版本是否兼容。
        </p>
        {previewMessage && !preview ? (
          <p className="c-relations-preview__summary" role="status">{previewMessage}</p>
        ) : null}
        {projectionSafe && previewState.error ? (
          <Button disabled={checking} onClick={() => { void previewState.mutate().catch(() => undefined); }} size="sm" type="button" variant="outline">
            重试检查
          </Button>
        ) : null}
        {preview ? (
          <>
            <p className="c-relations-preview__cores">
              兼容的道渊核心版本：
              <code>{preview.compatibleCoreVersions.length > 0
                ? preview.compatibleCoreVersions.join('、')
                : '无'}</code>
            </p>
            <ol className="c-relations-attempts">
              {preview.attempts.map((attempt) => (
                <li className="c-relations-attempt" data-status={attempt.status} key={attempt.coreVersion}>
                  <div className="c-relations-attempt__head">
                    <strong>道渊核心 {attempt.coreVersion}</strong>
                    <Badge variant={attempt.status === 'resolved' ? 'default' : 'destructive'}>
                      {attempt.status === 'resolved' ? '已验证' : `${attempt.issues.length} 项问题`}
                    </Badge>
                  </div>
                  {attempt.status === 'failed' ? (
                    <ul className="c-relations-attempt__issues">
                      {attempt.issues.map((issue, issueIndex) => (
                        <li key={`${issue.code}:${issueIndex}`}>
                          <strong>{ISSUE_COPY[issue.code] ?? issue.code}</strong>
                          <span>{issue.message}</span>
                          {issue.dependencyPath.length > 0 ? (
                            <code>
                              {issue.dependencyPath.map(({ declaredById, targetId, range }) => (
                                `${declaredById} → ${targetId} ${range}`
                              )).join(' · ')}
                            </code>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : <ResolvedAttemptDetails attempt={attempt} />}
                </li>
              ))}
            </ol>
          </>
        ) : null}
      </div>
    </section>
  );
}
