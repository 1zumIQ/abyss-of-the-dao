import type { LocalPreviewGraphTranslator } from './graph-text';
import type {
  LocalPreviewResolutionExplanationListV1,
  LocalPreviewResolutionExplanationNodeV1,
  LocalPreviewResolutionExplanationV1,
} from '@daoyuan/previewer/view-model';
import {
  diagnosticCode,
  diagnosticText,
  diagnosticVersion,
  joinDiagnosticText,
  type LocalPreviewDiagnosticPart,
  type LocalPreviewDiagnosticText,
} from './diagnostic-text';
import { localPreviewNodeLabelText } from './node-label-text';

/** Writes one locale-free resolution explanation as a sentence in the translator's locale. */
export function localPreviewResolutionExplanationText(
  explanation: LocalPreviewResolutionExplanationV1,
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticText {
  const node = ({ nodeId, label }: LocalPreviewResolutionExplanationNodeV1): LocalPreviewDiagnosticPart => ({
    kind: 'item', nodeId, text: localPreviewNodeLabelText(label, t),
  });
  const join = (items: readonly LocalPreviewDiagnosticPart[], total: number) => {
    const text = joinDiagnosticText(items, t('explanation.list.separator'));
    return total > items.length ? diagnosticText(t, 'explanation.list.more', { items: text, count: total }) : text;
  };
  const facts = (list: LocalPreviewResolutionExplanationListV1) => join(list.items.map(diagnosticCode), list.total);
  const versions = (list: LocalPreviewResolutionExplanationListV1) => (
    join(list.items.map(diagnosticVersion), list.total)
  );
  const versionSuffix = (list: LocalPreviewResolutionExplanationListV1): LocalPreviewDiagnosticText => (
    list.total > 0 ? [' ', ...versions(list)] : []
  );

  switch (explanation.kind) {
    case 'locked':
      return explanation.version === null
        ? diagnosticText(t, 'explanation.lockedUnavailable', { node: node(explanation.node) })
        : diagnosticText(t, 'explanation.locked', {
            node: node(explanation.node),
            version: diagnosticVersion(explanation.version),
          });
    case 'required':
      return explanation.versions.total > 0
        ? diagnosticText(t, 'explanation.required', {
            node: node(explanation.node),
            versions: versions(explanation.versions),
          })
        : diagnosticText(t, 'explanation.requiredNone', { node: node(explanation.node) });
    case 'dependency': {
      const parameters = {
        source: node(explanation.source),
        sourceVersions: versionSuffix(explanation.sourceVersions),
        target: node(explanation.target),
        ranges: explanation.ranges.total > 0
          ? facts(explanation.ranges)
          : t('explanation.declaredRange'),
      };
      if (explanation.targetRemoved) return diagnosticText(t, 'explanation.dependency.removed', parameters);
      return explanation.matchingVersions.total === 0
        ? diagnosticText(t, 'explanation.dependency.unsatisfiable', parameters)
        : diagnosticText(t, 'explanation.dependency.selection', {
            ...parameters,
            versions: versions(explanation.matchingVersions),
          });
    }
    case 'conflict':
      return diagnosticText(t, 'explanation.conflict', {
        source: node(explanation.source),
        sourceVersion: diagnosticVersion(explanation.sourceVersion),
        target: node(explanation.target),
        targetVersions: versionSuffix(explanation.targetVersions),
        range: diagnosticCode(explanation.range),
      });
    case 'no-versions':
      if (explanation.lockedVersion !== null) {
        return diagnosticText(t, 'explanation.noVersions.locked', {
          node: node(explanation.node),
          version: diagnosticVersion(explanation.lockedVersion),
        });
      }
      return diagnosticText(
        t,
        explanation.removed ? 'explanation.noVersions.removed' : 'explanation.noVersions.none',
        { node: node(explanation.node) },
      );
    case 'cycle':
      return diagnosticText(t, 'explanation.cycle', {
        nodes: join(explanation.nodes.map(node), explanation.total),
      });
    case 'ineligible':
      return diagnosticText(t, 'explanation.ineligible', {
        node: node(explanation.node),
        version: diagnosticVersion(explanation.version),
        components: facts(explanation.components),
      });
    case 'hidden':
      return diagnosticText(t, 'explanation.hidden', { count: explanation.count });
  }
}
