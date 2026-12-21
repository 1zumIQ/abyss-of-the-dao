'use client';

import type { Locale } from '@daoyuan/i18n/core';

import satisfies from 'semver/functions/satisfies';

import {
  localPreviewDiagnosticCategoriesV1,
  localPreviewOverlayCopyStateV1,
  type LocalPreviewDiagnosticOverlayItemV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewGraphViewModelV1,
} from '@daoyuan/previewer/view-model';

import {
  localPreviewDiagnosticCategoryMessageKeys,
  localPreviewDiagnosticDetailText,
  localPreviewDiagnosticItemMessageKeys,
} from './diagnostic-message-keys';
import type { LocalPreviewGraphTranslator as MessageTranslator } from './graph-text';
import { localPreviewResolutionExplanationText } from './resolution-explanation-text';
import { localPreviewNodeLabelText } from './node-label-text';

/*
 * The verdict and findings in words: the configuration page's command bar and Checks, and the Preview dock's
 * frame, lay them out themselves.
 */

/** The graph a finding names its items and relations from. */
type LocalPreviewDiagnosticGraph = Pick<
  LocalPreviewGraphViewModelV1,
  'verdict' | 'edges' | 'unresolvedRelations'
> & {
  nodes: readonly Pick<LocalPreviewGraphNodeViewModelV1, 'nodeId' | 'label' | 'versions'>[];
};

export function getLocalPreviewDiagnosticOverlayCopy(
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
  verdict: LocalPreviewGraphViewModelV1['verdict'],
  t: MessageTranslator,
): Readonly<{ title: string; description: string }> {
  const state = localPreviewOverlayCopyStateV1(overlay, verdict);
  return {
    title: t(`overlay.${state}.title`, { count: overlay.items.length }),
    description: t(`overlay.${state}.description`),
  };
}

function diagnosticSubject(
  item: LocalPreviewDiagnosticOverlayItemV1,
  titleByNodeId: ReadonlyMap<string, string>,
  locale: Locale,
  t: MessageTranslator,
): string | null {
  const titles = [...new Set(item.nodeIds.flatMap((nodeId) => {
    const title = titleByNodeId.get(nodeId);
    return title ? [title] : [];
  }))];
  if (titles.length === 0) return null;
  const subjects = titles.slice(0, 2).join(locale === 'zh' ? '、' : ', ');
  const remaining = titles.length - 2;
  if (remaining <= 0) return subjects;
  return t(remaining === 1 ? 'diagnostic.additionalSubject' : 'diagnostic.additionalSubjects', {
    subjects,
    count: remaining,
  });
}

