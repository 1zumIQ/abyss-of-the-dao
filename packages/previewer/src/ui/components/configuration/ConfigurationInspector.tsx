'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@daoyuan/ui/tabs';
import { Layers3, Unlink } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import type {
  ConfigurationItemStatusV1,
  ConfigurationOverviewGroupNodeV1,
  ConfigurationOverviewMissingNodeV1,
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';
import { configurationItemType, configurationPublisherKey } from '@daoyuan/previewer/view-model';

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
import {
  configurationGroupName,
  configurationGroupStatus,
  configurationItemStatusText,
  configurationPublisherText,
  configurationTypeText,
} from './configuration-text';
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
  undoDepth: number;
  mutationDisabled: boolean;
  onUndo(): void;
  onResetAll(): void;
}

const RELATION_PILLS = 8;

function RelationList({
  ids,
  labelOf,
  onSelect,
  tone,
}: Readonly<{ ids: readonly string[]; labelOf(nodeId: string): string; onSelect(nodeId: string): void; tone?: 'danger' }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  if (ids.length === 0) return <dd className={styles.muted}>{t('inspector.nothing')}</dd>;
  return (
    <dd>
      {ids.slice(0, RELATION_PILLS).map((id) => (
        <button className={styles.pill} data-tone={tone} key={id} onClick={() => onSelect(id)} type="button">{labelOf(id)}</button>
      ))}
      {ids.length > RELATION_PILLS ? <span className={styles.muted}>{t('inspector.more', { count: ids.length - RELATION_PILLS })}</span> : null}
    </dd>
  );
}

function ItemHead({
  node,
  status,
  labelOf,
}: Readonly<{ node: LocalPreviewGraphNodeViewModelV1; status: ConfigurationItemStatusV1; labelOf(nodeId: string): string }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  const type = configurationItemType(node);
  const publisher = configurationPublisherKey(node);
  const by = type === 'core'
    ? t('inspector.coreComponent')
    : type === 'component'
      ? t('inspector.cardComponent')
      : publisher === null ? '' : configurationPublisherText(publisher, t);
  return (
    <div className={styles.identity}>
      <p className={styles.identity__line}>
        <span className={styles.tag}>{configurationTypeText(type, t)}</span>
        <span className={styles.dot} data-tone={status} aria-hidden="true" />
        <span>{configurationItemStatusText(node, status, graphT, t)}</span>
      </p>
      <p className={styles.identity__meta}>
        <span className="sr-only">{labelOf(node.nodeId)} · </span>
        {by ? <span>{by} · </span> : null}
        <code>{node.ownerId}</code>
      </p>
    </div>
  );
}

function GroupDetails({
  group,
  labelOf,
  isCore,
  onOpenList,
  onSelect,
}: Readonly<{
  group: ConfigurationOverviewGroupNodeV1;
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
    [t('inspector.mixed'), group.counts.mixed],
    [t('inspector.updates'), group.counts.updates],
    [t('inspector.publishers'), group.publisherCount],
  ] as const;
  return (
    <div className={styles.pane}>
      <div className={styles.ihead}>
        <span aria-hidden="true" className={styles.ihead__tile}><Layers3 /></span>
        <h3>{configurationGroupName(group, t)} {configurationGroupStatus(group, labelOf, isCore, t)}</h3>
        <p>{t('inspector.items', { count: group.memberNodeIds.length })}</p>
      </div>
      <div className={styles.actions}>
        <Button onClick={onOpenList} size="sm" type="button" variant="outline">{t('inspector.openList')}</Button>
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
            <RelationList ids={group.anchorNodeIds} labelOf={labelOf} onSelect={onSelect} />
          </dl>
        </section>
      ) : null}
    </div>
  );
}

