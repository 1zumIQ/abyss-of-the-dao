'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewExplorerMessages } from '@/modules/local-preview/ui/components/explorer-messages';

import { useEffect, useState } from 'react';

import {
  localPreviewInteractionNodeSchemaV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewInteractionEntryContentDetailV1,
  type LocalPreviewInteractionNodeV1,
  type LocalPreviewInteractionPackageContentActionV1,
  type LocalPreviewInteractionSwitchActionV1,
} from '@/modules/local-preview/ui/view-model';

import type {
  LocalPreviewEntryContentDetailRequestV1,
} from './LocalPreviewEntryContentDiff';
import {
  LocalPreviewNodeInspector,
  type LocalPreviewNodeInspectorProps,
} from './LocalPreviewNodeInspector';
import styles from './local-preview-inspector.module.css';

export type LocalPreviewNodeDetailRequestV1 = Readonly<{
  nodeKind: 'component' | 'package';
  ownerId: string;
}>;

export interface LocalPreviewSelectedNodeInspectorProps {
  selectedNodeId: string | null;
  graph: LocalPreviewGraphViewModelV1;
  revision: number;
  checking?: boolean;
  applySwitchAction(
    action: LocalPreviewInteractionSwitchActionV1,
  ): Promise<boolean>;
  applyPackageContentAction(
    packageId: string,
    version: string,
    action: LocalPreviewInteractionPackageContentActionV1,
  ): Promise<boolean>;
  loadNodeDetail(
    request: LocalPreviewNodeDetailRequestV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionNodeV1>;
  loadEntryContentDetail(
    request: LocalPreviewEntryContentDetailRequestV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<LocalPreviewInteractionEntryContentDetailV1>;
  setPackageIntent: LocalPreviewNodeInspectorProps['setPackageIntent'];
}

type SelectedNodeState =
  | Readonly<{ requestKey: string; status: 'loading'; node: null }>
  | Readonly<{
    requestKey: string;
    status: 'ready';
    node: LocalPreviewInteractionNodeV1;
  }>
  | Readonly<{ requestKey: string; status: 'failed'; node: null }>;

export function LocalPreviewSelectedNodeInspector({
  selectedNodeId,
  graph,
  revision,
  checking = false,
  applySwitchAction,
  applyPackageContentAction,
  loadNodeDetail,
  loadEntryContentDetail,
  setPackageIntent,
}: LocalPreviewSelectedNodeInspectorProps) {
  const t = useTranslations(localPreviewExplorerMessages);
  const selectedGraphNode = graph.nodes.find(({ nodeId }) => (
    nodeId === selectedNodeId
  )) ?? null;
  const requestKey = selectedGraphNode === null
    ? null
    : `${revision}\u0000${selectedGraphNode.nodeId}`;
  const selectedNodeKind = selectedGraphNode?.kind ?? null;
  const selectedOwnerId = selectedGraphNode?.ownerId ?? null;
  const [state, setState] = useState<SelectedNodeState>(() => ({
    requestKey: requestKey ?? '',
    status: 'loading',
    node: null,
  }));
  const retainedState = state.status === 'ready'
    && state.node.nodeId === selectedGraphNode?.nodeId
    ? state
    : null;
  const visibleState = requestKey === null
    ? null
    : state.requestKey === requestKey
      ? state
      : retainedState ?? { requestKey, status: 'loading' as const, node: null };
  const detailRefreshing = visibleState?.status === 'ready'
    && visibleState.requestKey !== requestKey;

  useEffect(() => {
    if (
      selectedNodeKind === null
      || selectedOwnerId === null
      || requestKey === null
      || checking
    ) return;
    const controller = new AbortController();
    void loadNodeDetail({
      nodeKind: selectedNodeKind,
      ownerId: selectedOwnerId,
    }, { signal: controller.signal }).then(
      (node) => {
        if (controller.signal.aborted) return;
        const parsed = localPreviewInteractionNodeSchemaV1.safeParse(node);
        setState(parsed.success
          ? { requestKey, status: 'ready', node: parsed.data }
          : { requestKey, status: 'failed', node: null });
      },
      () => {
        if (!controller.signal.aborted) {
          setState({ requestKey, status: 'failed', node: null });
        }
      },
    );
    return () => controller.abort();
  }, [checking, loadNodeDetail, requestKey, selectedNodeKind, selectedOwnerId]);

  if (visibleState === null) {
    return (
      <LocalPreviewNodeInspector
        applyPackageContentAction={applyPackageContentAction}
        applySwitchAction={applySwitchAction}
        checking={checking}
        componentRole={null}
        loadEntryContentDetail={loadEntryContentDetail}
        node={null}
        setPackageIntent={setPackageIntent}
      />
    );
  }
  if (visibleState.status === 'loading') {
    return (
      <section className={styles.nodeInspector} role="status">
        <h3>{t("loading_details")}</h3>
      </section>
    );
  }
  if (visibleState.status === 'failed') {
    return (
      <section className={styles.nodeInspector} role="alert">
        <h3>{t("details_temporarily_unavailable")}</h3>
        <p>{t("select_it_again_and_retry")}</p>
      </section>
    );
  }
  return (
    <LocalPreviewNodeInspector
      applyPackageContentAction={applyPackageContentAction}
      applySwitchAction={applySwitchAction}
      checking={checking || detailRefreshing}
      componentRole={selectedGraphNode?.componentRole ?? null}
      availableUpdateVersion={selectedGraphNode?.availableUpdateVersion ?? null}
      loadEntryContentDetail={loadEntryContentDetail}
      node={visibleState.node}
      setPackageIntent={setPackageIntent}
    />
  );
}
