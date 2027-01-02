'use client';

import { DAOYUAN_CORE_ID, isCardOwner } from '@daoyuan/content/workshop-identity';
import { messageParts } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { CircleAlert, CircleCheck, CircleX, FileText, Layers3, LocateFixed, Package, Trash2, TriangleAlert, X } from 'lucide-react';
import { Fragment, useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react';

import type {
  ConfigurationSurface,
  ConfigurationItemStatusV1,
  ConfigurationOverviewGroupNodeV1,
  ConfigurationOverviewMissingNodeV1,
  LocalPreviewActionResult,
  LocalPreviewBundle,
  LocalPreviewAnalysis,
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';
import {
  configurationChecksSummary,
  configurationItemBlocked,
  configurationItemType,
  configurationPublisherKey,
  localPreviewDiagnosticCategoriesV1,
} from '@daoyuan/previewer/view-model';
import { localPreviewOverlayToneV1 } from '@daoyuan/previewer/view-model/overlay-summary';

import {
  localPreviewConflictNodeAction,
  localPreviewConflictNodeActionLabel,
  type LocalPreviewConflictNodeAction,
} from '../conflict-action';
import { getLocalPreviewDiagnosticOverlayCopy, localPreviewDiagnosticFindingCopy } from '../diagnostic-copy';
import { replacementEntryTarget } from '../diagnostic-detail-text';
import { diagnosticCode, diagnosticText, type LocalPreviewDiagnosticText } from '../diagnostic-text';
import { localPreviewDiagnosticCategoryMessageKeys } from '../diagnostic-message-keys';
import { localPreviewNodeLabelText } from '../node-label-text';
import { ConfigurationDiffList } from './ConfigurationDiffList';
import { FindingBody, FindingEvidence, findingItem, FindingGuidance, FindingText, type ConfigurationFindingLinks } from './ConfigurationFinding';
import { BundleDetail, ConfigurationItemDetail, useConfigurationAction, type ConfigurationDetailControls, type ConfigurationItemSelection } from './ConfigurationItemDetail';
import {
  configurationGroupFacts,
  configurationGroupName,
  configurationGroupStatus,
  configurationItemStatusText,
  configurationItemVersion,
  configurationMissingRelation,
  configurationPublisherText,
  configurationIdText,
  configurationRangeText,
  configurationTypeText,
  type ConfigurationTranslator,
} from './configuration-text';
import { configurationTypeIcons } from './ConfigurationMap';
import type { ConfigurationPhoneItemIdentity } from './ConfigurationPhone';
import styles from './configuration.module.css';

export type ConfigurationInspectorTab = 'details' | 'checks' | 'adjustments';

export type ConfigurationInspectorSelection =
  | Readonly<{ kind: 'bundle'; bundle: LocalPreviewBundle; title: string; node: LocalPreviewGraphNodeViewModelV1 | null }>
  | (Readonly<{ kind: 'item' }> & ConfigurationItemSelection)
  | Readonly<{ kind: 'group'; group: ConfigurationOverviewGroupNodeV1 }>
  | Readonly<{ kind: 'missing'; missing: ConfigurationOverviewMissingNodeV1 }>
  | null;

type ConfigurationFindingActions = Readonly<Partial<Record<
  LocalPreviewDiagnosticOverlayViewModelV1['items'][number]['code'], ReactNode
>>>;

/** The item, and the entry when there is one, whose finding Checks opens at; each press is a new request. */
export type ConfigurationChecksTarget = Readonly<{ nodeId: string; entryId?: string | undefined }>;

export interface ConfigurationInspectorProps extends ConfigurationDetailControls {
  tab: ConfigurationInspectorTab;
  onTabChange(tab: ConfigurationInspectorTab): void;
  hasCard: boolean;
  analysis: LocalPreviewAnalysis;
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  diff: LocalPreviewUnifiedDiffViewModelV1;
  selection: ConfigurationInspectorSelection;
  statuses: ReadonlyMap<string, ConfigurationItemStatusV1>;
  labelOf(nodeId: string): string;
  isCore(nodeId: string): boolean;
  /** Direct dependents of each item, to name the impact of removing it. */
  dependentsOf(nodeId: string): readonly string[];
  requirementsOf(nodeId: string): readonly string[];
  conflictsOf(nodeId: string): readonly string[];
  /** Selects an item; with an entry, its details open at that entry. */
  onSelectItem(nodeId: string, entryId?: string): void;
  onOpenGroupList(groupId: string): void;
  /** The group whose members the map draws, if any; Draw members on a group toggles it. */
  drawnGroupId?: string | null;
  onToggleGroupMembers?(group: ConfigurationOverviewGroupNodeV1): void;
  runConflictAction(action: LocalPreviewConflictNodeAction): Promise<LocalPreviewActionResult>;
  /** What only the session can offer for a finding: an installation to add, or a failed read's report to copy. */
  findingActions?: ConfigurationFindingActions | undefined;
  /** What saving the plan does beyond the changes listed in Adjustments. */
  plannedEffects?: ReactNode;
  /** The entries a reimport reset for Workshop Injection, and the action that plans to restore them. */
  injectionReset?: Readonly<{
    text: string;
    targets: Parameters<ConfigurationDetailControls['restoreReplacementTargets']>[0];
  }>;
  /** The declared range on the line from a dependent to what it builds on, or between two conflicting items. */
  rangeOf?(sourceId: string, targetId: string): string | null;
  /** The overview group an item folds into, when it is not drawn on its own. */
  groupOf?(nodeId: string): ConfigurationOverviewGroupNodeV1 | null;
  onSelectGroup?(group: ConfigurationOverviewGroupNodeV1): void;
  /** Where the card comes from, which words what saving means. */
  surface?: ConfigurationSurface;
  /** Actions available alongside the checks summary. */
  checksAction?: ReactNode;
  checksTarget?: ConfigurationChecksTarget | null;
  /** Opens Checks at what it says about an item or one of its entries. */
  onShowChecks(target: ConfigurationChecksTarget): void;
  undoDepth: number;
  mutationDisabled: boolean;
  onUndo(): void;
  onResetAll(): void;
}

type OverlayFinding = LocalPreviewDiagnosticOverlayViewModelV1['items'][number];

const RELATION_PILLS = 8;

type RelationPill = Readonly<{
  key: string;
  label: string;
  /** The declared range, or what a group's members build on; drawn in mono after the name. */
  range: string | null;
  tone?: 'danger' | 'group';
  onSelect(): void;
}>;

function RelationList({ pills }: Readonly<{ pills: readonly RelationPill[] }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  if (pills.length === 0) return <dd className={styles.muted}>{t('inspector.nothing')}</dd>;
  return (
    <dd>
      {pills.slice(0, RELATION_PILLS).map((pill) => (
        <button className={styles.pill} data-tone={pill.tone} key={pill.key} onClick={pill.onSelect} type="button">
          <span className={styles.pill__name}>{pill.label}</span>
          {pill.range ? <>{' '}<code>{pill.range}</code></> : null}
        </button>
      ))}
      {pills.length > RELATION_PILLS ? <span className={styles.muted}>{t('inspector.more', { count: pills.length - RELATION_PILLS })}</span> : null}
    </dd>
  );
}

type RelationContext = Readonly<{
  labelOf(nodeId: string): string;
  isCore(nodeId: string): boolean;
  onSelect(nodeId: string): void;
  groupOf?(nodeId: string): ConfigurationOverviewGroupNodeV1 | null;
  onSelectGroup?(group: ConfigurationOverviewGroupNodeV1): void;
}>;

/**
 * Pills for related items, each with its declared range. Dependents the overview folds into a group join one pill
 * for that group, which opens it, so a widely used item names its dependents the way the map draws them. Group pills
 * lead, then the items outside any group, in their order.
 */
function relationPills(
  ids: readonly string[],
  rangeFor: (id: string) => string | null,
  context: RelationContext,
  t: ConfigurationTranslator,
  options: Readonly<{ tone?: 'danger'; foldGroups?: boolean }> = {},
): RelationPill[] {
  const groupPills: RelationPill[] = [];
  const pills: RelationPill[] = [];
  const groups = new Set<string>();
  for (const id of ids) {
    const group = options.foldGroups && context.onSelectGroup ? context.groupOf?.(id) ?? null : null;
    if (group) {
      if (groups.has(group.id)) continue;
      groups.add(group.id);
      groupPills.push({
        key: group.id,
        label: configurationGroupName(group, t),
        range: configurationGroupStatus(group, context.labelOf, context.isCore, t),
        tone: 'group',
        onSelect: () => context.onSelectGroup?.(group),
      });
      continue;
    }
    const range = rangeFor(id);
    pills.push({
      key: id,
      label: context.labelOf(id),
      range: range === null ? null : configurationRangeText(range, t),
      tone: options.tone,
      onSelect: () => context.onSelect(id),
    });
  }
  return [...groupPills, ...pills];
}

/** Dependents counted by their type when they share one, "36 MODs", or else as items. */
function dependentsText(
  dependents: readonly string[],
  nodeOf: (nodeId: string) => LocalPreviewGraphNodeViewModelV1 | undefined,
  t: ConfigurationTranslator,
): string {
  const types = new Set(dependents.map((id) => {
    const dependent = nodeOf(id);
    return dependent ? configurationItemType(dependent) : null;
  }));
  const [type] = types;
  const count = dependents.length;
  return types.size === 1 && type ? t(`group.name.${type}`, { count }) : t('inspector.items', { count });
}

function itemBy(node: LocalPreviewGraphNodeViewModelV1, t: ConfigurationTranslator): string {
  const type = configurationItemType(node);
  const publisher = configurationPublisherKey(node);
  if (type === 'core') return t('inspector.core');
  return publisher === null ? '' : configurationPublisherText(publisher, node.publisherName, t);
}

/** Start a newly chosen card or entry at the top, even when a built-in and a group share their title. */
function itemKey(selection: Extract<ConfigurationInspectorSelection, { kind: 'item' | 'bundle' }>) {
  return selection.kind === 'bundle' ? selection.bundle.packageId
    : JSON.stringify([selection.node.nodeId, selection.group?.id, selection.entryId]);
}

/** The inspector's identity block: the type's tile, the name with its type and version, then who made it and its ID. */
function ItemIdentity({ selection, labelOf }: Readonly<{
  selection: Extract<ConfigurationInspectorSelection, { kind: 'item' | 'bundle' }>;
  labelOf(nodeId: string): string;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const { node } = selection;
  const identity = configurationItemSheetIdentity(selection, t);
  const version = node && configurationItemVersion(node);
  const by = node && itemBy(node, t);
  return (
    <div className={styles.ihead} data-variant="item">
      <span aria-hidden="true" className={styles.ihead__tile}>{identity.icon}</span>
      <h3>
        <span className={styles.ihead__name}>{selection.kind === 'bundle' ? selection.title : selection.group?.displayName ?? labelOf(selection.node.nodeId)}</span>
        {' '}<span className={styles.tag}>{identity.tag}</span>
        {version ? <>{' '}<span className={cn(styles.tag, styles.tag__mono)}>{version}</span></> : null}
      </h3>
      <p>
        {by ? <span>{by} · </span> : null}
        {node ? <code title={node.ownerId}>{configurationIdText(node)}</code> : t('bundle.absent')}
      </p>
    </div>
  );
}

/**
 * An item's identity for its phone sheet's head: the type's tile, its type tag, then its version and who made it.
 * The sheet's title names it.
 */
export function configurationItemSheetIdentity(
  selection: Extract<ConfigurationInspectorSelection, { kind: 'item' | 'bundle' }>,
  t: ConfigurationTranslator,
): ConfigurationPhoneItemIdentity {
  const { node } = selection;
  const type = node ? configurationItemType(node) : 'dlc';
  const TypeIcon = configurationTypeIcons[type];
  const version = node && configurationItemVersion(node);
  const by = node ? itemBy(node, t) : t('bundle.absent');
  return {
    key: itemKey(selection),
    icon: <TypeIcon />,
    tag: selection.kind === 'bundle' ? t('bundle.title') : selection.group ? t('entryGroup.kind') : configurationTypeText(type, t),
    meta: (
      <>
        {version ? <code>{version}</code> : null}
        {version && by ? ' · ' : null}
        {by}
      </>
    ),
  };
}

/** The finding that says what is wrong with an item: what blocks it first, then a notice. */
function itemFinding(
  { items }: Pick<LocalPreviewDiagnosticOverlayViewModelV1, 'items'>,
  { nodeId, entryId }: ConfigurationChecksTarget,
): OverlayFinding | undefined {
  const names = (item: OverlayFinding) => (entryId === undefined
    ? item.nodeIds.includes(nodeId)
    : item.details.some(detail => 'entryId' in detail && detail.entryId === entryId));
  return items.find(item => item.severity === 'blocked' && names(item)) ?? items.find(names);
}

/**
 * What the selected item needs, as a note over its details: a conflict or missing requirement with the existing
 * fix, an adjustment, or what the checks found wrong with it, and a way to that finding in Checks.
 */
function ItemNote({
  node,
  status,
  overlay,
  labelOf,
  dependentsOf,
  runConflictAction,
  onShowChecks,
  onSelectItem,
  graph,
  conflictsOf,
  short = false,
}: Readonly<{
  node: LocalPreviewGraphNodeViewModelV1;
  status: ConfigurationItemStatusV1;
  /** The note says what the item conflicts with or requires, as the board does. */
  graph: LocalPreviewGraphViewModelV1;
  /** A phone sheet's note: the conflict in one short sentence, as its board words it. */
  short?: boolean;
}> & Pick<
  ConfigurationInspectorProps,
  'overlay' | 'labelOf' | 'dependentsOf' | 'runConflictAction' | 'onShowChecks' | 'onSelectItem' | 'conflictsOf'
>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const { locale } = useLocale();
  const { busy, failureOf, run } = useConfigurationAction();
  const finding = itemFinding(overlay, { nodeId: node.nodeId });
  const nodeOf = (id: string) => graph.nodes.find((candidate) => candidate.nodeId === id);
  const partner = conflictsOf(node.nodeId).map(nodeOf).find((candidate) => candidate !== undefined) ?? null;
  const installing = (item: LocalPreviewGraphNodeViewModelV1) => !item.membership.actual && item.membership.proposed;
  const versionOf = (item: LocalPreviewGraphNodeViewModelV1) => item.versions.proposed ?? item.versions.actual ?? '';
  const gap = locale === 'zh' ? '' : ' ';
  // "36 MODs build on it": dependents named by their type when they share one.
  const builtOn = () => {
    const dependents = dependentsOf(node.nodeId);
    return dependents.length === 0 ? null : t('note.buildOnIt', { what: dependentsText(dependents, nodeOf, t) });
  };
  // The finding in Checks' own words, with the first thing it names.
  const diagnosis = (item: OverlayFinding): ReactNode => {
    const copy = localPreviewDiagnosticFindingCopy(item, graph, locale, graphT);
    const evidence = copy.relations[0]?.text ?? copy.details[0]?.text;
    return (
      <>
        <strong>{copy.title}{locale === 'zh' ? '。' : '.'}</strong>
        {evidence ? <>{gap}<FindingText links={{ has: (id) => nodeOf(id) !== undefined, onSelectItem }} text={evidence} /></> : null}
      </>
    );
  };
  // The board marks every item note with the same warning triangle; its tone colours it.
  let tone: 'danger' | 'gold' | 'muted';
  let text: ReactNode;
  // The fix the note offers: cancelling the partner's pending install is gentler than removing this item.
  let fixTarget: LocalPreviewGraphNodeViewModelV1 = node;
  if (status === 'action') {
    tone = 'danger';
    const missing = configurationMissingRelation(graph, node.nodeId);
    if (partner && installing(node)) {
      text = t('note.preparedConflict', { version: versionOf(node), name: labelOf(partner.nodeId) });
    } else if (partner) {
      if (installing(partner)) fixTarget = partner;
      text = [
        t(short ? 'note.conflictWithShort' : 'note.conflictWith', { name: labelOf(partner.nodeId), version: versionOf(partner) }),
        builtOn(),
      ].filter(Boolean).join(gap);
    } else if (missing) {
      text = t('note.requires', { name: missing.targetOwnerId, range: configurationRangeText(missing.ranges.proposed, t) });
    } else text = finding ? diagnosis(finding) : configurationItemStatusText(node, status, graphT, t);
  } else if (status === 'changed') {
    tone = 'gold';
    const removing = node.membership.actual && !node.membership.proposed;
    if (removing) {
      tone = 'muted';
      const dependents = dependentsOf(node.nodeId).length;
      text = `${t('note.willUninstall', { version: versionOf(node) })} ${dependents === 0 ? t('note.nothingDepends') : t('note.dependOn', { count: dependents })}`;
    } else if (node.change === 'version-changed' && node.hardPinned && node.versions.actual && node.versions.proposed) {
      text = t('note.lockedAt', { version: node.versions.proposed, installed: node.versions.actual });
    } else if (node.change === 'settings-changed' && node.changedEntryCount > 0) {
      text = t('note.entriesAdjusted', { count: node.changedEntryCount });
    } else {
      text = configurationItemStatusText(node, status, graphT, t);
    }
  } else if (finding) {
    tone = 'muted';
    text = diagnosis(finding);
  } else return null;
  const action = status === 'action' ? localPreviewConflictNodeAction(fixTarget) : null;
  const actionLabel = action === null ? null
    : fixTarget === node && action.kind === 'cancel-package-install' ? t('note.cancelInstall')
      : localPreviewConflictNodeActionLabel(action, labelOf(fixTarget.nodeId), graphT);
  const showChecks = status === 'action' || finding !== undefined;
  return (
    <div className={styles.note} data-tone={tone} role="status">
      <TriangleAlert aria-hidden="true" className={styles.note__icon} />
      <p>{text}</p>
      {action || showChecks ? (
        <div className={styles.note__actions}>
          {action ? (
            <Button
              aria-busy={busy || undefined}
              disabled={busy}
              onClick={() => void run(fixTarget.nodeId, () => runConflictAction(action))}
              size="sm"
              type="button"
              variant="outline"
            >
              {actionLabel}
            </Button>
          ) : null}
          {showChecks ? (
            <Button onClick={() => onShowChecks({ nodeId: node.nodeId })} size="sm" type="button" variant="outline">
              {t('inspector.showInChecks')}
            </Button>
          ) : null}
          {failureOf(fixTarget.nodeId)}
        </div>
      ) : null}
    </div>
  );
}

function GroupDetails({
  group,
  statuses,
  labelOf,
  isCore,
  onOpenList,
  onSelect,
  drawn = false,
  onToggleMembers,
}: Readonly<{
  group: ConfigurationOverviewGroupNodeV1;
  statuses: ReadonlyMap<string, ConfigurationItemStatusV1>;
  labelOf(nodeId: string): string;
  isCore(nodeId: string): boolean;
  onOpenList(): void;
  onSelect(nodeId: string): void;
  /** Whether the map draws this group's members in place of its stack. */
  drawn?: boolean;
  onToggleMembers?(): void;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const anchors = group.anchorNodeIds.map(labelOf).join(graphT('graph.separator.comma'));
  const breakdown = [
    [t('inspector.enabled'), group.counts.enabled],
    [t('inspector.updates'), group.counts.updates],
    [t('inspector.adjusted'), group.memberNodeIds.filter((id) => statuses.get(id) === 'changed').length],
  ] as const;
  return (
    <div className={styles.pane}>
      <div className={styles.ihead} data-variant="item">
        <span aria-hidden="true" className={styles.ihead__tile}><Layers3 /></span>
        <h3>
          <span className={styles.ihead__name}>
            {configurationGroupName(group, t)} {configurationGroupStatus(group, labelOf, isCore, t)}
          </span>
          {' '}<span className={styles.tag}>{t('group.tag')}</span>
          {' '}<span className={cn(styles.tag, styles.tag__mono)}>{t('inspector.items', { count: group.memberNodeIds.length })}</span>
        </h3>
        <p>
          {group.publisherCount > 0 ? <span>{t('inspector.publisherCount', { count: group.publisherCount })} · </span> : null}
          <span>{configurationGroupFacts(group, t)}</span>
        </p>
      </div>
      <div className={styles.iacts}>
        <Button className={styles.goldAction} onClick={onOpenList} size="sm" type="button" variant="outline">{t('inspector.openList')}</Button>
        {onToggleMembers ? (
          <Button aria-pressed={drawn} onClick={onToggleMembers} size="sm" type="button" variant="outline">
            {drawn ? t('inspector.foldMembers') : t('inspector.drawMembers')}
          </Button>
        ) : null}
      </div>
      <section aria-label={t('inspector.relations')} className={styles.section}>
        <h4 className={styles.section__head}>{t('inspector.relations')}</h4>
        <dl className={styles.relations}>
          <dt>{t('inspector.dependsOn')}</dt>
          <RelationList pills={relationPills(group.anchorNodeIds, () => null, { labelOf, isCore, onSelect }, t)} />
        </dl>
      </section>
      <section aria-label={t('inspector.inGroup')} className={styles.section}>
        <h4 className={styles.section__head}>{t('inspector.inGroup')}</h4>
        <dl className={styles.breakdown}>
          {breakdown.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <p className={styles.why}>
          {group.anchorNodeIds.length > 0 ? t('inspector.groupWhy', { anchors }) : t('inspector.groupWhyNone')}
        </p>
      </section>
    </div>
  );
}

function MissingDetails({
  missing,
  labelOf,
  isCore,
  onSelect,
}: Readonly<{
  missing: ConfigurationOverviewMissingNodeV1;
  labelOf(nodeId: string): string;
  isCore(nodeId: string): boolean;
  onSelect(nodeId: string): void;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  return (
    <div className={styles.pane}>
      <div className={styles.ihead}>
        <span aria-hidden="true" className={styles.ihead__tile}><Package /></span>
        <h3>{missing.targetOwnerId}</h3>
        <p>{t('inspector.missingTitle')}</p>
      </div>
      <div className={styles.note} data-tone="danger" role="status">
        <CircleAlert aria-hidden="true" className={styles.note__icon} />
        <p>{t('inspector.missingText', {
          names: missing.requiredByNodeIds.map(labelOf).join(graphT('graph.separator.comma')),
          target: missing.targetOwnerId,
          ranges: missing.ranges.join(', '),
        })}</p>
      </div>
      <section aria-label={t('inspector.relations')} className={styles.section}>
        <h4 className={styles.section__head}>{t('inspector.relations')}</h4>
        <dl className={styles.relations}>
          <dt>{t('inspector.requiredBy')}</dt>
          <RelationList pills={relationPills(missing.requiredByNodeIds, () => null, { labelOf, isCore, onSelect }, t)} />
        </dl>
      </section>
    </div>
  );
}

const SUMMARY_ICONS = { danger: CircleX, muted: CircleCheck, warning: TriangleAlert } as const;

/**
 * The checks over the whole card: a summary note, then one card per finding, those to resolve first and then
 * notices. Each card names its category, says what is wrong and for whom, and carries the existing fixes and a way
 * to the item on the map; every item it names opens that item. Items the checks mark but no finding names get a card
 * of their own.
 */
export function ConfigurationChecksPane({
  analysis,
  graph,
  overlay,
  statuses,
  labelOf,
  dependentsOf,
  onSelectItem,
  runConflictAction,
  injectionReset,
  findingActions,
  checksTarget = null,
  applySwitchAction,
  restoreReplacementTargets,
  mutationDisabled,
  variant = 'inspector',
  summaryAction,
}: Readonly<Pick<ConfigurationInspectorProps,
  'analysis' | 'graph' | 'overlay' | 'statuses' | 'labelOf' | 'dependentsOf' | 'onSelectItem' | 'runConflictAction' | 'injectionReset'
  | 'findingActions' | 'checksTarget' | 'applySwitchAction' | 'restoreReplacementTargets' | 'mutationDisabled'
> & {
  variant?: 'inspector' | 'sheet';
  /** The inspector shows these actions in its summary note. */
  summaryAction?: ReactNode;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const { locale } = useLocale();
  const resolveId = useId();
  const noticeId = useId();
  const { pending, busy, failureOf, run } = useConfigurationAction(mutationDisabled);
  const paneRef = useRef<HTMLDivElement | null>(null);
  // Opened from an item, the pane starts at what it says about that item.
  useEffect(() => {
    if (checksTarget === null) return;
    const opened = paneRef.current?.querySelector<HTMLElement>('[data-opened]');
    opened?.scrollIntoView?.({ block: 'nearest' });
    opened?.focus({ preventScroll: true });
  }, [checksTarget]);
  const nodes = new Map(graph.nodes.map((node) => [node.nodeId, node] as const));
  const links: ConfigurationFindingLinks = {
    has: (nodeId) => nodes.has(nodeId),
    onSelectItem,
    entryAction(detail) {
      const { entryId } = detail;
      const directory = detail.kind === 'static-directory';
      const name = directory ? detail.title : detail.source?.title ?? entryId;
      return { failure: failureOf(entryId), button: (
        <Button
          aria-busy={pending === entryId || undefined}
          aria-label={t(directory ? 'checks.disableNamed' : 'checks.restoreNamed', { name })}
          disabled={busy}
          onClick={() => void run(entryId, () => directory
            ? applySwitchAction({ kind: 'set-entry-enabled', owner: { kind: 'core', id: DAOYUAN_CORE_ID }, entryId, enabled: false })
            : restoreReplacementTargets([{ packageId: detail.packageId, entryId }]))}
          size="sm"
          type="button"
          variant="outline"
        >
          {t(directory ? 'checks.disableDirectory' : 'checks.restoreEntry')}
        </Button>
      ) };
    },
  };
  const item = (nodeId: string) => findingItem(nodeId, labelOf(nodeId));
  const sheet = variant === 'sheet';
  const counts = configurationChecksSummary(graph, overlay, statuses);
  const { blocked, unnamed, notices } = counts;
  const opened = checksTarget && (itemFinding(overlay, checksTarget)?.code ?? checksTarget.nodeId);
  // The finding that blocks on one reset entry restores it on its own line.
  const resetFinding = injectionReset && overlay.items.find(({ code }) => (
    code === 'INJECTION_ENTRIES_RESET' || (code === 'CHARACTER_POOL_SLOT_INVALID' && injectionReset.targets.length > 1)
  ));
  const resetAction = injectionReset && resetFinding && (
    <Fragment key="injection-reset">
      <Button
        disabled={busy}
        onClick={() => void run('injection-reset', () => restoreReplacementTargets(injectionReset.targets))}
        size="sm"
        type="button"
        variant="outline"
      >
        {t('injection.reset.restore')}
      </Button>
      {failureOf('injection-reset')}
    </Fragment>
  );
  const sessionActions = (finding: OverlayFinding) => {
    const action = findingActions?.[finding.code];
    return [
      ...(finding === resetFinding ? [resetAction] : []),
      ...(action ? [<Fragment key="session">{action}</Fragment>] : []),
    ];
  };

  // What builds on an item matters where the way out removes it, which the core never is.
  const impactOf = (nodeIds: readonly string[]) => {
    const nodeId = nodeIds.find((id) => nodes.get(id)?.kind !== 'core' && dependentsOf(id).length > 0);
    if (nodeId === undefined) return null;
    const dependents = dependentsOf(nodeId);
    const count = dependents.length;
    const name = item(nodeId);
    // A phone card says who builds on it in one clause: "36 MODs build on 青云宗扩展."
    const text = sheet
      ? messageParts(t('checks.impactShort'), { what: dependentsText(dependents, (id) => nodes.get(id), t), name })
      : messageParts(t(count === 1 ? 'checks.impactOne' : 'checks.impact'), { count, name });
    return <p><FindingText links={links} text={text} /></p>;
  };
  // The items a finding concerns that its lines don't name.
  const affectedItems = (affected: readonly Readonly<{ nodeId: string; name: string }>[]) => (affected.length === 0 ? null : (
    <dl className={cn(styles.relations, styles.finding__affected)}>
      <dt>{t('checks.affects')}</dt>
      <RelationList pills={affected.map(({ nodeId, name }) => ({ key: nodeId, label: name, range: null, onSelect: () => onSelectItem(nodeId) }))} />
    </dl>
  ));
  const focusLabel = t(sheet ? 'checks.focusMap' : 'checks.focus');
  const focusButton = (nodeId: string | undefined) => (nodeId === undefined || !nodes.has(nodeId) ? null : (
    <Button aria-label={focusLabel} onClick={() => onSelectItem(nodeId)} size="icon-sm" title={focusLabel} type="button" variant="ghost">
      <LocateFixed aria-hidden="true" />
    </Button>
  ));
  // A check that names a built-in entry opens it, where its original can be restored.
  const openEntry = ({ details }: (typeof blocked)[number]) => {
    const entry = details.map((detail) => (
      detail.kind === 'replacement' && isCardOwner(detail.packageId) ? replacementEntryTarget(detail) : null
    )).find((target) => target !== null && nodes.has(target.nodeId));
    return !entry ? null : (
      <Button
        aria-label={t('checks.openEntry')}
        onClick={() => onSelectItem(entry.nodeId, entry.entryId)}
        size="icon-sm"
        title={t('checks.openEntry')}
        type="button"
        variant="ghost"
      >
        <FileText aria-hidden="true" />
      </Button>
    );
  };
  // Cancelling a pending installation comes first, as the gentler fix, and alone on a phone card; removing what is
  // installed follows. The item's name stands by its icon: a conflict offers one for each side, and a touch screen
  // shows no tooltip.
  const fixes = (key: string, nodeIds: readonly string[]) => [...nodeIds].sort((left, right) => (
    Number(nodes.get(right)?.membership.actual === false) - Number(nodes.get(left)?.membership.actual === false)
  )).flatMap((nodeId) => {
    const node = nodes.get(nodeId);
    const action = node ? localPreviewConflictNodeAction(node) : null;
    if (!node || !action) return [];
    const actionKey = `${key}:${nodeId}`;
    const label = localPreviewConflictNodeActionLabel(action, labelOf(nodeId), graphT);
    const Icon = action.kind === 'cancel-package-install' ? X : Trash2;
    return [(
      <span className={styles.finding__fix} key={actionKey}>
        <span>{labelOf(nodeId)}</span>
        <Button
          aria-busy={pending === actionKey || undefined}
          aria-label={label}
          disabled={busy}
          onClick={() => void run(actionKey, () => runConflictAction(action))}
          size="icon-sm"
          title={label}
          type="button"
          variant="destructive"
        >
          <Icon aria-hidden="true" />
        </Button>
        {failureOf(actionKey)}
      </span>
    )];
  }).slice(0, sheet ? 1 : undefined);
  const card = (
    key: string,
    severity: 'blocked' | 'warning',
    category: string,
    focusId: string | undefined,
    body: ReactNode,
    actions: readonly ReactNode[],
    entryButton: ReactNode = null,
  ) => (
    <article
      className={styles.finding}
      data-opened={key === opened || undefined}
      data-sev={severity}
      key={key}
      tabIndex={key === opened ? -1 : undefined}
    >
      <div className={styles.finding__top}>
        <span className={styles.finding__category}>
          {severity === 'blocked' ? <CircleX aria-hidden="true" /> : <TriangleAlert aria-hidden="true" />}
          {category}
        </span>
        <span className={styles.spacer} />
        {entryButton}
        {focusButton(focusId)}
      </div>
      {body}
      {actions.length > 0 ? <div className={styles.iacts}>{actions}</div> : null}
    </article>
  );

  // A conflict between two items reads as the board words it: who can't be installed with whom, what each
  // declares and which of them was chosen; the fixes below say what to do, so the generic guidance goes.
  const range = (value: string) => {
    const text = configurationRangeText(value, t);
    // "any version" is words, not a recorded range.
    return text === t('checks.anyVersion') ? text : diagnosticCode(text);
  };
  const conflictCopy = (finding: (typeof blocked)[number]): Readonly<{
    title: LocalPreviewDiagnosticText;
    lines: readonly LocalPreviewDiagnosticText[];
  }> | null => {
    if (finding.code !== 'DEPENDENCY_CONFLICT' && finding.code !== 'DECLARED_CONFLICT') return null;
    const pair = finding.nodeIds.filter((nodeId) => nodes.has(nodeId));
    if (pair.length !== 2) return null;
    const [first, second] = pair as [string, string];
    const declarations = graph.edges.filter((edge) => (
      edge.kind === 'conflict' && pair.includes(edge.sourceNodeId) && pair.includes(edge.targetNodeId)
    )).flatMap((edge) => edge.declarations.proposed).map((declaration) => {
      const version = nodes.get(declaration.declaredByNodeId)?.versions.proposed;
      const source = item(declaration.declaredByNodeId);
      return messageParts(t('checks.declaresConflict'), {
        source: version ? [source, ' ', diagnosticCode(version)] : source,
        target: item(declaration.targetNodeId),
        range: range(declaration.range),
      });
    });
    const chosen = pair.flatMap((nodeId) => {
      const node = nodes.get(nodeId);
      const version = node?.versions.proposed;
      return node && version && !node.membership.actual && node.membership.proposed && node.provenance === 'user'
        ? [messageParts(t('checks.youChose'), { name: item(nodeId), version: diagnosticCode(version) })]
        : [];
    });
    return {
      title: messageParts(t('checks.conflictTitle'), { first: item(first), second: item(second) }),
      lines: [...declarations, ...chosen],
    };
  };
  // An item missing a requirement says what it requires and how to settle it.
  const missingCopy = (nodeId: string): Readonly<{ title: LocalPreviewDiagnosticText; guidance: LocalPreviewDiagnosticText }> | null => {
    const relation = configurationMissingRelation(graph, nodeId);
    if (!relation) return null;
    const source = item(nodeId);
    // A requirement the registry has no name for reads by its ID, as an item's identity line shows one.
    const target = nodes.has(relation.targetNodeId) ? item(relation.targetNodeId)
      : relation.targetLabel.kind === 'unrecognized' ? {
        kind: 'code' as const,
        text: configurationIdText({ kind: relation.targetKind === 'package' ? 'package' : 'core', ownerId: relation.targetOwnerId }),
        title: relation.targetOwnerId,
      }
        : findingItem(relation.targetNodeId, localPreviewNodeLabelText(relation.targetLabel, graphT));
    return {
      title: diagnosticText(graphT, 'diagnostic.relation.missing', { source, target, range: range(relation.ranges.proposed) }),
      guidance: messageParts(t('checks.missingGuidance'), { source, target }),
    };
  };

  const tone = localPreviewOverlayToneV1(overlay, analysis);
  const summary = getLocalPreviewDiagnosticOverlayCopy(overlay, analysis, graphT);
  // A conflict says how many to resolve and how many need nothing, as the board words it.
  const summaryDescription = tone === 'danger' && counts.toResolve > 0
    ? [
        t(counts.toResolve === 1 ? 'checks.summaryResolveOne' : 'checks.summaryResolve', { count: counts.toResolve }),
        counts.folded && blocked.every(({ nodeIds }) => nodeIds.length > 0)
          ? t('checks.summaryGrouped', { count: counts.needNothing, total: counts.total }) : null,
      ].filter(Boolean).join(locale === 'zh' ? '' : ' ')
    : summary.description;
  const summaryTone = tone === 'danger' || tone === 'warning' ? tone : 'muted';
  const SummaryIcon = SUMMARY_ICONS[summaryTone];

  return (
    <div className={styles.pane} ref={paneRef}>
      {sheet && (counts.toResolve > 0 || notices.length > 0) ? null : (
        <div className={styles.note} data-tone={summaryTone === 'warning' ? 'muted' : summaryTone} role="status">
          <SummaryIcon aria-hidden="true" className={styles.note__icon} />
          <p><strong>{summary.title}{locale === 'zh' ? '。' : '.'}</strong>{locale === 'zh' ? '' : ' '}{summaryDescription}</p>
          {summaryAction ? <div className={styles.note__actions}>{summaryAction}</div> : null}
        </div>
      )}
      {counts.toResolve > 0 ? (
        <section aria-labelledby={resolveId} className={styles.findings}>
          <h4 className={styles.section__head} id={resolveId}>{t('checks.affected')} · {counts.toResolve}</h4>
          {blocked.map((finding) => {
            const copy = localPreviewDiagnosticFindingCopy(finding, graph, locale, graphT);
            const impact = localPreviewDiagnosticCategoriesV1[finding.code] === 'relation' ? impactOf(finding.nodeIds) : null;
            const conflict = conflictCopy(finding);
            return card(finding.code, 'blocked', copy.category, finding.nodeIds[0], conflict ? (
              <>
                <h5><FindingText links={links} text={conflict.title} /></h5>
                <FindingEvidence evidence={conflict.lines} links={links} />
                {impact}
              </>
            ) : (
              <>
                <FindingBody affected={affectedItems(copy.affected)} copy={copy} impact={impact} links={links} />
                {finding === resetFinding && <FindingGuidance>{injectionReset?.text}</FindingGuidance>}
              </>
            ), [...sessionActions(finding), ...fixes(finding.code, finding.nodeIds)], openEntry(finding));
          })}
          {unnamed.map((node) => {
            const code = node.diagnosticCodes[0];
            const category = code === undefined ? 'relation' : localPreviewDiagnosticCategoriesV1[code];
            const missing = missingCopy(node.nodeId);
            return card(node.nodeId, configurationItemBlocked(node) ? 'blocked' : 'warning', graphT(localPreviewDiagnosticCategoryMessageKeys[category]), node.nodeId, (
              <>
                <h5><FindingText links={links} text={missing?.title ?? [item(node.nodeId)]} /></h5>
                {missing ? null : <p>{configurationItemStatusText(node, 'action', graphT, t)}</p>}
                {missing || node.attention === 'conflict' ? impactOf([node.nodeId]) : null}
                {missing ? <FindingGuidance><FindingText links={links} text={missing.guidance} /></FindingGuidance> : null}
              </>
            ), fixes(node.nodeId, [node.nodeId]));
          })}
        </section>
      ) : null}
      {notices.length > 0 ? (
        <section aria-labelledby={noticeId} className={styles.findings}>
          <h4 className={styles.section__head} id={noticeId}>{t('checks.notice')} · {notices.length}</h4>
          {notices.map((finding) => {
            const copy = localPreviewDiagnosticFindingCopy(finding, graph, locale, graphT);
            return card(finding.code, 'warning', copy.category, finding.nodeIds[0], (
              <FindingBody affected={affectedItems(copy.affected)} copy={copy} impact={null} links={links} />
            ), sessionActions(finding));
          })}
        </section>
      ) : null}
    </div>
  );
}

type ConfigurationDetailsProps = Pick<
  ConfigurationInspectorProps,
  | 'applyPackageContentAction'
  | 'applySwitchAction'
  | 'checking'
  | 'conflictsOf'
  | 'dependentsOf'
  | 'drawnGroupId'
  | 'graph'
  | 'hasCard'
  | 'isCore'
  | 'labelOf'
  | 'entryContent'
  | 'restoreReplacementTargets'
  | 'onOpenGroupList'
  | 'onToggleGroupMembers'
  | 'onSelectGroup'
  | 'onSelectItem'
  | 'groupOf'
  | 'rangeOf'
  | 'requirementsOf'
  | 'mutationDisabled'
  | 'selection'
  | 'setPackageIntent'
  | 'statuses'
  | 'overlay'
  | 'runConflictAction'
  | 'onShowChecks'
> & Readonly<{
  /**
   * The desktop inspector heads an item with its identity block and a note on what it needs, then lays out its
   * actions, relations and entries as the design does; a phone sheet's title already names it, so the sheet keeps
   * its compact identity line and the shipped detail.
   */
  variant?: 'inspector' | 'sheet';
}>;

/** The selection's details: an item with its relations and entries, a group's breakdown or a missing requirement. */
export function ConfigurationDetails(props: ConfigurationDetailsProps) {
  const {
    hasCard,
    selection,
    statuses,
    labelOf,
    isCore,
    dependentsOf,
    requirementsOf,
    conflictsOf,
    onSelectItem,
    onOpenGroupList,
    variant = 'sheet',
  } = props;
  const t = useTranslations(configurationWorkbenchMessages);
  const context: RelationContext = {
    labelOf,
    isCore,
    onSelect: onSelectItem,
    groupOf: props.groupOf,
    onSelectGroup: props.onSelectGroup,
  };
  const rangeOf = (sourceId: string, targetId: string) => props.rangeOf?.(sourceId, targetId) ?? null;
  let details: ReactNode;
  if (!hasCard) details = <p className={styles.placeholder}>{t('inspector.noCard')}</p>;
  else if (selection === null) details = <p className={styles.placeholder}>{t('inspector.select')}</p>;
  else if (selection.kind === 'group') {
    details = (
      <GroupDetails
        group={selection.group}
        isCore={isCore}
        labelOf={labelOf}
        drawn={props.drawnGroupId === selection.group.id}
        onOpenList={() => onOpenGroupList(selection.group.id)}
        onSelect={onSelectItem}
        onToggleMembers={props.onToggleGroupMembers ? () => props.onToggleGroupMembers?.(selection.group) : undefined}
        statuses={statuses}
      />
    );
  } else if (selection.kind === 'missing') {
    details = <MissingDetails isCore={isCore} labelOf={labelOf} missing={selection.missing} onSelect={onSelectItem} />;
  } else {
    const { node, kind } = selection;
    const sheet = variant === 'sheet';
    const group = kind === 'item' && selection.group;
    const id = node?.nodeId;
    const relations = !group && id && (
      <section aria-label={t('inspector.relations')} className={styles.section}>
        {(!sheet || kind === 'bundle') && <h4 className={styles.section__head}>{t('inspector.relations')}</h4>}
        <dl className={sheet ? styles.sheetRelations : styles.relations}>
          {([
            [t('inspector.dependsOn'), relationPills(requirementsOf(id), (target) => rangeOf(id, target), context, t)],
            [t('inspector.requiredBy'), relationPills(dependentsOf(id), (source) => rangeOf(source, id), context, t, { foldGroups: true })],
            ...(conflictsOf(id).length > 0
              ? [[t('inspector.conflicts'), relationPills(conflictsOf(id), (other) => rangeOf(id, other), context, t, { tone: 'danger' })] as const]
              : []),
          ] as const).map(([label, pills]) => {
            const row = <><dt>{label}{sheet && ` · ${pills.length}`}</dt><RelationList pills={pills} /></>;
            return sheet ? <div key={label}>{row}</div> : <Fragment key={label}>{row}</Fragment>;
          })}
        </dl>
      </section>
    );
    details = (
      <div className={styles.pane} data-detail="item" key={itemKey(selection)} tabIndex={-1}>
        {!sheet && <ItemIdentity selection={selection} labelOf={labelOf} />}
        {node && !group && (
          <ItemNote
            conflictsOf={conflictsOf}
            dependentsOf={dependentsOf}
            graph={props.graph}
            labelOf={labelOf}
            node={node}
            onSelectItem={onSelectItem}
            onShowChecks={props.onShowChecks}
            overlay={props.overlay}
            runConflictAction={props.runConflictAction}
            short={sheet}
            status={statuses.get(node.nodeId) ?? 'ok'}
          />
        )}
        {kind === 'bundle' ? (
          <div className={styles.bundle}>
            <BundleDetail
              bundle={selection.bundle}
              checking={props.checking}
              title={selection.title}
              mutationDisabled={props.mutationDisabled}
              setPackageIntent={props.setPackageIntent}
              applySwitchAction={props.applySwitchAction}
            />
            {relations}
          </div>
        ) : (
          <ConfigurationItemDetail
            applyPackageContentAction={props.applyPackageContentAction}
            applySwitchAction={props.applySwitchAction}
            checking={props.checking}
            entryContent={props.entryContent}
            detail={selection.detail}
            group={selection.group}
            entryChecks={new Set(props.overlay.items.flatMap(({ details: lines }) => (
              lines.flatMap(line => 'entryId' in line && line.entryId ? [line.entryId] : [])
            )))}
            entryId={selection.entryId}
            node={node}
            onShowChecks={(entryId) => props.onShowChecks({ nodeId: selection.node.nodeId, entryId })}
            restoreReplacementTargets={props.restoreReplacementTargets}
            relations={relations}
            setPackageIntent={props.setPackageIntent}
            variant={variant}
          />
        )}
      </div>
    );
  }
  return details;
}

/** Undo with its count, and Reset all, under the adjustments they act on. */
export function AdjustmentActions({ mutationDisabled, undoDepth, onUndo, onResetAll, variant }: Pick<
  ConfigurationInspectorProps,
  'mutationDisabled' | 'undoDepth' | 'onUndo' | 'onResetAll'
> & Readonly<{ variant: 'outline' | 'ghost' }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const disabled = mutationDisabled || undoDepth === 0;
  return (
    <>
      <Button disabled={disabled} onClick={onUndo} size="sm" type="button" variant={variant}>
        {undoDepth > 0 ? t('adjustments.undo', { count: undoDepth }) : t('adjustments.undoNone')}
      </Button>
      <Button disabled={disabled} onClick={onResetAll} size="sm" type="button" variant={variant}>
        {t('adjustments.reset')}
      </Button>
    </>
  );
}

const TABS = ['details', 'checks', 'adjustments'] as const;

/** Details, Checks and Adjustments, as text tabs over the selection and the whole card. */
export function ConfigurationInspector(props: ConfigurationInspectorProps) {
  const {
    tab,
    onTabChange,
    hasCard,
    graph,
    overlay,
    diff,
    statuses,
    undoDepth,
    mutationDisabled,
    onUndo,
    onResetAll,
    surface = 'file',
  } = props;
  const t = useTranslations(configurationWorkbenchMessages);
  const baseId = useId();
  const tabRefs = useRef<Partial<Record<ConfigurationInspectorTab, HTMLButtonElement | null>>>({});
  const { toResolve, badgeCount } = configurationChecksSummary(graph, overlay, statuses);
  const tabId = (value: ConfigurationInspectorTab) => `${baseId}-tab-${value}`;
  const panelId = (value: ConfigurationInspectorTab) => `${baseId}-panel-${value}`;
  // Arrows move between the tabs and select as they go; Home and End reach the ends.
  const onTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    const index = TABS.indexOf(tab);
    const next = event.key === 'ArrowRight' ? TABS[(index + 1) % TABS.length]
      : event.key === 'ArrowLeft' ? TABS[(index + TABS.length - 1) % TABS.length]
        : event.key === 'Home' ? TABS[0]
          : event.key === 'End' ? TABS[TABS.length - 1] : undefined;
    if (!next) return;
    event.preventDefault();
    onTabChange(next);
    tabRefs.current[next]?.focus();
  };
  const count = (value: ConfigurationInspectorTab) => {
    if (!hasCard) return null;
    if (value === 'checks' && badgeCount > 0) {
      return <span className={styles.count} data-tone={toResolve > 0 ? 'danger' : 'warning'}>{badgeCount}</span>;
    }
    if (value === 'adjustments' && diff.summary.changedNodes > 0) {
      return <span className={styles.count} data-tone="gold">{diff.summary.changedNodes}</span>;
    }
    return null;
  };
  const panel = (value: ConfigurationInspectorTab, content: ReactNode) => (
    <div
      aria-labelledby={tabId(value)}
      className={styles.tabs__content}
      hidden={tab !== value}
      id={panelId(value)}
      role="tabpanel"
    >
      {tab === value ? content : null}
    </div>
  );
  return (
    <section aria-label={t('inspector.label')} className={`${styles.panel} ${styles.inspector}`}>
      <div aria-label={t('inspector.label')} className={`c-segmented c-segmented--fill ${styles.tabs__bar}`} role="tablist">
        {TABS.map((value) => (
          <button
            aria-controls={panelId(value)}
            aria-selected={tab === value}
            className="c-segmented__item"
            id={tabId(value)}
            key={value}
            onClick={() => onTabChange(value)}
            onKeyDown={onTabKeyDown}
            ref={(element) => { tabRefs.current[value] = element; }}
            role="tab"
            tabIndex={tab === value ? 0 : -1}
            type="button"
          >
            {t(`inspector.${value}`)}{' '}{count(value)}
          </button>
        ))}
      </div>
      {panel('details', (
        <ConfigurationDetails {...props} variant="inspector" />
      ))}
      {panel('checks', hasCard ? (
        <ConfigurationChecksPane {...props} summaryAction={props.checksAction} />
      ) : <p className={styles.placeholder}>{t('inspector.noCard')}</p>)}
      {panel('adjustments', hasCard ? (
        <>
          <div className={styles.pane}>
            {props.plannedEffects}
            {diff.summary.hasChanges ? (
              <p className={styles.adjustments__intro}>
                {t(surface === 'tavern' ? 'adjustments.introTavern' : 'adjustments.intro', {
                  adjustments: diff.summary.changedNodes,
                  entries: diff.summary.changedEntries,
                })}
              </p>
            ) : null}
            <ConfigurationDiffList diff={diff} />
          </div>
          {/* Always drawn, so the foot keeps its place; nothing to undo leaves both off. */}
          <div className={styles.foot}>
            <AdjustmentActions
              mutationDisabled={mutationDisabled}
              onResetAll={onResetAll}
              onUndo={onUndo}
              undoDepth={undoDepth}
              variant="outline"
            />
          </div>
        </>
      ) : <p className={styles.placeholder}>{t('inspector.noCard')}</p>)}
    </section>
  );
}
