'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldError, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  workshopPackagePagePath,
} from '@daoyuan/catalog/embed/protocol/workshop-entry-index';
import type { Route } from 'next';
import Link from 'next/link';
import semver from 'semver';
import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  WorkshopAuthoringEditorRelationsV1,
  WorkshopDraftResolutionPreviewAttemptV1,
} from '@/modules/authoring/domain';
import { WorkshopDataError } from '@/modules/client-data';
import {
  type RegistryTargetV1,
} from '@/modules/registry/domain';
import { WorkshopHelpHint } from '@/modules/shell/ui/WorkshopHelpHint';

import {
  getRelationsSection,
  saveRelationsSection,
} from '../../api/relations';
import { presentWorkshopAuthoringFailure } from '../../api/request';
import {
  useAutosave,
  useDraftCoordinatorSelector,
  useDraftSection,
} from '../../state';
import { useDraftWebMcpSectionPort } from '../../webmcp/DraftWebMcpProvider';
import { workshopDraftWebMcpValueSchemas } from '../../webmcp/draft-tool-contracts';
import {
  draftProjectionRevision,
} from '../data/projection-state';
import {
  useDraftResolutionPreviewProjection,
  useRegistryTargetSearch,
} from '../data/relations-data';
import { focusEditorElement, relationRegionIdForPointer } from '../navigation';

export type RelationsValue = Pick<
  WorkshopAuthoringEditorRelationsV1,
  'dependencies' | 'conflicts'
>;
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

const RELATION_SEARCH_RESULTS_ID = 'relation-search-results';

export function isValidRelationRange(range: string): boolean {
  return range.length > 0 && semver.validRange(range) !== null;
}

/**
 * Range text always belongs to the Draft coordinator. The component keeps only
 * interaction state so an incomplete range survives autosave, navigation, and
 * revision conflicts without becoming a second value source.
 */
export function relationRangeShowsError(range: string, touched: boolean): boolean {
  return touched && !isValidRelationRange(range);
}

