'use client';

import './relations.css';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import type { Route } from 'next';
import Link from 'next/link';
import semver from 'semver';
import { useCallback, useEffect, useMemo, useState } from 'react';

import type {
  WorkshopAuthoringEditorRelationsV1,
  WorkshopDraftResolutionPreviewAttemptV1,
  WorkshopDraftResolutionPreviewV1,
} from '@/modules/authoring/domain';
import {
  workshopPackagePagePath,
  type RegistryTargetV1,
} from '@/modules/registry/domain';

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

/**
 * 行内版本范围编辑的本地暂存。非法范围只保留在组件本地,不写入草稿
 * 协调器,因此永远不会触发自动保存或服务端 422;修正为合法范围后才提交。
 */
export interface RelationRangeDraft {
  readonly text: string;
  readonly showError: boolean;
}

export type RelationRangeEdit =
  | Readonly<{ kind: 'committed'; range: string }>
  | Readonly<{ kind: 'held'; draft: RelationRangeDraft }>;

export function isValidRelationRange(range: string): boolean {
  return semver.validRange(range) !== null;
}

/** 行内输入的版本范围闸门:合法 → 立即提交;非法 → 本地暂存。 */
export function editRelationRange(
  current: RelationRangeDraft | undefined,
  next: string,
): RelationRangeEdit {
  if (isValidRelationRange(next)) return { kind: 'committed', range: next };
  return { kind: 'held', draft: { text: next, showError: current?.showError ?? false } };
}

/** blur 时校验:暂存内容仍非法就显示行内错误;已合法或无暂存则清空。 */
export function blurRelationRange(
  current: RelationRangeDraft | undefined,
): RelationRangeDraft | undefined {
  if (!current || isValidRelationRange(current.text)) return undefined;
  return { ...current, showError: true };
}

function relationRangeDraftKey(kind: RelationKind, targetId: string): string {
  return `${kind}:${targetId}`;
}

function targetLabel(target: RegistryTargetV1): string {
  if (target.kind === 'component') return target.displayName;
  return target.latestRelease.displayName;
}

function latestVersion(target: RegistryTargetV1): string {
  return target.availableVersions[0];
}

/** 组件目标没有公开包页;只有正式 package 才能生成公开页链接。 */
function publicPackagePath(targetId: string): Route | null {
  try {
    return workshopPackagePagePath(targetId) as Route;
  } catch {
    return null;
  }
}

