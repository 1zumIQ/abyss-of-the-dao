'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import semver from 'semver';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  WorkshopAuthoringEditorRelationsV1,
  WorkshopDraftResolutionPreviewAttemptV1,
  WorkshopDraftResolutionPreviewV1,
} from '@/modules/authoring/domain';
import type { RegistryTargetV1 } from '@/modules/registry/domain';

import {
  getDraftResolutionPreview,
  getRelationsSection,
  saveRelationsSection,
  searchRegistryTargets,
  WorkshopAuthoringApiError,
} from '../../api';
import {
  DraftRevisionConflictError,
  useAutosave,
  useDraftSection,
} from '../../state';
import { focusEditorElement, relationRegionIdForPointer } from '../navigation';

type RelationsValue = Pick<WorkshopAuthoringEditorRelationsV1, 'dependencies' | 'conflicts'>;
type RelationKind = keyof RelationsValue;
type RangeMode = 'fixed' | 'compatible' | 'custom';
type RelationLocator = Readonly<{
  kind: 'dependency' | 'conflict';
  targetId: string;
}>;
type ResolvedAttempt = Extract<
  WorkshopDraftResolutionPreviewAttemptV1,
  { status: 'resolved' }
>;

function targetLabel(target: RegistryTargetV1): string {
  if (target.kind === 'component') return target.displayName;
  return target.latestRelease.displayName;
}

function latestVersion(target: RegistryTargetV1): string {
  return target.availableVersions[0];
}