export function updateRelationRangeValue(
  value: RelationsValue,
  kind: RelationKind,
  targetId: string,
  range: string,
): RelationsValue {
  return {
    ...value,
    [kind]: { ...value[kind], [targetId]: range },
  };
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
    <div className="c-relations-add__core-path">
      <strong>道渊基础组件依赖关系</strong>
      {target.knownCoreDependencyPath.length === 0 ? (
        <p><code>{target.targetId}</code> 已是道渊基础组件（daoyuan.core）。</p>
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

export function relationRemoveButtonId(
  relationKind: RelationKind,
  targetId: string,
): string {
  return `relation-remove-${relationKind}-${encodeURIComponent(targetId)}`;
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
  CORE_VERSION_UNSUPPORTED: '核心版本不受支持',
  REQUESTED_PACKAGE_UNAVAILABLE: '目标 package 不可用',
  PINNED_RELEASE_UNAVAILABLE: '固定版本不可用',
  RETAINED_RELEASE_UNAVAILABLE: '已安装版本不可继续保留',
  PACKAGE_EXCLUDED: '依赖目标已被排除',
  REPLACEABLE_COMPONENT_GROUP_INVALID: '可替换组件组无效',
  DEPENDENCY_TARGET_UNAVAILABLE: '缺少依赖目标',
  DEPENDENCY_RANGE_UNSATISFIED: '没有版本满足依赖范围',
  NO_COMPATIBLE_RELEASE: '没有兼容的正式版本',
  NODE_CONFLICT: '依赖图存在冲突',
  DEPENDENCY_CYCLE: '依赖图存在循环',
  CORE_UNREACHABLE: '无法到达 daoyuan.core',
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
        <strong>当前基础组件关系</strong>
        <DependencyPathList path={attempt.dependencyPath} />
      </div>
      <details>
        <summary>
          依赖检查详情 · {attempt.loadOrder.length} 项内容，{attempt.dependencyDeclarations.length} 条依赖
        </summary>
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

export interface RelationsEditorProps {
  initial: WorkshopAuthoringEditorRelationsV1;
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
  packageId,
}: RelationsEditorProps) {
  const adapter = useMemo(() => ({
    load: async () => {
      const loaded = await getRelationsSection(initial.draftId);
      return {
        revision: loaded.revision,
        value: { dependencies: loaded.dependencies, conflicts: loaded.conflicts },
      };
    },
    save: (value: RelationsValue, expectedRevision: number) => (
      saveRelationsSection(initial.draftId, expectedRevision, value)
    ),
    equal: relationsEqual,
  }), [initial.draftId]);
  const controller = useDraftSection<RelationsValue>('relations', {
    revision: initial.revision,
    value: { dependencies: initial.dependencies, conflicts: initial.conflicts },
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'relations',
    target: { kind: 'relations', label: '依赖与冲突' },
    valueSchema: workshopDraftWebMcpValueSchemas.relations,
    editable,
  });
  const projectionRevision = useDraftCoordinatorSelector(draftProjectionRevision);
  const previewState = useDraftResolutionPreviewProjection(
    initial.draftId,
    projectionRevision,
  );
  const preview = previewState.data ?? null;
  const projectionSafe = projectionRevision !== null;
  const previewMessage = !projectionSafe
    ? null
    : previewState.error instanceof WorkshopDataError
      && previewState.error.status === 422
      ? '草稿仍有未完成字段；补全后会重新生成解析预览。'
      : previewState.error
        ? presentWorkshopAuthoringFailure(
            previewState.error,
            '暂时无法生成依赖解析预览。',
          )
        : previewState.isLoading
          ? '正在生成依赖解析预览…'
          : null;
  const value = controller.snapshot.value;
  const [addingKind, setAddingKind] = useState<RelationKind | null>(null);
  const [query, setQuery] = useState('');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [selected, setSelected] = useState<RegistryTargetV1 | null>(null);
  const [mode, setMode] = useState<RangeMode>('compatible');
  const [selectedVersion, setSelectedVersion] = useState('');
  const [customRange, setCustomRange] = useState('');
  const [touchedRangeKeys, setTouchedRangeKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const searchInputRef = useRef<HTMLInputElement>(null);
  const searchResultsRef = useRef<HTMLDivElement>(null);
  const pendingRelationFocusIdRef = useRef<string | null>(null);
  const searchState = useRegistryTargetSearch(query);
  const normalizedQuery = query.normalize('NFC').trim();
  const results = useMemo(
    () => searchState.normalizedQuery === normalizedQuery
      ? (searchState.data ?? []).filter(({ targetId }) => targetId !== packageId)
      : [],
    [
      normalizedQuery,
      packageId,
      searchState.data,
      searchState.normalizedQuery,
    ],
  );
  const searching = normalizedQuery.length >= 2
    && (searchState.isLoading || searchState.isValidating);
  const searchMessage = searchState.error
    ? presentWorkshopAuthoringFailure(searchState.error, '无法搜索正式发布目标')
    : null;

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
    if (addingKind !== null) searchInputRef.current?.focus();
  }, [addingKind]);

  useEffect(() => {
    const targetId = pendingRelationFocusIdRef.current;
    if (targetId === null) return;
    pendingRelationFocusIdRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(targetId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [value]);

  const candidateRange = selected
    ? rangeFor(selected, mode, customRange, selectedVersion)
    : '';
  const validCandidate = selected !== null && isValidRelationRange(candidateRange);
  const searchResultsVisible = resultsOpen && results.length > 0;

  function selectSearchResult(target: RegistryTargetV1) {
    setSelected(target);
    setSelectedVersion(latestVersion(target));
    setResultsOpen(false);
  }

  function focusSearchResult(index: number) {
    const options = searchResultsRef.current?.querySelectorAll<HTMLButtonElement>('[role="option"]');
    if (!options || options.length === 0) return;
    options[Math.max(0, Math.min(index, options.length - 1))]?.focus();
  }

  function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' && searchResultsVisible) {
      event.preventDefault();
      focusSearchResult(0);
    } else if (event.key === 'Escape' && resultsOpen) {
      event.preventDefault();
      setResultsOpen(false);
    }
  }

  function handleSearchResultKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const options = searchResultsRef.current
      ? [...searchResultsRef.current.querySelectorAll<HTMLButtonElement>('[role="option"]')]
      : [];
    const index = options.indexOf(event.currentTarget);
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      focusSearchResult(index + 1);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (index <= 0) searchInputRef.current?.focus();
      else focusSearchResult(index - 1);
    } else if (event.key === 'Home') {
      event.preventDefault();
      focusSearchResult(0);
    } else if (event.key === 'End') {
      event.preventDefault();
      focusSearchResult(options.length - 1);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      searchInputRef.current?.focus();
      setResultsOpen(false);
    }
  }

  function resetAddForm() {
    setSelected(null);
    setSelectedVersion('');
    setQuery('');
    setResultsOpen(false);
    setCustomRange('');
  }

  function toggleAddForm(relationKind: RelationKind) {
    setAddingKind((current) => (current === relationKind ? null : relationKind));
    resetAddForm();
  }

  function closeAddForm() {
    const closedKind = addingKind;
    setAddingKind(null);
    if (closedKind !== null) {
      window.requestAnimationFrame(() => {
        document.getElementById(`relation-add-toggle-${closedKind}`)?.focus();
      });
    }
  }

  function addRelation() {
    if (addingKind === null || !selected || !validCandidate) return;
    const relationKind = addingKind;
    const targetId = selected.targetId;
    controller.update({
      ...value,
      [relationKind]: { ...value[relationKind], [targetId]: candidateRange },
    });
    pendingRelationFocusIdRef.current = relationFieldId({
      kind: relationKind === 'dependencies' ? 'dependency' : 'conflict',
      targetId,
    });
    resetAddForm();
    setAddingKind(null);
  }

  function changeRelationRange(relationKind: RelationKind, targetId: string, next: string) {
    controller.update(updateRelationRangeValue(value, relationKind, targetId, next));
  }

  function blurRelationRangeInput(relationKind: RelationKind, targetId: string) {
    const key = relationRangeDraftKey(relationKind, targetId);
    setTouchedRangeKeys((current) => current.has(key)
      ? current
      : new Set(current).add(key));
  }

  function removeRelation(
    relationKind: RelationKind,
    targetId: string,
    focusTargetId: string,
  ) {
    const key = relationRangeDraftKey(relationKind, targetId);
    setTouchedRangeKeys((current) => {
      if (!current.has(key)) return current;
      const remaining = new Set(current);
      remaining.delete(key);
      return remaining;
    });
    const next = { ...value[relationKind] };
    delete next[targetId];
    pendingRelationFocusIdRef.current = focusTargetId;
    controller.update({ ...value, [relationKind]: next });
  }

  const addForm = addingKind === null ? null : (
    <div className="c-relations-add" id={`relation-add-${addingKind}`}>
      <Field className="c-relations-add__search">
        <div className="c-relations__label-row">
          <FieldLabel htmlFor="relation-search">搜索公开目录</FieldLabel>
          <WorkshopHelpHint label="搜索公开目录" size="compact">
            至少输入两个字符；草稿与待审内容不会出现在结果里。
          </WorkshopHelpHint>
        </div>
        <div
          className="c-relations-add__search-control"
          onBlur={(event) => {
            const nextTarget = event.relatedTarget;
            if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
              setResultsOpen(false);
            }
          }}
        >
          <Input
            aria-autocomplete="list"
            aria-controls={RELATION_SEARCH_RESULTS_ID}
            aria-expanded={searchResultsVisible}
            aria-haspopup="listbox"
            autoComplete="off"
            disabled={!editable}
            id="relation-search"
            onChange={(event) => {
              const nextQuery = event.currentTarget.value;
              setQuery(nextQuery);
              setSelected(null);
              setResultsOpen(nextQuery.trim().length >= 2);
            }}
            onFocus={() => {
              if (results.length > 0) setResultsOpen(true);
            }}
            onKeyDown={handleSearchKeyDown}
            placeholder="作品名称或编号"
            ref={searchInputRef}
            role="combobox"
            value={query}
          />
          {searchResultsVisible ? (
            <div
              aria-label="公开目录搜索结果"
              className="c-relations-add__results"
              id={RELATION_SEARCH_RESULTS_ID}
              ref={searchResultsRef}
              role="listbox"
            >
              {results.map((target) => (
                <button
                  aria-selected={selected?.targetId === target.targetId}
                  key={`${target.kind}:${target.targetId}`}
                  onClick={() => selectSearchResult(target)}
                  onKeyDown={handleSearchResultKeyDown}
                  role="option"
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
        </div>
        {searching ? <FieldDescription role="status">正在搜索…</FieldDescription> : null}
      </Field>
      {selected ? (
        <div className="c-relations-add__selection">
          <div className="c-relations-add__selection-head">
            <strong>{targetLabel(selected)}</strong>
            <span className="c-mono">{selected.targetId}</span>
          </div>
          <RegistryTargetCoreDependencyPath target={selected} />
          {mode !== 'custom' ? (
            <Field>
              <div className="c-relations__label-row">
                <FieldLabel htmlFor="relation-version">适用版本</FieldLabel>
                <WorkshopHelpHint label="适用版本" size="compact">
                  {mode === 'fixed' ? '固定到这一版本。' : '生成兼容这一主版本的范围。'}
                </WorkshopHelpHint>
              </div>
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
              {selected.availableVersionsTruncated ? (
                <FieldDescription>
                  此处只列出最新一页适用版本；更早版本可用自定义范围声明。
                </FieldDescription>
              ) : null}
              {selected.kind === 'package' ? (
                <p className="c-relations-add__all-versions">
                  <Link href={workshopPackagePagePath(selected.targetId) as Route}>
                    在公开页查看全部版本
                  </Link>
                </p>
              ) : null}
            </Field>
          ) : null}
          {mode === 'custom' ? (
            <Field data-invalid={customRange.length > 0 && !validCandidate}>
              <FieldLabel htmlFor="relation-range">适用版本范围</FieldLabel>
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
            <p className="c-relations-add__candidate">
              将保存为 <code>{candidateRange}</code>
            </p>
          )}
        </div>
      ) : null}
      {searchMessage ? (
        <p className="c-relations-error" role="alert">{searchMessage}</p>
      ) : null}
      <div className="c-relations-add__actions">
        <NativeSelect
          aria-label="适用版本方式"
          className="c-relations-add__mode"
          disabled={!editable}
          onChange={(event) => setMode(event.currentTarget.value as RangeMode)}
          value={mode}
        >
          <NativeSelectOption value="fixed">固定版本</NativeSelectOption>
          <NativeSelectOption value="compatible">兼容当前主版本</NativeSelectOption>
          <NativeSelectOption value="custom">自定义范围</NativeSelectOption>
        </NativeSelect>
        <Button disabled={!editable || !validCandidate} onClick={addRelation} type="button">
          {addingKind === 'dependencies' ? '添加依赖' : '添加冲突'}
        </Button>
        <Button onClick={closeAddForm} type="button" variant="ghost">取消</Button>
      </div>
    </div>
  );

  return (
    <div className="c-relations">
      <header className="c-relations__head">
        <div className="c-relations__title-row">
          <h2 id="relations-title">依赖与冲突</h2>
          <WorkshopHelpHint label="依赖与冲突">
            声明本作品依赖或冲突的其他作品与版本范围。
          </WorkshopHelpHint>
        </div>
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
                  <div className="c-relations-list__head-actions">
                    <Badge variant="outline">{entries.length}</Badge>
                    <Button
                      aria-expanded={addingKind === relationKind}
                      aria-label={`添加${relationKind === 'dependencies' ? '依赖' : '冲突'}`}
                      className="c-relations-list__add"
                      disabled={!editable}
                      id={`relation-add-toggle-${relationKind}`}
                      onClick={() => toggleAddForm(relationKind)}
                      size="icon-xs"
                      type="button"
                      variant={addingKind === relationKind ? 'outline' : 'default'}
                    >
                      <span aria-hidden="true">+</span>
                    </Button>
                  </div>
                </div>
                {addingKind === relationKind ? addForm : null}
                {entries.length === 0 ? (
                  <p className="c-relations-list__empty">
                    尚未声明；点击 + 搜索已正式发布的作品并添加。
                  </p>
                ) : (
                  <ul className="c-relations-list__rows">
                    {entries.map(([targetId, range], entryIndex) => {
                      const locator: RelationLocator = {
                        kind: relationKind === 'dependencies' ? 'dependency' : 'conflict',
                        targetId,
                      };
                      const touched = touchedRangeKeys.has(
                        relationRangeDraftKey(relationKind, targetId),
                      );
                      const invalid = relationRangeShowsError(range, touched);
                      const adjacentTarget = entries[entryIndex + 1]?.[0]
                        ?? entries[entryIndex - 1]?.[0]
                        ?? null;
                      const removalFocusTargetId = adjacentTarget
                        ? relationRemoveButtonId(relationKind, adjacentTarget)
                        : `relation-add-toggle-${relationKind}`;
                      return (
                        <li className="c-relations-row" key={targetId}>
                          <div className="c-relations-row__target">
                            <RelationTargetName targetId={targetId} />
                          </div>
                          <div className="c-relations-row__range">
                            <Input
                              aria-describedby={invalid ? relationRangeErrorId(locator) : undefined}
                              aria-invalid={invalid}
                              aria-label={`${targetId} 的适用版本范围`}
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
                              value={range}
                            />
                            {invalid ? (
                              <p
                                className="c-relations-row__error"
                                id={relationRangeErrorId(locator)}
                                role="alert"
                              >
                                无法解析的版本范围；草稿会保留此输入，提交前必须修正。
                              </p>
                            ) : null}
                          </div>
                          <Button
                            className="c-relations-row__remove"
                            disabled={!editable}
                            id={relationRemoveButtonId(relationKind, targetId)}
                            onClick={() => removeRelation(
                              relationKind,
                              targetId,
                              removalFocusTargetId,
                            )}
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

        <section aria-labelledby="relations-preview-title" className="c-panel c-relations-preview">
          <div className="c-panel__head">
            <h3 className="c-panel__title" id="relations-preview-title">Registry 解析预览</h3>
            <Badge variant={preview?.resolvable ? 'default' : 'outline'}>
              {!projectionSafe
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
    </div>
  );
}