function DependencyPathList({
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

export function RegistryTargetCoreDependencyPath({
  target,
}: Readonly<{ target: RegistryTargetV1 }>) {
  return (
    <div className="c-relations-picker__core-path">
      <strong>已知根依赖链路</strong>
      {target.knownCoreDependencyPath.length === 0 ? (
        <p><code>{target.targetId}</code> 已是 daoyuan.core 根节点。</p>
      ) : (
        <DependencyPathList path={target.knownCoreDependencyPath} />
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

function relationRangeErrorId(relation: RelationLocator): string {
  return `${relationFieldId(relation)}-error`;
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

function RelationTargetName({ targetId }: Readonly<{ targetId: string }>) {
  const path = publicPackagePath(targetId);
  if (!path) {
    return <span className="c-relations-row__id c-mono" title={targetId}>{targetId}</span>;
  }
  return (
    <Link className="c-relations-row__id c-relations-row__id--link c-mono" href={path} title={targetId}>
      {targetId}
    </Link>
  );
}

function ResolvedAttemptDetails({ attempt }: { attempt: ResolvedAttempt }) {
  return (
    <div className="c-relations-attempt__details">
      <div>
        <strong>实际核心路径</strong>
        <DependencyPathList path={attempt.dependencyPath} />
      </div>
      <details>
        <summary>
          完整解析结果 · {attempt.loadOrder.length} 个节点，{attempt.dependencyDeclarations.length} 条依赖声明
        </summary>
        <div className="c-relations-graph">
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
            <strong>生效的依赖声明</strong>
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
        throw new DraftRevisionConflictError('依赖预览对应的草稿版本已变化');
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
  const [rangeDrafts, setRangeDrafts] = useState<Readonly<Record<string, RelationRangeDraft>>>({});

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
  const validCandidate = selected !== null && isValidRelationRange(candidateRange);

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

  function changeRelationRange(relationKind: RelationKind, targetId: string, next: string) {
    const key = relationRangeDraftKey(relationKind, targetId);
    const edit = editRelationRange(rangeDrafts[key], next);
    if (edit.kind === 'committed') {
      setRangeDrafts((current) => {
        if (!(key in current)) return current;
        const remaining = { ...current };
        delete remaining[key];
        return remaining;
      });
      controller.update({
        ...value,
        [relationKind]: { ...value[relationKind], [targetId]: edit.range },
      });
      return;
    }
    setRangeDrafts((current) => ({ ...current, [key]: edit.draft }));
  }

  function blurRelationRangeInput(relationKind: RelationKind, targetId: string) {
    const key = relationRangeDraftKey(relationKind, targetId);
    setRangeDrafts((current) => {
      const draft = current[key];
      if (!draft || draft.showError) return current;
      const held = blurRelationRange(draft);
      const next = { ...current };
      if (held) next[key] = held;
      else delete next[key];
      return next;
    });
  }

  function removeRelation(relationKind: RelationKind, targetId: string) {
    const key = relationRangeDraftKey(relationKind, targetId);
    setRangeDrafts((current) => {
      if (!(key in current)) return current;
      const remaining = { ...current };
      delete remaining[key];
      return remaining;
    });
    const next = { ...value[relationKind] };
    delete next[targetId];
    controller.update({ ...value, [relationKind]: next });
  }

  return (
    <div className="c-relations">
      <header className="c-relations__head">
        <h2 id="relations-title">依赖与冲突</h2>
        <p>声明本作品依赖或冲突的其他作品与版本范围。</p>
      </header>

      <div className="c-relations__layout">
        <div className="c-relations__lists">
          {(['dependencies', 'conflicts'] as const).map((relationKind) => {
            const entries = Object.entries(value[relationKind]);
            return (
              <section
                aria-labelledby={`relation-list-${relationKind}-title`}
                className="c-panel c-relations-list"
                id={`relation-list-${relationKind}`}
                key={relationKind}
                tabIndex={-1}
              >
                <div className="c-panel__head">
                  <h3 className="c-panel__title" id={`relation-list-${relationKind}-title`}>
                    {relationKind === 'dependencies' ? '依赖' : '冲突'}
                  </h3>
                  <Badge variant="outline">{entries.length}</Badge>
                </div>
                {entries.length === 0 ? (
                  <p className="c-relations-list__empty">
                    尚未声明；从右侧搜索已正式发布的作品并添加。
                  </p>
                ) : (
                  <ul className="c-relations-list__rows">
                    {entries.map(([targetId, range]) => {
                      const locator: RelationLocator = {
                        kind: relationKind === 'dependencies' ? 'dependency' : 'conflict',
                        targetId,
                      };
                      const draft = rangeDrafts[relationRangeDraftKey(relationKind, targetId)];
                      const invalid = draft !== undefined;
                      return (
                        <li className="c-relations-row" key={targetId}>
                          <div className="c-relations-row__target">
                            <RelationTargetName targetId={targetId} />
                          </div>
                          <div className="c-relations-row__range">
                            <Input
                              aria-describedby={draft?.showError ? relationRangeErrorId(locator) : undefined}
                              aria-invalid={invalid}
                              aria-label={`${targetId} 的版本范围`}
                              autoCapitalize="none"
                              disabled={!editable}
                              id={relationFieldId(locator)}
                              onBlur={() => blurRelationRangeInput(relationKind, targetId)}
                              onChange={(event) => changeRelationRange(
                                relationKind,
                                targetId,
                                event.currentTarget.value,
                              )}
                              spellCheck={false}
                              value={draft?.text ?? range}
                            />
                            {draft?.showError ? (
                              <p
                                className="c-relations-row__error"
                                id={relationRangeErrorId(locator)}
                                role="alert"
                              >
                                无法解析的版本范围；此项只保留在本地，修正后才会自动保存。
                              </p>
                            ) : null}
                          </div>
                          <Button
                            className="c-relations-row__remove"
                            disabled={!editable}
                            onClick={() => removeRelation(relationKind, targetId)}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            移除
                          </Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>

        <aside aria-labelledby="relations-picker-title" className="c-panel c-relations-picker">
          <div className="c-panel__head">
            <h3 className="c-panel__title" id="relations-picker-title">添加声明</h3>
          </div>
          <div className="c-panel__body c-relations-picker__body">
            <div className="c-relations-picker__switches">
              <NativeSelect aria-label="声明类型" disabled={!editable} onChange={(event) => setKind(event.currentTarget.value as RelationKind)} value={kind}>
                <NativeSelectOption value="dependencies">依赖</NativeSelectOption>
                <NativeSelectOption value="conflicts">冲突</NativeSelectOption>
              </NativeSelect>
              <NativeSelect aria-label="版本范围方式" disabled={!editable} onChange={(event) => setMode(event.currentTarget.value as RangeMode)} value={mode}>
                <NativeSelectOption value="fixed">固定版本</NativeSelectOption>
                <NativeSelectOption value="compatible">兼容当前主版本</NativeSelectOption>
                <NativeSelectOption value="custom">自定义范围</NativeSelectOption>
              </NativeSelect>
            </div>
            <Field>
              <FieldLabel htmlFor="relation-search">搜索正式内容</FieldLabel>
              <Input
                autoComplete="off"
                disabled={!editable}
                id="relation-search"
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
                placeholder="名称或 package ID"
                value={query}
              />
              <FieldDescription>
                {searching ? '正在搜索…' : '至少输入两个字符；草稿与待审内容不会出现在结果里。'}
              </FieldDescription>
            </Field>
            {results.length > 0 ? (
              <div aria-label="Registry 搜索结果" className="c-relations-picker__results">
                {results.map((target) => (
                  <button
                    aria-pressed={selected?.targetId === target.targetId}
                    key={`${target.kind}:${target.targetId}`}
                    onClick={() => {
                      setSelected(target);
                      setSelectedVersion(latestVersion(target));
                    }}
                    type="button"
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
              <div className="c-relations-picker__selection">
                <div className="c-relations-picker__selection-head">
                  <strong>{targetLabel(selected)}</strong>
                  <span className="c-mono">{selected.targetId}</span>
                </div>
                <RegistryTargetCoreDependencyPath target={selected} />
                {mode !== 'custom' ? (
                  <Field>
                    <FieldLabel htmlFor="relation-version">正式版本</FieldLabel>
                    <NativeSelect
                      disabled={!editable}
                      id="relation-version"
                      onChange={(event) => setSelectedVersion(event.currentTarget.value)}
                      value={selectedVersion}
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
                    {selected.kind === 'package' ? (
                      <p className="c-relations-picker__all-versions">
                        <Link href={workshopPackagePagePath(selected.targetId) as Route}>
                          在公开页查看全部版本
                        </Link>
                      </p>
                    ) : null}
                  </Field>
                ) : null}
                {mode === 'custom' ? (
                  <Field data-invalid={customRange.length > 0 && !validCandidate}>
                    <FieldLabel htmlFor="relation-range">SemVer 范围</FieldLabel>
                    <Input
                      autoCapitalize="none"
                      id="relation-range"
                      onChange={(event) => setCustomRange(event.currentTarget.value)}
                      placeholder=">=1.0.0 <2.0.0"
                      spellCheck={false}
                      value={customRange}
                    />
                    {customRange.length > 0 && !validCandidate ? (
                      <FieldError>请输入 semver 可以解析的范围。</FieldError>
                    ) : null}
                  </Field>
                ) : (
                  <p className="c-relations-picker__candidate">
                    将保存为 <code>{candidateRange}</code>
                  </p>
                )}
                <Button disabled={!editable || !validCandidate} onClick={addRelation} type="button">
                  添加
                </Button>
              </div>
            ) : null}
            {searchMessage ? (
              <p className="c-relations-error" role="alert">{searchMessage}</p>
            ) : null}
          </div>
        </aside>
      </div>

      <section aria-labelledby="relations-preview-title" className="c-panel c-relations-preview">
        <div className="c-panel__head">
          <h3 className="c-panel__title" id="relations-preview-title">Registry 解析预览</h3>
          <Badge variant={preview?.resolvable ? 'default' : 'outline'}>
            {controller.snapshot.state === 'dirty' || controller.snapshot.state === 'saving'
              ? '等待保存后刷新'
              : preview?.resolvable ? '可解析' : '需处理'}
          </Badge>
        </div>
        <div className="c-panel__body c-relations-preview__body">
          <p className="c-relations-preview__summary">
            当前直接声明 {Object.keys(value.dependencies).length} 项依赖、{Object.keys(value.conflicts).length} 项冲突。
            预览直接来自服务端 Registry 与正式发布解析器；本页不会自动改写声明。
          </p>
          {previewMessage ? (
            <p className="c-ed-note c-ed-note--warning">{previewMessage}</p>
          ) : null}
          {preview ? (
            <>
              <p className="c-relations-preview__cores">
                <code>{packageId}</code>
                {' 可到达的核心版本：'}
                <code>{preview.compatibleCoreVersions.length > 0
                  ? preview.compatibleCoreVersions.join('、')
                  : '无'}</code>
              </p>
              <ol className="c-relations-attempts">
                {preview.attempts.map((attempt) => (
                  <li className="c-relations-attempt" data-status={attempt.status} key={attempt.coreVersion}>
                    <div className="c-relations-attempt__head">
                      <strong>daoyuan.core {attempt.coreVersion}</strong>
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
    </div>
  );
}