function MissingDetails({
  missing,
  labelOf,
  onSelect,
}: Readonly<{ missing: ConfigurationOverviewMissingNodeV1; labelOf(nodeId: string): string; onSelect(nodeId: string): void }>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
  return (
    <div className={styles.pane}>
      <div className={styles.ihead}>
        <span aria-hidden="true" className={styles.ihead__tile}><Unlink /></span>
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
        <RelationList ids={missing.requiredByNodeIds} labelOf={labelOf} onSelect={onSelect} />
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
}: Readonly<Pick<ConfigurationInspectorProps,
  'graph' | 'overlay' | 'statuses' | 'labelOf' | 'dependentsOf' | 'onSelectItem' | 'runConflictAction'
>>) {
  const t = useTranslations(configurationWorkbenchMessages);
  const graphT = useTranslations(localPreviewGraphMessages);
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
        <section aria-label={t('checks.affected')} className={styles.section}>
          <h4 className={styles.section__head}>{t('checks.affected')} · {affected.length}</h4>
          {affected.map((node) => {
            const name = labelOf(node.nodeId);
            const dependents = dependentsOf(node.nodeId).length;
            const action = localPreviewConflictNodeAction(node);
            return (
              <article className={styles.finding} key={node.nodeId}>
                <div className={styles.finding__top}>
                  <h5>{name}</h5>
                  <span className={styles.spacer} />
                  <Button onClick={() => onSelectItem(node.nodeId)} size="sm" type="button" variant="ghost">{t('checks.focus')}</Button>
                </div>
                <p>{configurationItemStatusText(node, 'action', graphT, t)}</p>
                {dependents > 0 ? (
                  <p>{dependents === 1 ? t('checks.impactOne', { name }) : t('checks.impact', { count: dependents, name })}</p>
                ) : null}
                {action ? (
                  <div className={styles.actions}>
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
  | 'onSelectItem'
  | 'requirementsOf'
  | 'revision'
  | 'selection'
  | 'setPackageIntent'
  | 'statuses'
>;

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
  } = props;
  const t = useTranslations(configurationWorkbenchMessages);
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
      />
    );
  } else if (selection.kind === 'missing') {
    details = <MissingDetails labelOf={labelOf} missing={selection.missing} onSelect={onSelectItem} />;
  } else {
    const { node } = selection;
    details = (
      <div className={styles.pane} data-detail="item">
        <ItemHead labelOf={labelOf} node={node} status={statuses.get(node.nodeId) ?? 'ok'} />
        <section aria-label={t('inspector.relations')} className={styles.section}>
          <h4 className={styles.section__head}>{t('inspector.relations')}</h4>
          <dl className={styles.relations}>
            <dt>{t('inspector.dependsOn')}</dt>
            <RelationList ids={requirementsOf(node.nodeId)} labelOf={labelOf} onSelect={onSelectItem} />
            <dt>{t('inspector.requiredBy')}</dt>
            <RelationList ids={dependentsOf(node.nodeId)} labelOf={labelOf} onSelect={onSelectItem} />
            {conflictsOf(node.nodeId).length > 0 ? (
              <>
                <dt>{t('inspector.conflicts')}</dt>
                <RelationList ids={conflictsOf(node.nodeId)} labelOf={labelOf} onSelect={onSelectItem} tone="danger" />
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
  } = props;
  const t = useTranslations(configurationWorkbenchMessages);
  const blocked = overlay.items.filter(({ severity }) => severity === 'blocked').length;
  const checksCount = blocked > 0 ? blocked : overlay.items.length;
  const details = <ConfigurationDetails {...props} />;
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
              {hasCard && checksCount > 0 ? <Badge variant={blocked > 0 ? 'destructive' : 'warning'}>{checksCount}</Badge> : null}
            </TabsTrigger>
            <TabsTrigger value="adjustments">
              {t('inspector.adjustments')}
              {hasCard && diff.summary.changedNodes > 0 ? <Badge>{diff.summary.changedNodes}</Badge> : null}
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
              <div className={styles.pane}><LocalPreviewUnifiedDiff diff={diff} /></div>
              {undoDepth > 0 ? (
                <div className={styles.foot}>
                  <Button disabled={mutationDisabled} onClick={onUndo} size="sm" type="button" variant="outline">
                    {t('adjustments.undo', { count: undoDepth })}
                  </Button>
                  <Button disabled={mutationDisabled} onClick={onResetAll} size="sm" type="button" variant="outline">
                    {t('adjustments.reset')}
                  </Button>
                </div>
              ) : null}
            </>
          ) : <p className={styles.placeholder}>{t('inspector.noCard')}</p>}
        </TabsContent>
      </Tabs>
    </section>
  );
}
