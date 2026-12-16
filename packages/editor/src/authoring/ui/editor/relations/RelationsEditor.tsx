'use client';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';


import { FeedbackStatus, InputFeedback } from '@daoyuan/ui/feedback';
import { InputGroupInput } from '@daoyuan/ui/input-group';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { workshopPackagePagePath } from '@daoyuan/content/workshop-identity';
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
} from '@daoyuan/editor/authoring/domain';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { SectionHead } from '@daoyuan/ui/section-head';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getRelationsSection,
  saveRelationsSection,
  type AuthoringRelationTarget,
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
  useRegistryTargetSearch,
} from '../data/relations-data';
import { focusEditorElement, relationRegionIdForPointer } from '../navigation';
import { CommonRelationShortcuts, commonRelationName } from './CommonRelationShortcuts';
import { DependencyPathList, RelationsPreview } from './RelationsPreview';
import { retryRead } from '../data/retry-read';
import {
  applyRetiredComponentRelationFix,
  CHARACTER_POOL_DLC_ID,
  isRetiredComponentRelation,
  retiredComponentRelationFix,
} from './retired-component-relations';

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

const RELATION_SEARCH_RESULTS_ID = 'relation-search-results';

function isValidRelationRange(range: string): boolean {
  return range.length > 0 && semver.validRange(range) !== null;
}

/**
 * Range text always belongs to the Draft coordinator. The component keeps only
 * interaction state so an incomplete range survives autosave, navigation, and
 * revision conflicts without becoming a second value source.
 */
function relationRangeShowsError(range: string, touched: boolean): boolean {
  return touched && !isValidRelationRange(range);
}

function updateRelationRangeValue(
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

function targetLabel(target: AuthoringRelationTarget, coreLabel: string): string {
  if (target.kind === 'core') return coreLabel;
  return target.latestRelease.displayName;
}

function latestVersion(target: AuthoringRelationTarget): string {
  return target.availableVersions[0]!;
}

/** Core has no public package page; links require a published package. */
function publicPackagePath(targetId: string): Route | null {
  return packageIdSchemaV1.safeParse(targetId).success
    ? workshopPackagePagePath(targetId) as Route
    : null;
}

export function RegistryTargetCoreDependencyPath({
  target,
}: Readonly<{ target: AuthoringRelationTarget }>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-relations-add__core-path">
      <strong>{translateCopy("registrytargetcoredependencypath.daoyuanBaseComponentDependencies")}</strong>
      {target.knownCoreDependencyPath.length === 0 ? (
        <p><code>{target.targetId}</code> {translateCopy("registrytargetcoredependencypath.thisIsAlreadyTheDaoyuanBaseComponentDaoyuanCore")}</p>
      ) : (
        <DependencyPathList path={target.knownCoreDependencyPath} />
      )}
    </div>
  );
}

function rangeFor(
  target: AuthoringRelationTarget,
  mode: RangeMode,
  custom: string,
  selectedVersion: string,
): string {
  if (mode === 'custom') return custom;
  const version = selectedVersion || latestVersion(target);
  return mode === 'compatible' ? `^${version}` : version;
}

function relationFieldId(relation: RelationLocator): string {
  return `relation-${relation.kind}-${encodeURIComponent(relation.targetId)}`;
}

function relationRemoveButtonId(
  relationKind: RelationKind,
  targetId: string,
): string {
  return `relation-remove-${relationKind}-${encodeURIComponent(targetId)}`;
}

function relationRangeErrorId(relation: RelationLocator): string {
  return `${relationFieldId(relation)}-error`;
}

function relationRetiredId(relation: RelationLocator): string {
  return `${relationFieldId(relation)}-retired`;
}

