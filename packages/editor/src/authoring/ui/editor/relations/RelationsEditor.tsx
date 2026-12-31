'use client';
import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import { useTranslations, useLocale } from '@daoyuan/i18n/react';
import { messages } from './messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { Input } from '@daoyuan/ui/input';
import { SectionHead } from '@daoyuan/ui/section-head';
import { Tooltip, TooltipContent, TooltipTrigger } from '@daoyuan/ui/tooltip';
import { Search, Trash } from 'lucide-react';
import semver from 'semver';
import {
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';

import type {
  WorkshopAuthoringEditorRelationsV1,
} from '@daoyuan/editor/authoring/domain';
import type { AuthoringDraftRelationsValue } from '@daoyuan/domain/mod-content/draft';
import { semverRangeSchema } from '@daoyuan/domain/mod-content/semver-policy';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  getRelationsSection,
  relationsSectionValue,
  saveRelationsSection,
  type AuthoringRelationTarget,
} from '../../api/relations';
import { AuthoringFailureReport } from '../../components/AuthoringFailureReport';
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
import {
  CommonRelationShortcuts,
  initialRelationRange,
  relationTargetName,
  targetLabel,
  useRelationTarget,
} from './CommonRelationShortcuts';
import { RelationsPreview } from './RelationsPreview';
import {
  applyRetiredComponentRelationFix,
  declaredRelationKind,
  isRetiredComponentRelation,
  retiredComponentRelationFix,
  type RelationKind,
  type RetiredComponentRelationFix,
} from './retired-component-relations';
import { retryRead } from '../data/retry-read';

type RangeType = 'fixed' | 'compatible' | 'custom' | 'all';
type RelationLocator = Readonly<{
  kind: WorkshopRelationKind;
  targetId: string;
}>;

const RANGE_TYPES: Readonly<Record<RelationKind, readonly RangeType[]>> = {
  dependencies: ['fixed', 'compatible', 'custom'],
  conflicts: ['all', 'custom'],
};
const RANGE_TYPE_LABELS = {
  fixed: 'row.fixed',
  compatible: 'row.compatible',
  custom: 'row.custom',
  all: 'row.all',
} as const;
/** A version a fixed or compatible range starts from when the current range names none. */
const FALLBACK_VERSION = '1.0.0';

function isValidRelationRange(range: string): boolean {
  return semverRangeSchema.safeParse(range).success;
}

/** The version type a stored range reads as; anything else is a custom range. */
function rangeTypeOf(kind: RelationKind, range: string): RangeType {
  if (kind === 'conflicts') return range === '*' ? 'all' : 'custom';
  if (semver.valid(range) === range) return 'fixed';
  if (range.startsWith('^') && semver.valid(range.slice(1)) === range.slice(1)) return 'compatible';
  return 'custom';
}

/** The range after picking a version type, keeping the version the current range starts from. */
function rangeForType(type: RangeType, range: string, latest: string | undefined): string {
  if (type === 'all') return '*';
  if (type === 'custom') return range;
  const lowest = isValidRelationRange(range) ? semver.minVersion(range)?.version : undefined;
  const version = lowest && lowest !== '0.0.0' ? lowest : latest ?? FALLBACK_VERSION;
  return type === 'compatible' ? `^${version}` : version;
}

function relationLocator(kind: RelationKind, targetId: string): RelationLocator {
  return { kind: kind === 'dependencies' ? 'dependency' : 'conflict', targetId };
}

/** Range text or input: the element issue links focus. */
function relationFieldId(relation: RelationLocator): string {
  return `relation-${relation.kind}-${encodeURIComponent(relation.targetId)}`;
}

function relationTypeId(relation: RelationLocator): string {
  return `${relationFieldId(relation)}-type`;
}

function relationRemoveButtonId(kind: RelationKind, targetId: string): string {
  return `relation-remove-${kind}-${encodeURIComponent(targetId)}`;
}

function relationRangeKey(kind: RelationKind, targetId: string): string {
  return `${kind}:${targetId}`;
}

function TruncatedText({
  children,
  className,
  describedBy,
  id,
  side = 'top',
  tip,
}: Readonly<{
  children: ReactNode;
  className?: string;
  describedBy?: string;
  id?: string;
  side?: 'top' | 'left';
  tip: ReactNode;
}>) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span aria-describedby={describedBy} className={className} id={id} tabIndex={0}>{children}</span>
      </TooltipTrigger>
      <TooltipContent side={side}>{tip}</TooltipContent>
    </Tooltip>
  );
}