export function RegistryTargetCoreDependencyPath({
  target,
}: Readonly<{ target: RegistryTargetV1 }>) {
  return (
    <div className="c-relation-picker__core-path">
      <strong>已知根依赖链路</strong>
      {target.knownCoreDependencyPath.length === 0 ? (
        <p><code>{target.targetId}</code> 已是 daoyuan.core 根节点。</p>
      ) : (
        <ol className="c-relation-resolution-path">
          {target.knownCoreDependencyPath.map(({ declaredById, targetId, range }) => (
            <li key={`${declaredById}:${targetId}:${range}`}>
              <code>{declaredById}</code>
              <span aria-hidden="true">→</span>
              <code>{targetId}</code>
              <span>{range}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function rangeFor(
  target: RegistryTargetV1,
  mode: RangeMode,
  custom: string,
  selectedVersion: string,
): string {
  if (mode === 'custom') return custom;
  const version = selectedVersion || latestVersion(target);
  return mode === 'compatible' ? `^${version}` : version;
}

export function relationFieldId(relation: RelationLocator): string {
  return `relation-${relation.kind}-${encodeURIComponent(relation.targetId)}`;
}

function sortedRelationEntries(record: Readonly<Record<string, string>>) {
  return Object.entries(record).sort(([left], [right]) => left.localeCompare(right));
}

export function relationsEqual(left: RelationsValue, right: RelationsValue): boolean {
  return (['dependencies', 'conflicts'] as const).every((kind) => {
    const leftEntries = sortedRelationEntries(left[kind]);
    const rightEntries = sortedRelationEntries(right[kind]);
    return leftEntries.length === rightEntries.length
      && leftEntries.every(([targetId, range], index) => (
        targetId === rightEntries[index]?.[0] && range === rightEntries[index]?.[1]
      ));
  });
}

const ISSUE_COPY: Readonly<Record<string, string>> = {
  CARD_NAME_UNRECOGNIZED: '无法识别道渊核心版本',
  CORE_VERSION_UNSUPPORTED: '核心版本不受支持',
  REQUESTED_PACKAGE_UNAVAILABLE: '目标 package 不可用',
  PINNED_RELEASE_UNAVAILABLE: '固定版本不可用',
  DEPENDENCY_TARGET_UNAVAILABLE: '缺少依赖目标',
  DEPENDENCY_RANGE_UNSATISFIED: '没有版本满足依赖范围',
  NO_COMPATIBLE_RELEASE: '没有兼容的正式版本',
  NODE_CONFLICT: '依赖图存在冲突',
  DEPENDENCY_CYCLE: '依赖图存在循环',
  CORE_UNREACHABLE: '无法到达 daoyuan.core',
  ENTRY_STATE_MISMATCH: '条目策略不兼容',
};

function ResolvedAttemptDetails({ attempt }: { attempt: ResolvedAttempt }) {
  return (
    <div className="c-relation-resolution-attempt__details">
      <div>
        <strong>实际核心路径</strong>
        <ol className="c-relation-resolution-path">
          {attempt.dependencyPath.map(({ declaredById, targetId, range }) => (
            <li key={`${declaredById}:${targetId}:${range}`}>
              <code>{declaredById}</code>
              <span aria-hidden="true">→</span>
              <code>{targetId}</code>
              <span>{range}</span>
            </li>
          ))}
        </ol>
      </div>
      <details>
        <summary>
          权威解析图 · {attempt.loadOrder.length} 个节点，{attempt.dependencyDeclarations.length} 条边
        </summary>
        <div className="c-relation-resolution-graph">
          <div>
            <strong>加载顺序</strong>
            <ol>
              {attempt.loadOrder.map(({ id, kind }) => (
                <li key={`${kind}:${id}`}>
                  <code>{id}</code>
                  <span>{kind === 'component' ? '内置组件' : 'Package'}</span>
                </li>
              ))}
            </ol>
          </div>
          <div>
            <strong>活动依赖声明</strong>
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

export interface RelationsEditorProps {
  initial: WorkshopAuthoringEditorRelationsV1;
  initialPreview: WorkshopDraftResolutionPreviewV1 | null;
  editable: boolean;
  packageId: string;
  focusPointer?: string | null;
  focusRelation?: RelationLocator | null;
}

export function RelationsEditor({
  editable,
  focusPointer = null,
  focusRelation = null,
  initial,
  initialPreview,
  packageId,
}: RelationsEditorProps) {
  const [preview, setPreview] = useState(initialPreview);
  const [previewMessage, setPreviewMessage] = useState<string | null>(
    initialPreview ? null : '草稿仍有未完成字段；补全后会使用真实 Registry 重新解析。',
  );
  const refreshPreview = useCallback(async (expectedRevision: number) => {
    try {
      const nextPreview = await getDraftResolutionPreview(initial.draftId);
      if (nextPreview.revision !== expectedRevision) {
        throw new DraftRevisionConflictError('依赖预览对应的草稿 revision 已变化');
      }
      setPreview(nextPreview);
      setPreviewMessage(null);
    } catch (error) {
      if (error instanceof DraftRevisionConflictError) throw error;
      setPreview(null);
      setPreviewMessage(
        error instanceof WorkshopAuthoringApiError && error.status === 422
          ? '草稿仍有未完成字段；补全后会使用真实 Registry 重新解析。'
          : error instanceof Error ? error.message : '暂时无法生成依赖预览',
      );
    }
  }, [initial.draftId]);
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getRelationsSection(initial.draftId);
      return {
        revision: loaded.revision,
        value: { dependencies: loaded.dependencies, conflicts: loaded.conflicts },
      };
    },
    save: async (value: RelationsValue, expectedRevision: number) => {
      const result = await saveRelationsSection(initial.draftId, expectedRevision, value);
      await refreshPreview(result.revision);
      return result;
    },
    equal: relationsEqual,
  }), [initial.draftId, refreshPreview]);
  const controller = useDraftSection<RelationsValue>('relations', {
    revision: initial.revision,
    value: { dependencies: initial.dependencies, conflicts: initial.conflicts },
  }, adapter);
  useAutosave(controller);
  const value = controller.snapshot.value;
  const [kind, setKind] = useState<RelationKind>('dependencies');
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<readonly RegistryTargetV1[]>([]);
  const [selected, setSelected] = useState<RegistryTargetV1 | null>(null);
  const [mode, setMode] = useState<RangeMode>('compatible');
  const [selectedVersion, setSelectedVersion] = useState('');
  const [customRange, setCustomRange] = useState('');
  const [searching, setSearching] = useState(false);
  const [searchMessage, setSearchMessage] = useState<string | null>(null);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      focusEditorElement(
        focusRelation
          ? relationFieldId(focusRelation)
          : relationRegionIdForPointer(focusPointer),
      );
    });
    return () => window.cancelAnimationFrame(frame);
  }, [focusPointer, focusRelation]);

  useEffect(() => {
    if (query.trim().length < 2) {
      return undefined;
    }
    let active = true;
    const timeout = window.setTimeout(() => {
      void searchRegistryTargets(query).then((targets) => {
        if (!active) return;
        setResults(targets.filter(({ targetId }) => targetId !== packageId));
        setSearchMessage(null);
      }).catch((error: unknown) => {
        if (!active) return;
        setSearchMessage(error instanceof Error ? error.message : '无法搜索正式发布目标');
      }).finally(() => {
        if (active) setSearching(false);
      });
    }, 280);
    return () => {
      active = false;
      window.clearTimeout(timeout);
    };
  }, [packageId, query]);

  const candidateRange = selected
    ? rangeFor(selected, mode, customRange, selectedVersion)
    : '';
  const validCandidate = selected !== null && semver.validRange(candidateRange) !== null;

  function addRelation() {
    if (!selected || !validCandidate) return;
    controller.update({
      ...value,
      [kind]: { ...value[kind], [selected.targetId]: candidateRange },
    });
    setSelected(null);
    setSelectedVersion('');
    setQuery('');
    setResults([]);
    setCustomRange('');
  }

  function removeRelation(relationKind: RelationKind, targetId: string) {
    const next = { ...value[relationKind] };
    delete next[targetId];
    controller.update({ ...value, [relationKind]: next });
  }

  return (
    <section className="c-editor-panel" aria-labelledby="relations-title">
      <div className="c-editor-panel__heading">
        <div>
          <p>区域 4 / 6</p>
          <h2 id="relations-title">依赖与冲突</h2>
          <span>只从正式 Registry 目标选择；草稿和待审内容不会出现在这里。</span>
        </div>
      </div>

      <div className="l-relations-editor">
        <div className="c-relation-lists">
          {(['dependencies', 'conflicts'] as const).map((relationKind) => (
            <section
              key={relationKind}
              id={`relation-list-${relationKind}`}
              className="c-relation-list"
              tabIndex={-1}
            >
              <div className="c-relation-list__heading">
                <h3>{relationKind === 'dependencies' ? '依赖' : '冲突'}</h3>
                <Badge variant="outline">{Object.keys(value[relationKind]).length}</Badge>
              </div>
              {Object.keys(value[relationKind]).length === 0 ? (
                <p className="c-relation-list__empty">尚未声明。</p>
              ) : (
                <ul>
                  {Object.entries(value[relationKind]).map(([targetId, range]) => (
                    <li key={targetId}>
                      <Field data-invalid={semver.validRange(range) === null}>
                        <FieldLabel htmlFor={relationFieldId({
                          kind: relationKind === 'dependencies' ? 'dependency' : 'conflict',
                          targetId,
                        })}>{targetId}</FieldLabel>
                        <Input
                          id={relationFieldId({
                            kind: relationKind === 'dependencies' ? 'dependency' : 'conflict',
                            targetId,
                          })}
                          value={range}
                          disabled={!editable}
                          autoCapitalize="none"
                          spellCheck={false}
                          aria-label={`${targetId} 的 SemVer 范围`}
                          onChange={(event) => controller.update({
                            ...value,
                            [relationKind]: {
                              ...value[relationKind],
                              [targetId]: event.currentTarget.value,
                            },
                          })}
                        />
                        {semver.validRange(range) === null
                          ? <FieldError>请输入 semver 可以解析的范围。</FieldError>
                          : null}
                      </Field>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={!editable}
                        onClick={() => removeRelation(relationKind, targetId)}
                      >
                        移除
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
        </div>

        <aside className="c-relation-picker" aria-labelledby="relation-picker-title">
          <h3 id="relation-picker-title">添加声明</h3>
          <div className="c-relation-picker__switches">
            <NativeSelect aria-label="声明类型" value={kind} disabled={!editable} onChange={(event) => setKind(event.currentTarget.value as RelationKind)}>
              <NativeSelectOption value="dependencies">依赖</NativeSelectOption>
              <NativeSelectOption value="conflicts">冲突</NativeSelectOption>
            </NativeSelect>
            <NativeSelect aria-label="版本范围方式" value={mode} disabled={!editable} onChange={(event) => setMode(event.currentTarget.value as RangeMode)}>
              <NativeSelectOption value="fixed">固定版本</NativeSelectOption>
              <NativeSelectOption value="compatible">兼容当前主版本</NativeSelectOption>
              <NativeSelectOption value="custom">自定义范围</NativeSelectOption>
            </NativeSelect>
          </div>
          <Field>
            <FieldLabel htmlFor="relation-search">搜索正式内容</FieldLabel>
            <Input
              id="relation-search"
              value={query}
              disabled={!editable}
              placeholder="名称或 package ID"
              autoComplete="off"
              onChange={(event) => {
                const nextQuery = event.currentTarget.value;
                setQuery(nextQuery);
                setSelected(null);
                if (nextQuery.trim().length < 2) {
                  setResults([]);
                  setSearching(false);
                  setSearchMessage(null);
                } else {
                  setSearching(true);
                }
              }}
            />
            <FieldDescription>{searching ? '正在搜索…' : '至少输入两个字符。'}</FieldDescription>
          </Field>
          {results.length > 0 ? (
            <div className="c-relation-picker__results" aria-label="Registry 搜索结果">
              {results.map((target) => (
                <button
                  key={`${target.kind}:${target.targetId}`}
                  type="button"
                  aria-pressed={selected?.targetId === target.targetId}
                  onClick={() => {
                    setSelected(target);
                    setSelectedVersion(latestVersion(target));
                  }}
                >
                  <strong>{targetLabel(target)}</strong>
                  <span>
                    {target.kind === 'component'
                      ? '内置组件'
                      : `${target.type.toUpperCase()} · ${target.publisher?.currentDisplayName ?? '平台发布者'}`}
                    {' · '}{latestVersion(target)}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
          {selected ? (
            <div className="c-relation-picker__selection">
              <strong>{targetLabel(selected)}</strong>
              <span>{selected.targetId}</span>
              <RegistryTargetCoreDependencyPath target={selected} />
              {mode !== 'custom' ? (
                <Field>
                  <FieldLabel htmlFor="relation-version">正式版本</FieldLabel>
                  <NativeSelect
                    id="relation-version"
                    value={selectedVersion}
                    disabled={!editable}
                    onChange={(event) => setSelectedVersion(event.currentTarget.value)}
                  >
                    {selected.availableVersions.map((version) => (
                      <NativeSelectOption key={version} value={version}>{version}</NativeSelectOption>
                    ))}
                  </NativeSelect>
                  <FieldDescription>
                    {mode === 'fixed' ? '固定到这一版本。' : '生成兼容这一主版本的范围。'}
                    {selected.availableVersionsTruncated
                      ? ' 此处只列出最新一页正式版本；更早版本可用自定义范围声明。'
                      : ''}
                  </FieldDescription>
                </Field>
              ) : null}
              {mode === 'custom' ? (
                <Field data-invalid={customRange.length > 0 && !validCandidate}>
                  <FieldLabel htmlFor="relation-range">SemVer 范围</FieldLabel>
                  <Input
                    id="relation-range"
                    value={customRange}
                    autoCapitalize="none"
                    spellCheck={false}
                    placeholder=">=1.0.0 <2.0.0"
                    onChange={(event) => setCustomRange(event.currentTarget.value)}
                  />
                  {customRange.length > 0 && !validCandidate ? <FieldError>请输入 semver 可以解析的范围。</FieldError> : null}
                </Field>
              ) : (
                <p>将保存为 <code>{candidateRange}</code></p>
              )}
              <Button type="button" disabled={!editable || !validCandidate} onClick={addRelation}>添加</Button>
            </div>
          ) : null}
          {searchMessage ? <p className="c-inline-message c-inline-message--error">{searchMessage}</p> : null}
        </aside>
      </div>

      <section className="c-relation-graph" aria-labelledby="relation-graph-title">
        <div className="c-relation-graph__heading">
          <h3 id="relation-graph-title">Registry 解析预览</h3>
          <Badge variant={preview?.resolvable ? 'default' : 'outline'}>
            {controller.snapshot.state === 'dirty' || controller.snapshot.state === 'saving'
              ? '等待保存后刷新'
              : preview?.resolvable ? '可解析' : '需处理'}
          </Badge>
        </div>
        <p>
          当前直接声明 {Object.keys(value.dependencies).length} 项依赖、{Object.keys(value.conflicts).length} 项冲突。
          下方直接来自服务端可信 Registry 与正式发布解析器；本页不会自动改写声明。
        </p>
        {previewMessage ? <p className="c-inline-message c-inline-message--warning">{previewMessage}</p> : null}
        {preview ? (
          <>
            <p className="c-relation-graph__path">
              <code>{packageId}</code>
              {' 的可达核心版本：'}
              <code>{preview.compatibleCoreVersions.length > 0
                ? preview.compatibleCoreVersions.join('、')
                : '无'}</code>
            </p>
            <ol className="c-relation-resolution-attempts">
              {preview.attempts.map((attempt) => (
                <li key={attempt.coreVersion} data-status={attempt.status}>
                  <div>
                    <strong>daoyuan.core {attempt.coreVersion}</strong>
                    <Badge variant={attempt.status === 'resolved' ? 'default' : 'destructive'}>
                      {attempt.status === 'resolved' ? '已验证' : `${attempt.issues.length} 项问题`}
                    </Badge>
                  </div>
                  {attempt.status === 'failed' ? (
                    <ul>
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
      </section>
    </section>
  );
}