function RelationTargetName({ targetId }: Readonly<{ targetId: string }>) {
  const { locale } = useLocale();
  const name = commonRelationName(targetId, locale);
  const path = publicPackagePath(targetId);
  if (!path) {
    return (
      <>
        {name ? <strong className="c-relations-row__name">{name}</strong> : null}
        <span className="c-relations-row__id c-mono" title={targetId}>{targetId}</span>
      </>
    );
  }
  return (
    <Link className="c-relations-row__id c-relations-row__id--link c-mono" href={path} title={targetId}>
      {targetId}
    </Link>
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
  const { locale } = useLocale();
  const translateCopy = useTranslations(messages);
  const adapter = useMemo(() => ({
    load: () => runPromise(Effect.gen(function* () {
      const loaded = yield* awaitPort(getRelationsSection(initial.draftId));
      return {
        revision: loaded.revision,
        value: { dependencies: loaded.dependencies, conflicts: loaded.conflicts },
      };
    })),
    save: (value: RelationsValue, expectedRevision: number) => (
      saveRelationsSection(initial.draftId, expectedRevision, value)
    ),
  }), [initial.draftId]);
  const controller = useDraftSection<RelationsValue>('relations', {
    revision: initial.revision,
    value: { dependencies: initial.dependencies, conflicts: initial.conflicts },
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'relations',
    target: { kind: 'relations', label: translateCopy("relationseditor.dependenciesAndConflicts") },
    valueSchema: workshopDraftWebMcpValueSchemas.relations,
    editable,
  });
  const projectionRevision = useDraftCoordinatorSelector(draftProjectionRevision);
  const value = controller.snapshot.value;
  const [addingKind, setAddingKind] = useState<RelationKind | null>(null);
  const [query, setQuery] = useState('');
  const [resultsOpen, setResultsOpen] = useState(false);
  const [selected, setSelected] = useState<AuthoringRelationTarget | null>(null);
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
  const results = useMemo(
    () => (searchState.data ?? []).filter(({ targetId }) => targetId !== packageId),
    [packageId, searchState.data],
  );
  const searching = searchState.isLoading || searchState.isValidating;
  const searchMessage = searchState.error
    ? presentWorkshopAuthoringFailure(searchState.error, translateCopy("relationseditor.publishedTargetsCouldNotBeSearched"), locale)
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
  const candidateBlock = selected && addingKind
    ? Object.hasOwn(value[addingKind], selected.targetId)
      ? translateCopy("relationseditor.alreadyDeclaredInThisListEditTheVersionRange")
      : Object.hasOwn(value[addingKind === 'dependencies' ? 'conflicts' : 'dependencies'], selected.targetId)
        ? translateCopy("relationseditor.alreadyDeclaredInTheOtherListRemoveTheOriginal")
        : null
    : null;
  const validCandidate = selected !== null && !candidateBlock && isValidRelationRange(candidateRange);
  const searchResultsVisible = resultsOpen && results.length > 0;

  function selectSearchResult(target: AuthoringRelationTarget) {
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
    } else if (event.key === 'Escape' && resultsOpen && searchState.normalizedQuery) {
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

  function addRelation(relationKind: RelationKind, targetId: string, range: string) {
    const oppositeKind = relationKind === 'dependencies' ? 'conflicts' : 'dependencies';
    if (!editable || Object.hasOwn(value[relationKind], targetId)
      || Object.hasOwn(value[oppositeKind], targetId)) return;
    pendingRelationFocusIdRef.current = relationFieldId({
      kind: relationKind === 'dependencies' ? 'dependency' : 'conflict',
      targetId,
    });
    controller.update({
      ...value,
      [relationKind]: { ...value[relationKind], [targetId]: range },
    });
    resetAddForm();
    setAddingKind(null);
  }

  function addSelectedRelation() {
    if (addingKind === null || !selected || !validCandidate) return;
    addRelation(addingKind, selected.targetId, candidateRange);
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

  /** Applies the one-step fix of a relation that still names a card component. */
  function fixRetiredComponentRelation(relationKind: RelationKind, componentId: string, focusTargetId: string) {
    if (!editable) return;
    const fix = retiredComponentRelationFix(value, relationKind, componentId);
    pendingRelationFocusIdRef.current = fix.kind === 'replace'
      ? relationFieldId({ kind: relationKind === 'dependencies' ? 'dependency' : 'conflict', targetId: fix.targetId })
      : focusTargetId;
    controller.update(applyRetiredComponentRelationFix(value, relationKind, componentId));
  }

  const customRangeError = customRange.length > 0 && !isValidRelationRange(customRange)
    ? translateCopy("relationseditor.enterARangeThatSemverCanParse")
    : null;

  const addForm = addingKind === null ? null : (
    <div className="c-relations-add" id={`relation-add-${addingKind}`}>
      <Field className="c-relations-add__search">
        <div className="c-relations__label-row">
          <FieldLabel htmlFor="relation-search">{translateCopy("relationseditor.searchPublicDirectory")}</FieldLabel>
          <HelpHint label={translateCopy("relationseditor.searchPublicDirectory")} size="compact">
            {translateCopy("relationseditor.enterAtLeastTwoCharactersDraftsAndContentAwaiting")}</HelpHint>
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
          <InputFeedback
            label={translateCopy("relationseditor.publicDirectorySearch")}
            message={searchMessage}
            descriptionId="relation-search-error"
            details={(
              <Button
                onClick={() => { retryRead(() => searchState.mutate()); }}
                size="sm"
                type="button"
                variant="ghost"
              >
                {translateCopy("relationseditor.retrySearch")}</Button>
            )}
          >
            <InputGroupInput
              aria-describedby={searchMessage ? 'relation-search-error' : undefined}
              aria-autocomplete="list"
              aria-controls={RELATION_SEARCH_RESULTS_ID}
              aria-expanded={searchResultsVisible}
              aria-haspopup="listbox"
              autoComplete="off"
              disabled={!editable}
              id="relation-search"
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                setSelected(null);
                setResultsOpen(true);
              }}
              onFocus={() => {
                if (results.length > 0) setResultsOpen(true);
              }}
              onKeyDown={handleSearchKeyDown}
              placeholder={translateCopy("relationseditor.workNameOrIdentifier")}
              ref={searchInputRef}
              role="combobox"
              value={query}
            />
          </InputFeedback>
          {searchResultsVisible ? (
            <div
              aria-label={translateCopy("relationseditor.publicDirectorySearchResults")}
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
                  <strong>{targetLabel(target, translateCopy("relationspreview.daoyuanCore"))}</strong>
                  <span>
                    {target.kind === 'core'
                      ? translateCopy("relationseditor.cardCore")
                      : `${target.type.toUpperCase()} · ${target.publisher?.currentDisplayName ?? translateCopy("relationseditor.platformPublisher")}`}
                    {' · '}{latestVersion(target)}
                  </span>
                </button>
              ))}
            </div>
          ) : null}
        </div>
        <FeedbackStatus
          label={translateCopy("relationseditor.publicDirectorySearch")}
          tone="info"
          message={searching
            ? translateCopy("relationseditor.searching")
            : !searchMessage && searchState.normalizedQuery && results.length === 0
              ? translateCopy("relationseditor.noMatchingPublishedWorkOrComponentTryAnotherName")
              : null}
        />
      </Field>
      {selected ? (
        <div className="c-relations-add__selection">
          <div className="c-relations-add__selection-head">
            <strong>{targetLabel(selected, translateCopy("relationspreview.daoyuanCore"))}</strong>
            <span className="c-mono">{selected.targetId}</span>
          </div>
          <details className="c-disclosure c-relations-add__details">
            <summary>{translateCopy("relationseditor.viewDaoyuanCoreDependencyPath")}</summary>
            <RegistryTargetCoreDependencyPath target={selected} />
          </details>
          {candidateBlock ? <p className="c-relations-error" role="status">{candidateBlock}</p> : null}
          {mode !== 'custom' ? (
            <Field>
              <div className="c-relations__label-row">
                <FieldLabel htmlFor="relation-version">{translateCopy("relationseditor.applicableVersions")}</FieldLabel>
                <HelpHint label={translateCopy("relationseditor.applicableVersions")} size="compact">
                  {mode === 'fixed' ? translateCopy("relationseditor.pinToThisVersion") : translateCopy("relationseditor.generateARangeCompatibleWithThisMajorVersion")}
                </HelpHint>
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
                  {translateCopy("relationseditor.onlyTheLatestPageOfApplicableVersionsIsListed")}</FieldDescription>
              ) : null}
              {selected.kind === 'package' ? (
                <p className="c-relations-add__all-versions">
                  <Link href={workshopPackagePagePath(selected.targetId) as Route}>
                    {translateCopy("relationseditor.viewAllVersionsOnThePublicPage")}</Link>
                </p>
              ) : null}
            </Field>
          ) : null}
          {mode === 'custom' ? (
            <Field data-invalid={customRangeError !== null}>
              <FieldLabel htmlFor="relation-range">{translateCopy("relationseditor.applicableVersionRange")}</FieldLabel>
              <InputFeedback
                label={translateCopy("relationseditor.applicableVersionRange")}
                message={customRangeError}
                descriptionId="relation-range-error"
              >
                <InputGroupInput
                  aria-invalid={customRangeError !== null}
                  aria-describedby={customRangeError !== null ? 'relation-range-error' : undefined}
                  autoCapitalize="none"
                  disabled={!editable}
                  id="relation-range"
                  onChange={(event) => setCustomRange(event.currentTarget.value)}
                  placeholder=">=1.0.0 <2.0.0"
                  spellCheck={false}
                  value={customRange}
                />
              </InputFeedback>
            </Field>
          ) : (
            <p className="c-relations-add__candidate">
              {translateCopy("relationseditor.willSaveAs")}{' '}<code>{candidateRange}</code>
            </p>
          )}
        </div>
      ) : null}
      <div className="c-relations-add__actions">
        <NativeSelect
          aria-label={translateCopy("relationseditor.versionSelectionMethod")}
          className="c-relations-add__mode"
          disabled={!editable}
          onChange={(event) => setMode(event.currentTarget.value as RangeMode)}
          value={mode}
        >
          <NativeSelectOption value="fixed">{translateCopy("relationseditor.fixedVersion")}</NativeSelectOption>
          <NativeSelectOption value="compatible">{translateCopy("relationseditor.compatibleWithCurrentMajorVersion")}</NativeSelectOption>
          <NativeSelectOption value="custom">{translateCopy("relationseditor.customRange")}</NativeSelectOption>
        </NativeSelect>
        <Button disabled={!editable || !validCandidate} onClick={addSelectedRelation} type="button">
          {addingKind === 'dependencies' ? translateCopy("relationseditor.addDependency") : translateCopy("relationseditor.addConflict")}
        </Button>
        <Button onClick={closeAddForm} type="button" variant="ghost">{translateCopy("relationseditor.cancel")}</Button>
      </div>
    </div>
  );

  return (
    <div className="c-ed-section c-relations">
      <SectionHead
        headingId="relations-title"
        title={translateCopy("relationseditor.dependenciesAndConflicts")}
        titleExtras={(
          <HelpHint label={translateCopy("relationseditor.dependenciesAndConflicts")}>
            {translateCopy("relationseditor.dependenciesAreWorksOrComponentsThisWorkRequiresConflicts")}</HelpHint>
        )}
        description={!editable ? translateCopy("relationseditor.theCurrentDraftIsReadOnlyAndCannotBe") : undefined}
      />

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
                    {relationKind === 'dependencies' ? translateCopy("commonrelationshortcuts.dependency") : translateCopy("commonrelationshortcuts.conflict")}
                  </h3>
                  <div className="c-relations-list__head-actions">
                    <Badge variant="outline">{entries.length}</Badge>
                    <Button
                      aria-expanded={addingKind === relationKind}
                      aria-label={translateCopy(relationKind === 'dependencies' ? "relationseditor.addDependency" : "relationseditor.addConflict")}
                      className="c-relations-list__add"
                      disabled={!editable}
                      id={`relation-add-toggle-${relationKind}`}
                      onClick={() => toggleAddForm(relationKind)}
                      size="sm"
                      type="button"
                      variant={addingKind === relationKind ? 'outline' : 'default'}
                    >
                      <span aria-hidden="true">+</span>
                      {relationKind === 'dependencies' ? translateCopy("relationseditor.addDependency") : translateCopy("relationseditor.addConflict")}
                    </Button>
                  </div>
                </div>
                {relationKind === 'dependencies' ? (
                  <CommonRelationShortcuts editable={editable} onAdd={addRelation} value={value} />
                ) : null}
                {addingKind === relationKind ? addForm : null}
                {entries.length === 0 ? (
                  <p className="c-relations-list__empty">
                    {relationKind === 'dependencies'
                      ? translateCopy("relationseditor.noDependenciesAdded")
                      : translateCopy("relationseditor.noConflictsAdded")}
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
                      // A Draft written before the single core may still name a card
                      // component; it is shown as no longer valid, never rewritten silently.
                      const retired = isRetiredComponentRelation(targetId);
                      const retiredFix = retired ? retiredComponentRelationFix(value, relationKind, targetId) : null;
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
                              aria-describedby={[
                                invalid ? relationRangeErrorId(locator) : null,
                                retired ? relationRetiredId(locator) : null,
                              ].filter((id) => id !== null).join(' ') || undefined}
                              aria-invalid={invalid || retired}
                              aria-label={translateCopy("relationseditor.applicableVersionRangeFor", { value1: String(commonRelationName(targetId, locale) ?? targetId) })}
                              autoCapitalize="none"
                              disabled={!editable || retired}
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
                                {translateCopy("relationseditor.theVersionRangeCannotBeParsedTheDraftKeeps")}</p>
                            ) : null}
                            {retired ? (
                              <p className="c-relations-row__error" id={relationRetiredId(locator)}>
                                {retiredFix?.kind === 'replace'
                                  ? translateCopy("relationseditor.componentRelationRetired")
                                  : retiredFix?.reason === 'conflict'
                                    ? translateCopy("relationseditor.componentConflictRetired")
                                    : translateCopy("relationseditor.componentReplacementAlreadyDeclared", {
                                      value1: commonRelationName(retiredFix?.targetId ?? '', locale) ?? retiredFix?.targetId ?? '',
                                    })}
                              </p>
                            ) : null}
                            {retiredFix?.kind === 'replace' ? (
                              <Button
                                aria-describedby={relationRetiredId(locator)}
                                disabled={!editable}
                                onClick={() => fixRetiredComponentRelation(relationKind, targetId, removalFocusTargetId)}
                                size="sm"
                                type="button"
                                variant="outline"
                              >
                                {retiredFix.targetId === CHARACTER_POOL_DLC_ID
                                  ? translateCopy("relationseditor.replaceWithCharacterPool")
                                  : translateCopy("relationseditor.replaceWithCore")}
                              </Button>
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
                            {translateCopy("packagecovercontrol.remove")}</Button>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            );
          })}
        </div>

        <RelationsPreview
          draftId={initial.draftId}
          revision={projectionRevision}
        />
      </div>
    </div>
  );
}