function RelationRow({
  editable,
  forcedCustom,
  kind,
  onChangeRange,
  onBlurRange,
  onFixRetired,
  onPickType,
  onRemove,
  range,
  retiredFix,
  showError,
  targetId,
}: Readonly<{
  editable: boolean;
  forcedCustom: boolean;
  kind: RelationKind;
  onChangeRange: (range: string) => void;
  onBlurRange: () => void;
  onPickType: (type: RangeType, range: string) => void;
  onFixRetired: () => void;
  onRemove: (name: string) => void;
  range: string;
  /** Set when the relation still names a card component, which is no longer a relation target. */
  retiredFix: RetiredComponentRelationFix | null;
  showError: boolean;
  targetId: string;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const { target } = useRelationTarget(targetId);
  const name = relationTargetName(targetId, target, locale);
  const locator = relationLocator(kind, targetId);
  const retired = retiredFix !== null;
  const retiredId = `${relationFieldId(locator)}-retired`;
  const type = forcedCustom ? 'custom' : rangeTypeOf(kind, range);
  const invalid = showError && !isValidRelationRange(range);
  const errorId = `${relationFieldId(locator)}-error`;
  const removeLabel = translateCopy('row.remove', { name });
  const rangeText = type === 'all' ? translateCopy('row.allVersions')
    : type === 'fixed' ? translateCopy('row.exactly', { version: range })
      : type === 'compatible' ? translateCopy('row.compatibleUpdates', { version: range.slice(1) })
        : range;
  return (
    <li className={retired ? 'c-relations-row is-retired' : 'c-relations-row'}>
      <span className="c-relations-row__name">
        <Tooltip>
          <TooltipTrigger asChild><b tabIndex={0}>{name}</b></TooltipTrigger>
          <TooltipContent side="top">{name}</TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild><code tabIndex={0}>{targetId}</code></TooltipTrigger>
          <TooltipContent side="top">{targetId}</TooltipContent>
        </Tooltip>
      </span>
      <div aria-label={translateCopy('row.versionType')} className="c-segmented c-segmented--fill" role="group">
        {RANGE_TYPES[kind].map((option) => (
          <button
            aria-pressed={type === option}
            className="c-segmented__item"
            disabled={!editable || retired}
            id={type === option ? relationTypeId(locator) : undefined}
            key={option}
            onClick={() => onPickType(option, rangeForType(option, range, target?.availableVersions[0]))}
            type="button"
          >
            {translateCopy(RANGE_TYPE_LABELS[option])}
          </button>
        ))}
      </div>
      <span className="c-relations-row__range">
        {type === 'custom' ? (
          <>
            <Input
              aria-describedby={[invalid ? errorId : null, retired ? retiredId : null]
                .filter((id) => id !== null).join(' ') || undefined}
              aria-invalid={invalid || retired}
              aria-label={translateCopy('row.rangeFor', { name })}
              autoCapitalize="none"
              className="c-relations-row__input"
              disabled={!editable || retired}
              id={relationFieldId(locator)}
              onBlur={onBlurRange}
              onChange={(event) => onChangeRange(event.currentTarget.value)}
              spellCheck={false}
              title={invalid ? translateCopy('row.invalidRange') : undefined}
              value={range}
            />
            {invalid ? (
              <span className="sr-only" id={errorId} role="alert">{translateCopy('row.invalidRange')}</span>
            ) : null}
          </>
        ) : (
          <TruncatedText
            className="c-relations-row__range-text"
            describedBy={retired ? retiredId : undefined}
            id={relationFieldId(locator)}
            tip={rangeText}
          >
            {rangeText}
          </TruncatedText>
        )}
      </span>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            aria-label={removeLabel}
            className="c-relations-danger c-relations-row__del"
            disabled={!editable}
            id={relationRemoveButtonId(kind, targetId)}
            onClick={() => onRemove(name)}
            size="icon-sm"
            type="button"
            variant="ghost"
          >
            <Trash aria-hidden="true" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="top">{removeLabel}</TooltipContent>
      </Tooltip>
      {/* A Draft written before the single core may still name a card component: shown as no
          longer valid with its one-step fix, never rewritten silently. */}
      {retiredFix !== null ? (
        <RetiredRelationNotice editable={editable} fix={retiredFix} id={retiredId} onFix={onFixRetired} />
      ) : null}
    </li>
  );
}

/**
 * Why a relation that still names a card component is no longer valid, and
 * what it means on the cards the Draft supports. Only an equivalent target
 * gets a one-step fix; anything else is the author's edit.
 */
function RetiredRelationNotice({
  editable,
  fix,
  id,
  onFix,
}: Readonly<{
  editable: boolean;
  fix: RetiredComponentRelationFix;
  id: string;
  onFix: () => void;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  // Named locally: the repair never looks a target up in the directory.
  const replacementName = fix.kind === 'review' ? '' : relationTargetName(fix.targetId, undefined, locale);
  const message = fix.kind === 'replace' ? translateCopy('row.componentRetired', { name: replacementName })
    : fix.kind === 'remove' ? translateCopy('row.componentReplacementDeclared', { name: replacementName })
      : fix.targetIds.length ? translateCopy('row.componentCardDependent', { targets: fix.targetIds.join(', ') })
        : translateCopy('row.componentConflictRetired');
  return (
    <div className="c-relations-row__retired">
      <p id={id}>{message}</p>
      {fix.kind === 'replace' ? (
        <Button
          aria-describedby={id}
          disabled={!editable}
          onClick={onFix}
          size="sm"
          type="button"
          variant="outline"
        >
          {translateCopy('row.replaceWith', { name: replacementName })}
        </Button>
      ) : null}
    </div>
  );
}

function SearchResult({
  added,
  addKind,
  editable,
  onAdd,
  target,
}: Readonly<{
  added: RelationKind | null;
  addKind: RelationKind;
  editable: boolean;
  onAdd: (kind: RelationKind, targetId: string, range: string) => void;
  target: AuthoringRelationTarget;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const name = targetLabel(target, locale);
  const latest = target.availableVersions[0];
  const range = initialRelationRange(addKind, latest);
  const publisher = target.kind === 'core'
    ? translateCopy('add.cardCore')
    : target.publisher?.currentDisplayName ?? translateCopy('add.platformPublisher');
  const meta = latest
    ? translateCopy('add.resultMeta', { id: target.targetId, publisher, version: latest })
    : translateCopy('add.resultMetaNoVersion', { id: target.targetId, publisher });
  return (
    <li className="c-relations-result">
      <span className="c-relations-result__text">
        <Tooltip>
          <TooltipTrigger asChild><b tabIndex={0}>{name}</b></TooltipTrigger>
          <TooltipContent side="top">{name}</TooltipContent>
        </Tooltip>
        <small>{meta}</small>
      </span>
      {added ? (
        <Badge variant="outline">
          {translateCopy('add.addedAs', { kind: translateCopy(added === 'dependencies' ? 'relation.dependency' : 'relation.conflict') })}
        </Badge>
      ) : null}
      <Button
        disabled={!editable || added !== null || range === null}
        onClick={() => { if (range !== null) onAdd(addKind, target.targetId, range); }}
        size="sm"
        title={range === null ? translateCopy('add.noVersions') : undefined}
        type="button"
        variant="outline"
      >
        {translateCopy(addKind === 'dependencies' ? 'add.addDependency' : 'add.addConflict')}
      </Button>
    </li>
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
        value: relationsSectionValue(loaded),
      };
    })),
    save: (value: AuthoringDraftRelationsValue, expectedRevision: number) => (
      saveRelationsSection(initial.draftId, expectedRevision, value)
    ),
  }), [initial.draftId]);
  const controller = useDraftSection<AuthoringDraftRelationsValue>('relations', {
    revision: initial.revision,
    value: relationsSectionValue(initial),
  }, adapter);
  useAutosave(controller);
  useDraftWebMcpSectionPort({
    sectionId: 'relations',
    target: { kind: 'relations', label: translateCopy('relations.title') },
    valueSchema: workshopDraftWebMcpValueSchemas.relations,
    editable,
  });
  const projectionRevision = useDraftCoordinatorSelector(draftProjectionRevision);
  const value = controller.snapshot.value;
  const [addKind, setAddKind] = useState<RelationKind>('dependencies');
  const [query, setQuery] = useState('');
  const [feedback, setFeedback] = useState('');
  const [customKeys, setCustomKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [touchedRangeKeys, setTouchedRangeKeys] = useState<ReadonlySet<string>>(() => new Set());
  const pendingFocusIdRef = useRef<string | null>(null);
  const searchState = useRegistryTargetSearch(query);
  const results = useMemo(
    () => (searchState.data ?? []).filter(({ targetId }) => targetId !== packageId),
    [packageId, searchState.data],
  );
  const searching = searchState.isLoading || searchState.isValidating;
  const searchMessage = searchState.error
    ? presentWorkshopAuthoringFailure(searchState.error, translateCopy('add.searchFailed'), locale)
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
    const targetId = pendingFocusIdRef.current;
    if (targetId === null) return;
    pendingFocusIdRef.current = null;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById(targetId)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [value, customKeys]);

  function forget(set: ReadonlySet<string>, key: string): ReadonlySet<string> {
    if (!set.has(key)) return set;
    const remaining = new Set(set);
    remaining.delete(key);
    return remaining;
  }

  function addRelation(kind: RelationKind, targetId: string, range: string) {
    if (!editable || declaredRelationKind(value, targetId) !== null) return;
    pendingFocusIdRef.current = relationTypeId(relationLocator(kind, targetId));
    controller.update({ ...value, [kind]: { ...value[kind], [targetId]: range } });
    setQuery('');
    setFeedback(translateCopy(kind === 'dependencies' ? 'relations.dependencyAdded' : 'relations.conflictAdded'));
  }

  function changeRange(kind: RelationKind, targetId: string, range: string) {
    controller.update({ ...value, [kind]: { ...value[kind], [targetId]: range } });
    setFeedback('');
  }

  function pickType(kind: RelationKind, targetId: string, type: RangeType, range: string) {
    const key = relationRangeKey(kind, targetId);
    const locator = relationLocator(kind, targetId);
    if (type === 'custom') {
      setCustomKeys((current) => current.has(key) ? current : new Set(current).add(key));
      pendingFocusIdRef.current = relationFieldId(locator);
    } else {
      setCustomKeys((current) => forget(current, key));
      setTouchedRangeKeys((current) => forget(current, key));
      pendingFocusIdRef.current = relationTypeId(locator);
    }
    if (range !== value[kind][targetId]) changeRange(kind, targetId, range);
  }

  function blurRange(kind: RelationKind, targetId: string) {
    const key = relationRangeKey(kind, targetId);
    setTouchedRangeKeys((current) => current.has(key) ? current : new Set(current).add(key));
  }

  function removeRelation(kind: RelationKind, targetId: string, name: string, focusTargetId: string) {
    const key = relationRangeKey(kind, targetId);
    setTouchedRangeKeys((current) => forget(current, key));
    setCustomKeys((current) => forget(current, key));
    const next = { ...value[kind] };
    delete next[targetId];
    pendingFocusIdRef.current = focusTargetId;
    controller.update({ ...value, [kind]: next });
    setFeedback(translateCopy('relations.removed', { name }));
  }

  /** Applies the one-step fix of a relation that still names a card component. */
  function fixRetiredComponentRelation(kind: RelationKind, componentId: string, focusTargetId: string) {
    if (!editable) return;
    const fix = retiredComponentRelationFix(value, kind, componentId);
    pendingFocusIdRef.current = fix.kind === 'replace'
      ? relationTypeId(relationLocator(kind, fix.targetId))
      : focusTargetId;
    const key = relationRangeKey(kind, componentId);
    setTouchedRangeKeys((current) => forget(current, key));
    setCustomKeys((current) => forget(current, key));
    controller.update(applyRetiredComponentRelationFix(value, kind, componentId));
  }

  const feedbackText = editable ? feedback : translateCopy('relations.readOnly');
  const showResults = searchState.normalizedQuery !== '';

  const lists = (['dependencies', 'conflicts'] as const).map((kind) => {
    const entries = Object.entries(value[kind]);
    const title = translateCopy(kind === 'dependencies' ? 'list.dependencies' : 'list.conflicts');
    return (
      <section
        aria-labelledby={`relation-list-${kind}-title`}
        className="c-panel c-relations-card"
        id={`relation-list-${kind}`}
        key={kind}
        tabIndex={-1}
      >
        <div className="c-relations-card__head">
          <h3 id={`relation-list-${kind}-title`}>{title}</h3>
          {kind === 'dependencies' ? (
            <HelpHint label={title} size="compact">{translateCopy('list.dependenciesHelp')}</HelpHint>
          ) : null}
          <span className="c-relations-card__aside">{entries.length}</span>
        </div>
        {entries.length === 0 ? (
          <p className="c-relations-hint">
            {translateCopy(kind === 'dependencies' ? 'list.noDependencies' : 'list.noConflicts')}
          </p>
        ) : (
          <ul className="c-relations-rows">
            {entries.map(([targetId, range], index) => {
              const key = relationRangeKey(kind, targetId);
              const adjacent = entries[index + 1]?.[0] ?? entries[index - 1]?.[0] ?? null;
              const focusAfterRemoval = adjacent
                ? relationRemoveButtonId(kind, adjacent)
                : 'relation-search';
              return (
                <RelationRow
                  editable={editable}
                  forcedCustom={customKeys.has(key)}
                  key={targetId}
                  kind={kind}
                  onBlurRange={() => blurRange(kind, targetId)}
                  onChangeRange={(next) => changeRange(kind, targetId, next)}
                  onFixRetired={() => fixRetiredComponentRelation(kind, targetId, focusAfterRemoval)}
                  onPickType={(type, next) => pickType(kind, targetId, type, next)}
                  onRemove={(name) => removeRelation(kind, targetId, name, focusAfterRemoval)}
                  retiredFix={isRetiredComponentRelation(targetId)
                    ? retiredComponentRelationFix(value, kind, targetId)
                    : null}
                  range={range}
                  showError={touchedRangeKeys.has(key)}
                  targetId={targetId}
                />
              );
            })}
          </ul>
        )}
      </section>
    );
  });

  return (
    <section className="c-ed-section c-relations">
      <SectionHead
        actions={(
          <span aria-live="polite" className="c-relations__feedback" role="status" title={feedbackText}>
            {feedbackText}
          </span>
        )}
        headingId="relations-title"
        title={translateCopy('relations.title')}
        titleExtras={(
          <HelpHint label={translateCopy('relations.title')}>{translateCopy('relations.help')}</HelpHint>
        )}
      />
      <div className="c-relations__page">
        <div className="c-relations__main">
          <section aria-labelledby="relation-add-title" className="c-panel c-relations-card">
            <div className="c-relations-card__head">
              <h3 id="relation-add-title">{translateCopy('add.title')}</h3>
              <HelpHint label={translateCopy('add.title')} size="compact">{translateCopy('add.help')}</HelpHint>
            </div>
            <div className="c-relations-add">
              <label className="c-relations-search">
                <Search aria-hidden="true" />
                <input
                  aria-describedby={searchMessage ? 'relation-search-error' : undefined}
                  aria-label={translateCopy('add.searchLabel')}
                  autoComplete="off"
                  disabled={!editable}
                  id="relation-search"
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Escape' && query) {
                      event.preventDefault();
                      setQuery('');
                    }
                  }}
                  placeholder={translateCopy('add.searchPlaceholder')}
                  type="search"
                  value={query}
                />
              </label>
              <div aria-label={translateCopy('add.as')} className="c-segmented" role="group">
                {(['dependencies', 'conflicts'] as const).map((kind) => (
                  <button
                    aria-pressed={addKind === kind}
                    className="c-segmented__item"
                    disabled={!editable}
                    key={kind}
                    onClick={() => setAddKind(kind)}
                    type="button"
                  >
                    {translateCopy(kind === 'dependencies' ? 'relation.dependency' : 'relation.conflict')}
                  </button>
                ))}
              </div>
            </div>
            <div className="c-relations-add__results">
              {!showResults ? (
                <div aria-label={translateCopy('add.common')} className="c-relations-shortcuts" role="group">
                  <span className="c-relations-hint">{translateCopy('add.common')}</span>
                  <CommonRelationShortcuts
                    editable={editable}
                    onAdd={addRelation}
                    value={value}
                  />
                  <span className="c-relations-hint c-relations-shortcuts__hint">{translateCopy('add.searchHint')}</span>
                </div>
              ) : searchMessage ? (
                <div className="c-relations-search-error">
                  <p className="c-relations-hint is-error" id="relation-search-error" role="alert">{searchMessage}</p>
                  <AuthoringFailureReport error={searchState.error} operation="list_targets" />
                  <Button
                    onClick={() => { retryRead(() => searchState.mutate()); }}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {translateCopy('add.retry')}
                  </Button>
                </div>
              ) : results.length > 0 ? (
                <ul aria-label={translateCopy('add.results')} className="c-relations-results">
                  {results.map((target) => (
                    <SearchResult
                      addKind={addKind}
                      added={declaredRelationKind(value, target.targetId)}
                      editable={editable}
                      key={`${target.kind}:${target.targetId}`}
                      onAdd={addRelation}
                      target={target}
                    />
                  ))}
                </ul>
              ) : (
                <p className="c-relations-hint" role="status">
                  {searching ? translateCopy('add.searching') : translateCopy('add.noResults')}
                </p>
              )}
            </div>
          </section>
          {lists}
        </div>
        <aside className="c-relations__aside">
          <RelationsPreview
            draftId={initial.draftId}
            packageId={packageId}
            revision={projectionRevision}
          />
        </aside>
      </div>
    </section>
  );
}