function confirmedRelationDetails(
  item: LocalPreviewDiagnosticOverlayItemV1,
  graph: LocalPreviewDiagnosticGraph,
  locale: Locale,
  t: MessageTranslator,
): readonly Readonly<{ id: string; text: string }>[] {
  if (
    item.code !== 'DEPENDENCY_RANGE_UNSATISFIED'
    && item.code !== 'DEPENDENCY_MISSING'
    && item.code !== 'DECLARED_CONFLICT'
  ) return [];

  const nodes = new Map(graph.nodes.map((node) => [node.nodeId, node]));
  const labels = new Map(graph.nodes.map((node) => (
    [node.nodeId, localPreviewNodeLabelText(node.label, t)] as const
  )));
  const name = (nodeId: string) => labels.get(nodeId) ?? t('graph.accessible.unrecognizedTarget');
  const versionedName = (nodeId: string) => {
    const version = nodes.get(nodeId)?.versions.proposed;
    return version ? t('diagnostic.relation.versionedName', { name: name(nodeId), version }) : name(nodeId);
  };
  // A release published before the single core keeps its signed declaration beside this card's reading.
  const withDeclaration = (text: string, declaredAs: readonly string[] | undefined, target: string) => (
    declaredAs?.length ? `${text} ${t('diagnostic.relation.declaredAs', {
      components: declaredAs.join(locale === 'zh' ? '、' : ', '),
      target,
    })}` : text
  );
  const edgeIds = new Set(item.edgeIds);
  // The overlay already selects the confirmed relations for this diagnostic.
  const details = graph.edges.filter((edge) => edgeIds.has(edge.edgeId)).flatMap((edge) => {
    const declarations = edge.declarations.proposed.filter((declaration) => (
      edge.kind !== 'conflict'
      || satisfies(nodes.get(declaration.targetNodeId)?.versions.proposed ?? '', declaration.range)
    ));
    const texts = declarations.map((declaration) => {
      const version = nodes.get(declaration.targetNodeId)?.versions.proposed;
      const text = t(edge.kind === 'conflict'
        ? 'diagnostic.relation.conflict'
        : version ? 'diagnostic.relation.dependency' : 'diagnostic.relation.missing', {
        source: versionedName(declaration.declaredByNodeId),
        target: edge.kind === 'conflict' ? versionedName(declaration.targetNodeId) : name(declaration.targetNodeId),
        range: declaration.range,
        version: version ?? '',
      });
      return withDeclaration(text, declaration.declaredAs, name(declaration.targetNodeId));
    });
    return texts.length > 0 ? [{ id: edge.edgeId, text: texts.join(' ') }] : [];
  });
  if (item.code === 'DEPENDENCY_MISSING') {
    const unresolvedIds = new Set(item.unresolvedRelationIds);
    for (const relation of graph.unresolvedRelations) {
      if (
        !unresolvedIds.has(relation.relationId)
        || relation.ranges.proposed === null
      ) continue;
      const target = labels.get(relation.targetNodeId) ?? localPreviewNodeLabelText(relation.targetLabel, t);
      details.push({
        id: relation.relationId,
        text: withDeclaration(t('diagnostic.relation.missing', {
          source: versionedName(relation.declaredByNodeId),
          target,
          range: relation.ranges.proposed,
        }), relation.declaredAs, target),
      });
    }
  }
  return details;
}

/** One finding's words, as the findings list draws them: for pages that lay findings out themselves. */
export type LocalPreviewDiagnosticFindingCopy = Readonly<{
  category: string;
  title: string;
  /** Who it concerns, when no confirmed relation names them. */
  subject: string | null;
  relations: readonly Readonly<{ id: string; text: string }>[];
  explanationsIntro: string | null;
  explanations: readonly string[];
  guidance: string;
  details: readonly string[];
  omitted: string | null;
}>;

export function localPreviewDiagnosticFindingCopy(
  item: LocalPreviewDiagnosticOverlayItemV1,
  graph: LocalPreviewDiagnosticGraph,
  locale: Locale,
  t: MessageTranslator,
): LocalPreviewDiagnosticFindingCopy {
  const titleByNodeId = new Map(graph.nodes.map(({ nodeId, label }) => [nodeId, localPreviewNodeLabelText(label, t)] as const));
  const messageKeys = localPreviewDiagnosticItemMessageKeys(item);
  const relations = confirmedRelationDetails(item, graph, locale, t);
  const subject = diagnosticSubject(item, titleByNodeId, locale, t);
  return {
    category: t(localPreviewDiagnosticCategoryMessageKeys[localPreviewDiagnosticCategoriesV1[item.code]]),
    title: t(messageKeys.title),
    subject: subject && relations.length === 0 ? t('diagnostic.impact', { subjects: subject }) : null,
    relations,
    explanationsIntro: item.explanations.length > 0 ? t("these_requirements_cannot_be_satisfied_together") : null,
    explanations: item.explanations.map((explanation) => localPreviewResolutionExplanationText(explanation, t)),
    guidance: t(messageKeys.description),
    details: item.details?.map((detail) => localPreviewDiagnosticDetailText(detail, t)) ?? [],
    omitted: (item.omittedDetailCount ?? 0) > 0
      ? `${t("another")} ${item.omittedDetailCount} ${t("location_or_environment_details_are_hidden")}`
      : null,
  };
}
