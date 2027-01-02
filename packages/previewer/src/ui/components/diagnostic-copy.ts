'use client';

import type { Locale } from '@daoyuan/i18n/core';

import satisfies from 'semver/functions/satisfies';

import {
  localPreviewDiagnosticCategoriesV1,
  type LocalPreviewAnalysis,
  type LocalPreviewDiagnosticOverlayItemV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewGraphViewModelV1,
} from '@daoyuan/previewer/view-model';
import { localPreviewOverlayCopyStateV1 } from '@daoyuan/previewer/view-model/overlay-summary';

import { localPreviewDiagnosticDetailEvidence } from './diagnostic-detail-text';
import { localPreviewDiagnosticCategoryMessageKeys, localPreviewDiagnosticItemMessageKeys } from './diagnostic-message-keys';
import {
  diagnosticCode,
  diagnosticText,
  diagnosticVersion,
  joinDiagnosticText,
  type LocalPreviewDiagnosticEvidence,
  type LocalPreviewDiagnosticPart,
  type LocalPreviewDiagnosticText,
} from './diagnostic-text';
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
  analysis: LocalPreviewAnalysis,
  t: MessageTranslator,
): Readonly<{ title: string; description: string }> {
  const state = localPreviewOverlayCopyStateV1(overlay, analysis);
  return {
    title: t(`overlay.${state}.title`, { count: overlay.items.length }),
    description: t(`overlay.${state}.description`),
  };
}

function confirmedRelationDetails(
  item: LocalPreviewDiagnosticOverlayItemV1,
  graph: LocalPreviewDiagnosticGraph,
  names: ReadonlyMap<string, string>,
  locale: Locale,
  t: MessageTranslator,
): readonly Readonly<{ id: string; text: LocalPreviewDiagnosticText }>[] {
  if (
    item.code !== 'DEPENDENCY_RANGE_UNSATISFIED'
    && item.code !== 'DEPENDENCY_MISSING'
    && item.code !== 'DECLARED_CONFLICT'
  ) return [];

  const nodes = new Map(graph.nodes.map((node) => [node.nodeId, node]));
  const named = (nodeId: string, fallback = t('graph.accessible.unrecognizedTarget')): LocalPreviewDiagnosticPart => (
    { kind: 'item', nodeId, text: names.get(nodeId) ?? fallback }
  );
  const versioned = (nodeId: string): LocalPreviewDiagnosticText => {
    const version = nodes.get(nodeId)?.versions.proposed;
    return version ? [named(nodeId), ' ', diagnosticVersion(version)] : [named(nodeId)];
  };
  // A release published before the single core keeps its signed declaration beside this card's reading.
  const withDeclaration = (
    text: LocalPreviewDiagnosticText,
    declaredAs: readonly string[] | undefined,
    target: LocalPreviewDiagnosticPart,
  ) => (
    declaredAs?.length ? [...text, ' ', ...diagnosticText(t, 'diagnostic.relation.declaredAs', {
      components: joinDiagnosticText(declaredAs.map(diagnosticCode), locale === 'zh' ? '、' : ', '),
      target,
    })] : text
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
      const text = diagnosticText(t, edge.kind === 'conflict'
        ? 'diagnostic.relation.conflict'
        : version ? 'diagnostic.relation.dependency' : 'diagnostic.relation.missing', {
        source: versioned(declaration.declaredByNodeId),
        target: edge.kind === 'conflict' ? versioned(declaration.targetNodeId) : named(declaration.targetNodeId),
        range: diagnosticCode(declaration.range),
        version: version ? diagnosticVersion(version) : '',
      });
      return withDeclaration(text, declaration.declaredAs, named(declaration.targetNodeId));
    });
    return texts.length > 0 ? [{ id: edge.edgeId, text: joinDiagnosticText(texts, ' ') }] : [];
  });
  if (item.code === 'DEPENDENCY_MISSING') {
    const unresolvedIds = new Set(item.unresolvedRelationIds);
    for (const relation of graph.unresolvedRelations) {
      if (
        !unresolvedIds.has(relation.relationId)
        || relation.ranges.proposed === null
      ) continue;
      const target = named(relation.targetNodeId, localPreviewNodeLabelText(relation.targetLabel, t));
      details.push({
        id: relation.relationId,
        text: withDeclaration(diagnosticText(t, 'diagnostic.relation.missing', {
          source: versioned(relation.declaredByNodeId),
          target,
          range: diagnosticCode(relation.ranges.proposed),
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
  /** The items it concerns that no line below names. */
  affected: readonly Readonly<{ nodeId: string; name: string }>[];
  relations: readonly Readonly<{ id: string; text: LocalPreviewDiagnosticText }>[];
  explanationsIntro: string | null;
  explanations: readonly LocalPreviewDiagnosticText[];
  guidance: string;
  details: readonly LocalPreviewDiagnosticEvidence[];
  omitted: string | null;
}>;

export function localPreviewDiagnosticFindingCopy(
  item: LocalPreviewDiagnosticOverlayItemV1,
  graph: LocalPreviewDiagnosticGraph,
  locale: Locale,
  t: MessageTranslator,
): LocalPreviewDiagnosticFindingCopy {
  const names = new Map(graph.nodes.map(({ nodeId, label }) => [nodeId, localPreviewNodeLabelText(label, t)] as const));
  const messageKeys = localPreviewDiagnosticItemMessageKeys(item);
  const relations = confirmedRelationDetails(item, graph, names, locale, t);
  const explanations = item.explanations.map((explanation) => localPreviewResolutionExplanationText(explanation, t));
  const details = item.details.map((detail) => localPreviewDiagnosticDetailEvidence(detail, names, locale, t));
  const named = new Set([
    ...relations.map(({ text }) => text),
    ...explanations,
    ...details.flatMap(({ text, facts }) => [text, ...facts.map(({ value }) => value)]),
  ].flat().flatMap((part) => (typeof part === 'object' && part.kind === 'item' ? [part.nodeId] : [])));
  return {
    category: t(localPreviewDiagnosticCategoryMessageKeys[localPreviewDiagnosticCategoriesV1[item.code]]),
    title: t(messageKeys.title),
    affected: [...new Set(item.nodeIds)].flatMap((nodeId) => {
      const name = names.get(nodeId);
      return name === undefined || named.has(nodeId) ? [] : [{ nodeId, name }];
    }),
    relations,
    explanationsIntro: explanations.length > 0 ? t("these_requirements_cannot_be_satisfied_together") : null,
    explanations,
    guidance: t(messageKeys.description),
    details,
    omitted: item.omittedDetailCount > 0
      ? `${t("another")} ${item.omittedDetailCount} ${t("location_or_environment_details_are_hidden")}`
      : null,
  };
}
