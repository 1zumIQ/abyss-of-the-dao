'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { cn } from '@daoyuan/ui/cn';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@daoyuan/ui/tabs';
import { CircleAlert, Layers3, Package, SlidersHorizontal, TriangleAlert } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';

import type {
  ConfigurationItemStatusV1,
  ConfigurationOverviewGroupNodeV1,
  ConfigurationOverviewMissingNodeV1,
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';
import {
  configurationItemType,
  configurationPublisherKey,
  localPreviewDiagnosticCategoriesV1,
} from '@daoyuan/previewer/view-model';

import {
  localPreviewConflictNodeAction,
  localPreviewConflictNodeActionLabel,
  type LocalPreviewConflictNodeAction,
} from '../conflict-action';
import { LocalPreviewDiagnosticOverlay } from '../LocalPreviewDiagnosticOverlay';
import {
  LocalPreviewSelectedNodeInspector,
  type LocalPreviewSelectedNodeInspectorProps,
} from '../LocalPreviewSelectedNodeInspector';
import { LocalPreviewUnifiedDiff } from '../LocalPreviewUnifiedDiff';
import { localPreviewDiagnosticCategoryMessageKeys, localPreviewDiagnosticItemMessageKeys } from '../diagnostic-message-keys';
import {
  configurationGroupName,
  configurationGroupStatus,
  configurationItemStatusText,
  configurationItemVersion,
  configurationPublisherText,
  configurationTypeText,
  type ConfigurationTranslator,
} from './configuration-text';
import { configurationTypeIcons } from './ConfigurationMap';
import type { ConfigurationPhoneItemIdentity } from './ConfigurationPhone';
import styles from './configuration.module.css';

export type ConfigurationInspectorTab = 'details' | 'checks' | 'adjustments';

export type ConfigurationInspectorSelection =
  | Readonly<{ kind: 'item'; node: LocalPreviewGraphNodeViewModelV1 }>
  | Readonly<{ kind: 'group'; group: ConfigurationOverviewGroupNodeV1 }>
  | Readonly<{ kind: 'missing'; missing: ConfigurationOverviewMissingNodeV1 }>
  | null;

type DetailProps = Pick<
  LocalPreviewSelectedNodeInspectorProps,
  | 'applyPackageContentAction'
  | 'applySwitchAction'
  | 'checking'
  | 'loadEntryContentDetail'
  | 'loadNodeDetail'
  | 'revision'
  | 'setPackageIntent'
>;

export interface ConfigurationInspectorProps extends DetailProps {
  tab: ConfigurationInspectorTab;
  onTabChange(tab: ConfigurationInspectorTab): void;
  hasCard: boolean;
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
  onSelectItem(nodeId: string): void;
  onOpenGroupList(groupId: string): void;
  runConflictAction(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  /** The declared range on the line from a dependent to what it builds on, or between two conflicting items. */
  rangeOf?(sourceId: string, targetId: string): string | null;
  /** The overview group an item folds into, when it is not drawn on its own. */
  groupOf?(nodeId: string): ConfigurationOverviewGroupNodeV1 | null;
  onSelectGroup?(group: ConfigurationOverviewGroupNodeV1): void;
  /** Where the card comes from, which words what saving means. */
  surface?: 'file' | 'tavern';
  undoDepth: number;
  mutationDisabled: boolean;
  onUndo(): void;
  onResetAll(): void;
}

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
 * for that group, which opens it, so a widely used item names its dependents the way the map draws them.
 */
function relationPills(
  ids: readonly string[],
  rangeFor: (id: string) => string | null,
  context: RelationContext,
  t: ConfigurationTranslator,
  options: Readonly<{ tone?: 'danger'; foldGroups?: boolean }> = {},
): RelationPill[] {
  const pills: RelationPill[] = [];
  const groups = new Set<string>();
  for (const id of ids) {
    const group = options.foldGroups && context.onSelectGroup ? context.groupOf?.(id) ?? null : null;
    if (group) {
      if (groups.has(group.id)) continue;
      groups.add(group.id);
      pills.push({
        key: group.id,
        label: configurationGroupName(group, t),
        range: configurationGroupStatus(group, context.labelOf, context.isCore, t),
        tone: 'group',
        onSelect: () => context.onSelectGroup?.(group),
      });
      continue;
    }
    pills.push({ key: id, label: context.labelOf(id), range: rangeFor(id), tone: options.tone, onSelect: () => context.onSelect(id) });
  }
  return pills;
}

function itemBy(node: LocalPreviewGraphNodeViewModelV1, t: ConfigurationTranslator): string {
  const type = configurationItemType(node);
  const publisher = configurationPublisherKey(node);
  if (type === 'core') return t('inspector.coreComponent');
  if (type === 'component') return t('inspector.cardComponent');
  return publisher === null ? '' : configurationPublisherText(publisher, t);
}

/** The inspector's identity block: the type's tile, the name with its type and version, then who made it and its ID. */
function ItemIdentity({ node, labelOf }: Readonly<{ node: LocalPreviewGraphNodeViewModelV1; labelOf(nodeId: string): string }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const type = configurationItemType(node);
  const TypeIcon = configurationTypeIcons[type];
  const version = configurationItemVersion(node);
  const by = itemBy(node, t);
  return (
    <div className={styles.ihead} data-variant="item">
      <span aria-hidden="true" className={styles.ihead__tile}><TypeIcon /></span>
      <h3>
        <span className={styles.ihead__name}>{labelOf(node.nodeId)}</span>
        {type === 'component' ? null : <>{' '}<span className={styles.tag}>{configurationTypeText(type, t)}</span></>}
        {version ? <>{' '}<span className={cn(styles.tag, styles.tag__mono)}>{version}</span></> : null}
      </h3>
      <p>
        {by ? <span>{by} · </span> : null}
        <code>{node.ownerId}</code>
      </p>
    </div>
  );
}

/**
 * An item's identity for its phone sheet's head: the type's tile, its type tag, then its version and who made it.
 * The sheet's title names it.
 */
export function configurationItemSheetIdentity(
  node: LocalPreviewGraphNodeViewModelV1,
  t: ConfigurationTranslator,
): ConfigurationPhoneItemIdentity {
  const type = configurationItemType(node);
  const TypeIcon = configurationTypeIcons[type];
  const version = configurationItemVersion(node);
  const by = itemBy(node, t);
  return {
    icon: <TypeIcon />,
    tag: type === 'component' ? null : configurationTypeText(type, t),
    meta: (
      <>
        {version ? <code>{version}</code> : null}
        {version && by ? ' · ' : null}
        {by}
      </>
    ),
  };
}

/** The phone sheet's status line: its head already names the item and says what it is. */
function ItemHead({ node, status }: Readonly<{ node: LocalPreviewGraphNodeViewModelV1; status: ConfigurationItemStatusV1 }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  return (
    <div className={styles.identity}>
      <p className={styles.identity__line}>
        <span className={styles.dot} data-tone={status} aria-hidden="true" />
        <span>{configurationItemStatusText(node, status, graphT, t)}</span>
      </p>
    </div>
  );
}

const NOTE_ICONS = { danger: CircleAlert, gold: SlidersHorizontal, muted: TriangleAlert } as const;

/**
 * What the selected item needs, as a note over its details: a conflict or missing requirement with the existing
 * fix and a way to Checks, an adjustment, or a warning the checks raised about it.
 */
function ItemNote({
  node,
  status,
  overlay,
  labelOf,
  dependentsOf,
  runConflictAction,
  onShowChecks,
}: Readonly<{
  node: LocalPreviewGraphNodeViewModelV1;
  status: ConfigurationItemStatusV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
  labelOf(nodeId: string): string;
  dependentsOf(nodeId: string): readonly string[];
  runConflictAction?(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  onShowChecks?(): void;
}>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const [pending, setPending] = useState(false);
  const name = labelOf(node.nodeId);
  const warning = overlay.items.find((item) => item.severity === 'warning' && item.nodeIds.includes(node.nodeId));
  let tone: keyof typeof NOTE_ICONS;
  let text: string;
  if (status === 'action') {
    tone = 'danger';
    const dependents = dependentsOf(node.nodeId).length;
    const impact = dependents === 0 ? null
      : dependents === 1 ? t('checks.impactOne', { name }) : t('checks.impact', { count: dependents, name });
    text = [configurationItemStatusText(node, status, graphT, t), impact].filter(Boolean).join(' ');
  } else if (status === 'changed') {
    tone = 'gold';
    text = configurationItemStatusText(node, status, graphT, t);
  } else if (warning) {
    tone = 'muted';
    text = graphT(localPreviewDiagnosticItemMessageKeys(warning).title);
  } else return null;
  const action = status === 'action' && runConflictAction ? localPreviewConflictNodeAction(node) : null;
  const showChecks = onShowChecks && (status === 'action' || (status !== 'changed' && warning));
  const Icon = NOTE_ICONS[tone];
  return (
    <div className={styles.note} data-tone={tone} role="status">
      <Icon aria-hidden="true" className={styles.note__icon} />
      <p>{text}</p>
      {action || showChecks ? (
        <div className={styles.note__actions}>
          {action ? (
            <Button
              aria-busy={pending || undefined}
              disabled={pending}
              onClick={() => {
                setPending(true);
                void runConflictAction!(action).catch(() => false).finally(() => setPending(false));
              }}
              size="sm"
              type="button"
              variant="outline"
            >
              {localPreviewConflictNodeActionLabel(action, name, graphT)}
            </Button>
          ) : null}
          {showChecks ? (
            <Button onClick={onShowChecks} size="sm" type="button" variant="outline">{t('inspector.showInChecks')}</Button>
          ) : null}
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
}: Readonly<{
  group: ConfigurationOverviewGroupNodeV1;
  statuses: ReadonlyMap<string, ConfigurationItemStatusV1>;
  labelOf(nodeId: string): string;
  isCore(nodeId: string): boolean;
  onOpenList(): void;
  onSelect(nodeId: string): void;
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
      <div className={styles.ihead}>
        <span aria-hidden="true" className={styles.ihead__tile}><Layers3 /></span>
        <h3>{configurationGroupName(group, t)} {configurationGroupStatus(group, labelOf, isCore, t)}</h3>
        <p>{t('inspector.items', { count: group.memberNodeIds.length })}</p>
      </div>
      <div className={styles.actions}>
        <Button className={styles.goldAction} onClick={onOpenList} size="sm" type="button" variant="outline">{t('inspector.openList')}</Button>
      </div>
      <section aria-label={t('inspector.inGroup')} className={styles.section}>
        <h4 className={styles.section__head}>{t('inspector.inGroup')}</h4>
        <dl className={styles.breakdown}>
          {breakdown.map(([label, value]) => (
            <div key={label}><dt>{label}</dt><dd>{value}</dd></div>
          ))}
        </dl>
        <p className={styles.muted}>
          {group.anchorNodeIds.length > 0 ? t('inspector.groupWhy', { anchors }) : t('inspector.groupWhyNone')}
        </p>
      </section>
      {group.anchorNodeIds.length > 0 ? (
        <section aria-label={t('inspector.relations')} className={styles.section}>
          <h4 className={styles.section__head}>{t('inspector.relations')}</h4>
          <dl className={styles.relations}>
            <dt>{t('inspector.dependsOn')}</dt>
            <RelationList pills={relationPills(group.anchorNodeIds, () => null, { labelOf, isCore, onSelect }, t)} />
          </dl>
        </section>
      ) : null}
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
        <p>{t('inspector.missingText', {
          names: missing.requiredByNodeIds.map(labelOf).join(graphT('graph.separator.comma')),
          target: missing.targetOwnerId,
          ranges: missing.ranges.join(', '),
        })}</p>
      </div>
      <dl className={styles.relations}>
        <dt>{t('inspector.requiredBy')}</dt>
        <RelationList pills={relationPills(missing.requiredByNodeIds, () => null, { labelOf, isCore, onSelect }, t)} />
      </dl>
    </div>
  );
}

/** Findings over the whole card, then the items in the graph they touch with their impact and the fix. */
export function ConfigurationChecksPane({
  graph,
  overlay,
  statuses,
  labelOf,
  dependentsOf,
  onSelectItem,
  runConflictAction,
  variant = 'inspector',
}: Readonly<Pick<ConfigurationInspectorProps,
  'graph' | 'overlay' | 'statuses' | 'labelOf' | 'dependentsOf' | 'onSelectItem' | 'runConflictAction'
> & { variant?: 'inspector' | 'sheet' }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const headingId = useId();
  const [pending, setPending] = useState<string | null>(null);
  const affected = graph.nodes.filter(({ nodeId }) => statuses.get(nodeId) === 'action');
  const run = (nodeId: string, action: LocalPreviewConflictNodeAction) => {
    if (pending !== null) return;
    setPending(nodeId);
    void runConflictAction(action).catch(() => false).finally(() => setPending(null));
  };
  return (
    <div className={styles.pane}>
      <LocalPreviewDiagnosticOverlay graph={graph} overlay={overlay} variant="inline" />
      {affected.length > 0 ? (
        <section aria-labelledby={headingId} className={styles.section}>
          <h4 className={styles.section__head} id={headingId}>{t('checks.affected')} · {affected.length}</h4>
          {affected.map((node) => {
            const name = labelOf(node.nodeId);
            const dependents = dependentsOf(node.nodeId).length;
            const action = localPreviewConflictNodeAction(node);
            // What the checks call the item's first finding; conflicts and missing requirements are dependencies.
            const code = node.diagnosticCodes[0];
            const category = code === undefined ? 'relation' : localPreviewDiagnosticCategoriesV1[code];
            const blocked = node.blocked || node.attention === 'blocked' || node.attention === 'conflict';
            return (
              <article className={styles.finding} data-sev={blocked ? 'blocked' : 'warning'} key={node.nodeId}>
                <div className={styles.finding__top}>
                  <span className={styles.finding__category}>{graphT(localPreviewDiagnosticCategoryMessageKeys[category])}</span>
                  <span className={styles.spacer} />
                  {variant === 'sheet' ? null : (
                    <Button onClick={() => onSelectItem(node.nodeId)} size="sm" type="button" variant="ghost">{t('checks.focus')}</Button>
                  )}
                </div>
                <h5>{name}</h5>
                <p>{configurationItemStatusText(node, 'action', graphT, t)}</p>
                {dependents > 0 ? (
                  <p>{dependents === 1 ? t('checks.impactOne', { name }) : t('checks.impact', { count: dependents, name })}</p>
                ) : null}
                {/* On a phone the fix comes first and Focus on map follows it, as an outline button. */}
                {action || variant === 'sheet' ? (
                  <div className={styles.actions}>
                    {action ? (
                      <Button
                        aria-busy={pending === node.nodeId || undefined}
                        disabled={pending !== null}
                        onClick={() => run(node.nodeId, action)}
                        size="sm"
                        type="button"
                        variant="destructive"
                      >
                        {localPreviewConflictNodeActionLabel(action, name, graphT)}
                      </Button>
                    ) : null}
                    {variant === 'sheet' ? (
                      <Button onClick={() => onSelectItem(node.nodeId)} size="sm" type="button" variant="outline">{t('checks.focusMap')}</Button>
                    ) : null}
                  </div>
                ) : null}
              </article>
            );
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
  | 'graph'
  | 'hasCard'
  | 'isCore'
  | 'labelOf'
  | 'loadEntryContentDetail'
  | 'loadNodeDetail'
  | 'onOpenGroupList'
  | 'onSelectGroup'
  | 'onSelectItem'
  | 'groupOf'
  | 'rangeOf'
  | 'requirementsOf'
  | 'revision'
  | 'selection'
  | 'setPackageIntent'
  | 'statuses'
> & Readonly<{
  /**
   * The desktop inspector heads an item with its identity block and a note on what it needs; a phone sheet's title
   * already names it, so the sheet keeps its compact identity line.
   */
  variant?: 'inspector' | 'sheet';
  overlay?: LocalPreviewDiagnosticOverlayViewModelV1;
  runConflictAction?(action: LocalPreviewConflictNodeAction): Promise<boolean>;
  onShowChecks?(): void;
}>;

/** The selection's details: an item with its relations and entries, a group's breakdown or a missing requirement. */
export function ConfigurationDetails(props: ConfigurationDetailsProps) {
  const {
    hasCard,
    graph,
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
        onOpenList={() => onOpenGroupList(selection.group.id)}
        onSelect={onSelectItem}
        statuses={statuses}
      />
    );
  } else if (selection.kind === 'missing') {
    details = <MissingDetails isCore={isCore} labelOf={labelOf} missing={selection.missing} onSelect={onSelectItem} />;
  } else {
    const { node } = selection;
    const status = statuses.get(node.nodeId) ?? 'ok';
    const id = node.nodeId;
    details = (
      <div className={styles.pane} data-detail="item">
        {variant === 'inspector' ? (
          <>
            <ItemIdentity labelOf={labelOf} node={node} />
            {props.overlay ? (
              <ItemNote
                dependentsOf={dependentsOf}
                labelOf={labelOf}
                node={node}
                onShowChecks={props.onShowChecks}
                overlay={props.overlay}
                runConflictAction={props.runConflictAction}
                status={status}
              />
            ) : null}
          </>
        ) : <ItemHead node={node} status={status} />}
        <section aria-label={t('inspector.relations')} className={styles.section}>
          <h4 className={styles.section__head}>{t('inspector.relations')}</h4>
          <dl className={styles.relations}>
            <dt>{t('inspector.dependsOn')}</dt>
            <RelationList pills={relationPills(requirementsOf(id), (target) => rangeOf(id, target), context, t)} />
            <dt>{t('inspector.requiredBy')}</dt>
            <RelationList pills={relationPills(dependentsOf(id), (source) => rangeOf(source, id), context, t, { foldGroups: true })} />
            {conflictsOf(id).length > 0 ? (
              <>
                <dt>{t('inspector.conflicts')}</dt>
                <RelationList pills={relationPills(conflictsOf(id), (other) => rangeOf(id, other), context, t, { tone: 'danger' })} />
              </>
            ) : null}
          </dl>
        </section>
        <div className={styles.inspectorDetail}>
          <LocalPreviewSelectedNodeInspector
            applyPackageContentAction={props.applyPackageContentAction}
            applySwitchAction={props.applySwitchAction}
            checking={props.checking}
            graph={graph}
            loadEntryContentDetail={props.loadEntryContentDetail}
            loadNodeDetail={props.loadNodeDetail}
            revision={props.revision}
            selectedNodeId={node.nodeId}
            setPackageIntent={props.setPackageIntent}
          />
        </div>
      </div>
    );
  }
  return details;
}

/** Details, Checks and Adjustments, as tabs over the selection and the whole card. */
export function ConfigurationInspector(props: ConfigurationInspectorProps) {
  const {
    tab,
    onTabChange,
    hasCard,
    graph,
    overlay,
    diff,
    statuses,
    labelOf,
    dependentsOf,
    onSelectItem,
    undoDepth,
    mutationDisabled,
    onUndo,
    onResetAll,
    surface = 'file',
  } = props;
  const t = useTranslations(configurationWorkbenchMessages);
  const blocked = overlay.items.filter(({ severity }) => severity === 'blocked').length;
  const checksCount = blocked > 0 ? blocked : overlay.items.length;
  const details = (
    <ConfigurationDetails
      {...props}
      onShowChecks={() => onTabChange('checks')}
      overlay={overlay}
      runConflictAction={props.runConflictAction}
      variant="inspector"
    />
  );
  return (
    <section aria-label={t('inspector.label')} className={`${styles.panel} ${styles.inspector}`}>
      <Tabs
        className={styles.tabs}
        onValueChange={(value) => onTabChange(value as ConfigurationInspectorTab)}
        value={tab}
      >
        <div className={styles.tabs__bar}>
          <TabsList aria-label={t('inspector.label')}>
            <TabsTrigger value="details">{t('inspector.details')}</TabsTrigger>
            <TabsTrigger value="checks">
              {t('inspector.checks')}
              {hasCard && checksCount > 0 ? (
                <Badge className={styles.tabCount} data-tone={blocked > 0 ? 'danger' : 'warning'} variant={blocked > 0 ? 'destructive' : 'warning'}>
                  {checksCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="adjustments">
              {t('inspector.adjustments')}
              {hasCard && diff.summary.changedNodes > 0 ? (
                <Badge className={styles.tabCount} data-tone="gold">{diff.summary.changedNodes}</Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
        </div>
        <TabsContent className={styles.tabs__content} value="details">{details}</TabsContent>
        <TabsContent className={styles.tabs__content} value="checks">
          {hasCard ? (
            <ConfigurationChecksPane
              dependentsOf={dependentsOf}
              graph={graph}
              labelOf={labelOf}
              onSelectItem={onSelectItem}
              overlay={overlay}
              runConflictAction={props.runConflictAction}
              statuses={statuses}
            />
          ) : <p className={styles.placeholder}>{t('inspector.noCard')}</p>}
        </TabsContent>
        <TabsContent className={styles.tabs__content} value="adjustments">
          {hasCard ? (
            <>
              <div className={styles.pane}>
                {diff.summary.hasChanges ? (
                  <p className={styles.adjustments__intro}>
                    {t(surface === 'tavern' ? 'adjustments.introTavern' : 'adjustments.intro', {
                      adjustments: diff.summary.changedNodes,
                      entries: diff.summary.changedEntries,
                    })}
                  </p>
                ) : null}
                <LocalPreviewUnifiedDiff diff={diff} />
              </div>
              {/* Always drawn, so the foot keeps its place; nothing to undo leaves both off. */}
              <div className={styles.foot}>
                <Button disabled={mutationDisabled || undoDepth === 0} onClick={onUndo} size="sm" type="button" variant="ghost">
                  {undoDepth > 0 ? t('adjustments.undo', { count: undoDepth }) : t('adjustments.undoNone')}
                </Button>
                <Button disabled={mutationDisabled || undoDepth === 0} onClick={onResetAll} size="sm" type="button" variant="ghost">
                  {t('adjustments.reset')}
                </Button>
              </div>
            </>
          ) : <p className={styles.placeholder}>{t('inspector.noCard')}</p>}
        </TabsContent>
      </Tabs>
    </section>
  );
}
