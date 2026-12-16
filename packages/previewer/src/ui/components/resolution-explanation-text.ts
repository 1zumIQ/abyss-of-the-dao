import type { LocalPreviewGraphTranslator } from './graph-text';
import type {
  LocalPreviewResolutionExplanationListV1,
  LocalPreviewResolutionExplanationNodeV1,
  LocalPreviewResolutionExplanationV1,
} from '@daoyuan/previewer/view-model';
import { localPreviewNodeLabelText } from './node-label-text';

/** Writes one locale-free resolution explanation as a sentence in the translator's locale. */
export function localPreviewResolutionExplanationText(
  explanation: LocalPreviewResolutionExplanationV1,
  t: LocalPreviewGraphTranslator,
): string {
  const node = (label: LocalPreviewResolutionExplanationNodeV1) => t('explanation.quoted', {
    name: localPreviewNodeLabelText(label, t),
  });
  const join = (items: readonly string[], total: number) => {
    const text = items.join(t('explanation.list.separator'));
    return total > items.length ? t('explanation.list.more', { items: text, count: total }) : text;
  };
  const facts = (
    list: LocalPreviewResolutionExplanationListV1,
    format: (fact: string) => string = (fact) => fact,
  ) => join(list.items.map(format), list.total);
  const versions = (list: LocalPreviewResolutionExplanationListV1) => (
    facts(list, (version) => `v${version}`)
  );
  const versionSuffix = (list: LocalPreviewResolutionExplanationListV1) => (
    list.total > 0 ? ` ${versions(list)}` : ''
  );

  switch (explanation.kind) {
    case 'locked':
      return explanation.version === null
        ? t('explanation.lockedUnavailable', { node: node(explanation.node) })
        : t('explanation.locked', { node: node(explanation.node), version: explanation.version });
    case 'required':
      return explanation.versions.total > 0
        ? t('explanation.required', {
            node: node(explanation.node),
            versions: versions(explanation.versions),
          })
        : t('explanation.requiredNone', { node: node(explanation.node) });
    case 'dependency': {
      const parameters = {
        source: node(explanation.source),
        sourceVersions: versionSuffix(explanation.sourceVersions),
        target: node(explanation.target),
        ranges: explanation.ranges.total > 0
          ? facts(explanation.ranges)
          : t('explanation.declaredRange'),
      };
      if (explanation.targetRemoved) return t('explanation.dependency.removed', parameters);
      return explanation.matchingVersions.total === 0
        ? t('explanation.dependency.unsatisfiable', parameters)
        : t('explanation.dependency.selection', {
            ...parameters,
            versions: versions(explanation.matchingVersions),
          });
    }
    case 'conflict':
      return t('explanation.conflict', {
        source: node(explanation.source),
        sourceVersion: explanation.sourceVersion,
        target: node(explanation.target),
        targetVersions: versionSuffix(explanation.targetVersions),
        range: explanation.range,
      });
    case 'no-versions':
      if (explanation.lockedVersion !== null) {
        return t('explanation.noVersions.locked', {
          node: node(explanation.node),
          version: explanation.lockedVersion,
        });
      }
      return t(
        explanation.removed ? 'explanation.noVersions.removed' : 'explanation.noVersions.none',
        { node: node(explanation.node) },
      );
    case 'cycle':
      return t('explanation.cycle', {
        nodes: join(explanation.nodes.map(node), explanation.total),
      });
    case 'ineligible':
      return t('explanation.ineligible', {
        node: node(explanation.node),
        version: explanation.version,
        components: facts(explanation.components),
      });
    case 'hidden':
      return t('explanation.hidden', { count: explanation.count });
  }
}
