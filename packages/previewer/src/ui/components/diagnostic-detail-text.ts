import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { DAOYUAN_CORE_ID, isCardOwner, workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import type { Locale } from '@daoyuan/i18n/core';
import {
  localPreviewRelationTargetKind,
  localPreviewViewModelNodeId,
  type LocalPreviewDiagnosticDetailV1,
} from '@daoyuan/previewer/view-model';

import {
  diagnosticCode,
  diagnosticText,
  diagnosticVersion,
  joinDiagnosticText,
  type LocalPreviewDiagnosticEvidence,
  type LocalPreviewDiagnosticPart,
  type LocalPreviewDiagnosticText,
} from './diagnostic-text';
import type { LocalPreviewGraphTranslator } from './graph-text';

type DetailOf<Kind extends LocalPreviewDiagnosticDetailV1['kind']> = Extract<LocalPreviewDiagnosticDetailV1, { kind: Kind }>;
type Fact = LocalPreviewDiagnosticEvidence['facts'][number];

/** The display name of each graph node, by node ID. */
type NodeNames = ReadonlyMap<string, string>;

/**
 * Renders one locale-free evidence line; quoted host values pass through unchanged. A package or the core reads by
 * its display name in the graph, or by its own ID part when the graph does not have it.
 */
export function localPreviewDiagnosticDetailEvidence(
  detail: LocalPreviewDiagnosticDetailV1,
  names: NodeNames,
  locale: Locale,
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticEvidence {
  switch (detail.kind) {
    case 'directory-injection':
      return { text: [describeDirectoryInjection(detail, locale, { onConfigurationPage: true }) ?? ''], reason: null, facts: [] };
    case 'reset-entry':
      return {
        text: [{ kind: 'entry', nodeId: ownerNodeId(DAOYUAN_CORE_ID), entryId: detail.entryId, text: detail.title }],
        reason: null,
        facts: [],
      };
    case 'tavern-apply-rejection':
      return tavernApplyRejectionEvidence(detail, names, t);
    case 'static-directory':
      return {
        text: [
          { kind: 'entry', nodeId: ownerNodeId(DAOYUAN_CORE_ID), entryId: detail.entryId, text: detail.title },
          ' · ', t('diagnostic.fact.uid'), ' ', diagnosticCode(detail.uid),
        ],
        reason: null,
        facts: [],
        ...(detail.editable && { repair: detail }),
      };
    case 'ownership':
      return ownershipEvidence(detail, t);
    case 'replacement':
      return replacementEvidence(detail, names, t);
    default:
      return { text: detailSentence(detail, names, t), reason: null, facts: [] };
  }
}

function detailSentence(
  detail: Exclude<LocalPreviewDiagnosticDetailV1, DetailOf<
    'directory-injection' | 'reset-entry' | 'tavern-apply-rejection' | 'ownership' | 'replacement' | 'static-directory'
  >>,
  names: NodeNames,
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticText {
  const value = (text: string | null) => (
    text === null ? t('diagnostic.detail.unreadable') : text || t('diagnostic.detail.unnamed')
  );
  // An unreadable or empty value is told in words, not as a recorded one.
  const code = (text: string | null) => (text ? diagnosticCode(text) : value(text));
  const match = (matches: boolean) => t(matches ? 'diagnostic.detail.matches' : 'diagnostic.detail.doesNotMatch');
  switch (detail.kind) {
    case 'third-party-entry':
      return detail.uid === null
        ? diagnosticText(t, 'diagnostic.detail.thirdPartyItem', { name: value(detail.name) })
        : diagnosticText(t, 'diagnostic.detail.thirdPartyEntry', { name: value(detail.name), uid: diagnosticCode(detail.uid) });
    case 'locator':
      return diagnosticText(t, 'diagnostic.detail.locator', {
        scope: t(`diagnostic.detail.scope.${detail.sourceType}`),
        name: value(detail.name),
        position: detail.position,
        id: code(detail.id),
      });
    case 'locator-expected':
      return diagnosticText(t, 'diagnostic.detail.locatorExpected', {
        scope: t(`diagnostic.detail.scope.${detail.sourceType}`),
        name: value(detail.name),
        id: code(detail.id),
        count: detail.candidateCount,
      });
    case 'locator-candidate':
      return diagnosticText(t, 'diagnostic.detail.locatorCandidate', {
        expectedName: value(detail.expectedName),
        position: detail.position,
        name: value(detail.name),
        id: code(detail.id),
        idMatch: match(detail.idMatches),
        nameMatch: match(detail.nameMatches),
      });
    case 'regex-conflict':
      return diagnosticText(t, 'diagnostic.detail.regexConflict', {
        name: value(detail.characterName),
        scope: t(`diagnostic.detail.regexScope.${detail.scope}`),
        externalName: value(detail.externalName),
        id: code(detail.id),
      });
    case 'release-ineligible':
      return diagnosticText(t, 'diagnostic.detail.releaseIneligible', {
        package: ownerPart(detail.packageId, names, t),
        version: diagnosticVersion(detail.version),
        components: detailList(detail.componentIds.map(diagnosticCode), detail.omittedComponentCount, t),
      });
    case 'tavern-apply-evidence':
      return tavernApplyEvidenceText(detail.fact, t);
  }
}

/** What failed the save check and why. Its code and recorded facts go to the copied report. */
function tavernApplyRejectionEvidence(
  { reason, packageId, entryId, entryTitle }: DetailOf<'tavern-apply-rejection'>,
  names: NodeNames,
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticEvidence {
  const why = [t(`diagnostic.detail.tavernApplyReason.${reason}`)];
  if (packageId === null) return { text: why, reason: null, facts: [] };
  const owner = ownerPart(packageId, names, t);
  return entryId === null ? { text: [owner], reason: why, facts: [] } : {
    text: diagnosticText(t, 'diagnostic.detail.tavernApplyEntry', {
      package: owner,
      entry: { kind: 'entry', nodeId: ownerNodeId(packageId), entryId, text: entryTitle ?? entryId },
    }),
    reason: why,
    facts: entryTitle === null ? [] : [{ label: t('diagnostic.fact.entryId'), value: [diagnosticCode(entryId)] }],
  };
}

function detailList(
  values: readonly (LocalPreviewDiagnosticPart | LocalPreviewDiagnosticText)[],
  omittedCount: number,
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticText {
  const list = joinDiagnosticText(values, t('diagnostic.detail.tavernApplyEvidence.listSeparator'));
  return omittedCount === 0
    ? list
    : diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.more', { list, count: omittedCount });
}

function ownerNodeId(packageId: string): string {
  return localPreviewViewModelNodeId(localPreviewRelationTargetKind(packageId), packageId);
}

/**
 * Where the entry a replacement check names opens, or null when its owner has no such entry. The core's list holds
 * the built-in DLC entries too, with their restore actions.
 */
export function replacementEntryTarget(
  { reason, packageId, entryId }: DetailOf<'replacement'>,
): Readonly<{ nodeId: string; entryId: string }> | null {
  if (reason === 'target-missing') return null;
  return { nodeId: ownerNodeId(isCardOwner(packageId) ? DAOYUAN_CORE_ID : packageId), entryId };
}

function ownerPart(packageId: string, names: NodeNames, t: LocalPreviewGraphTranslator): LocalPreviewDiagnosticPart {
  const nodeId = ownerNodeId(packageId);
  return {
    kind: 'item',
    nodeId,
    text: names.get(nodeId) ?? (packageId === DAOYUAN_CORE_ID ? t('node.core') : workshopPackageLocalNameOf(packageId)),
  };
}

function ownershipEvidence(detail: DetailOf<'ownership'>, t: LocalPreviewGraphTranslator): LocalPreviewDiagnosticEvidence {
  const records = (count: number, valid: number) => [t('diagnostic.detail.recordCount', { count, valid })];
  return {
    text: diagnosticText(t, 'diagnostic.detail.ownership', {
      name: detail.worldbookName || t('diagnostic.detail.unnamed'),
      nameTruncated: detail.nameTruncated ? t('diagnostic.detail.nameTruncated') : '',
    }),
    reason: detail.reasons.length === 0 ? null : [
      detail.reasons.map((reason) => t(`diagnostic.detail.ownershipReason.${reason}`)).join(t('diagnostic.detail.reasonSeparator')),
    ],
    facts: [
      { label: t('diagnostic.fact.character'), value: [t(detail.bound ? 'diagnostic.detail.bound' : 'diagnostic.detail.unbound')] },
      { label: t('diagnostic.fact.bindingRecords'), value: records(detail.bindingCount, detail.validBindingCount) },
      { label: t('diagnostic.fact.installationRecords'), value: records(detail.ledgerCount, detail.validLedgerCount) },
    ],
  };
}

function replacementReason(detail: DetailOf<'replacement'>, t: LocalPreviewGraphTranslator): LocalPreviewDiagnosticText {
  if (detail.baseVersion) {
    const version = diagnosticVersion(detail.baseVersion);
    if (detail.failure === 'text-alignment-limit') return diagnosticText(t, 'diagnostic.detail.replacement.alignmentLimit', { version });
    if (detail.failure === 'text-base-mismatch') return diagnosticText(t, 'diagnostic.detail.replacement.base', { version });
    if (detail.reason === 'conflict') return diagnosticText(t, 'diagnostic.detail.replacement.upstream', { version });
  }
  if (detail.reason === 'template' && detail.source?.uid !== undefined) {
    return [t('diagnostic.detail.replacement.controller')];
  }
  return [t(`diagnostic.detail.replacement.reason.${detail.reason}`)];
}

function directoryRowFacts(
  { rows = [], omittedRowCount = 0 }: DetailOf<'replacement'>,
  t: LocalPreviewGraphTranslator,
): readonly Fact[] {
  const missing = rows.filter(({ lines }) => lines.length === 0);
  const repeated = rows.filter(({ lines }) => lines.length > 0);
  return [
    ...(missing.length ? [{
      label: t('diagnostic.fact.missingRows'),
      value: detailList(missing.map(({ name }) => [name]), 0, t),
    }] : []),
    ...(repeated.length ? [{
      label: t('diagnostic.fact.repeatedRows'),
      value: detailList(repeated.map(({ name, lines, omittedLineCount }) => (
        diagnosticText(t, 'diagnostic.detail.replacement.repeatedRow', {
          name, lines: detailList(lines.map((line) => [String(line)]), omittedLineCount, t),
        })
      )), 0, t),
    }] : []),
    ...(omittedRowCount ? [{
      label: t('diagnostic.fact.otherRows'),
      value: [t('diagnostic.detail.replacement.moreRows', { count: omittedRowCount })],
    }] : []),
  ];
}

/** An in-place replacement finding: the entry and its owner version, why, then where and who contributes. */
function replacementEvidence(
  detail: DetailOf<'replacement'>,
  names: NodeNames,
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticEvidence {
  const owner = ownerPart(detail.packageId, names, t);
  // The entry reads by the title the card gives it; its ID is then a fact of its own.
  const title = detail.source?.title;
  const target = replacementEntryTarget(detail);
  const entry = target ? { kind: 'entry' as const, ...target, text: title || detail.entryId } : title || diagnosticCode(detail.entryId);
  return {
    text: detail.ownerVersion === null
      ? diagnosticText(t, 'diagnostic.detail.replacement.targetUnselected', { owner, entry })
      : diagnosticText(t, 'diagnostic.detail.replacement.target', { owner, version: diagnosticVersion(detail.ownerVersion), entry }),
    reason: replacementReason(detail, t),
    ...(detail.canRestore && { repair: detail }),
    facts: [
      ...(title ? [{ label: t('diagnostic.fact.entryId'), value: [diagnosticCode(detail.entryId)] }] : []),
      ...(detail.source?.uid === undefined ? [] : [{ label: t('diagnostic.fact.uid'), value: [diagnosticCode(detail.source.uid)] }]),
      ...(detail.observedTitle === undefined ? [] : [{
        label: t('diagnostic.fact.currentTitle'),
        value: [detail.observedTitle || t('diagnostic.detail.unnamed')],
      }]),
      ...directoryRowFacts(detail, t),
      ...(detail.pointer === null ? [] : [{ label: t('diagnostic.fact.field'), value: [diagnosticCode(detail.pointer || '/')] }]),
      ...(detail.line ? [{ label: t('diagnostic.fact.line'), value: [diagnosticCode(detail.line)] }] : []),
      ...(detail.contributors.length + detail.omittedContributorCount === 0 ? [] : [{
        label: t('diagnostic.fact.contributors'),
        value: detailList(detail.contributors.map((contributor) => (
          diagnosticText(t, 'diagnostic.detail.replacement.contributor', {
            owner: ownerPart(contributor.packageId, names, t),
            version: diagnosticVersion(contributor.version),
            entryId: diagnosticCode(contributor.entryId),
          })
        )), detail.omittedContributorCount, t),
      }]),
    ],
  };
}

function tavernApplyEvidenceText(
  fact: DetailOf<'tavern-apply-evidence'>['fact'],
  t: LocalPreviewGraphTranslator,
): LocalPreviewDiagnosticText {
  const list = (values: readonly (LocalPreviewDiagnosticPart | LocalPreviewDiagnosticText)[], omittedCount: number) => (
    detailList(values.length === 0 ? [[t('diagnostic.detail.tavernApplyEvidence.none')]] : values, omittedCount, t)
  );
  const id = (value: string | null) => (
    value === null ? t('diagnostic.detail.tavernApplyEvidence.notRecorded') : diagnosticCode(value)
  );
  switch (fact.type) {
    case 'ledger-regex':
      return diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.ledgerRegex', {
        recorded: id(fact.recordedId),
        signed: id(fact.signedId),
      });
    case 'observed-regex':
      return diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.observedRegex', {
        ids: list(fact.ids.map((value) => (
          value === null ? [t('diagnostic.detail.unreadable')] : diagnosticCode(value)
        )), fact.omittedCount),
      });
    case 'entry-count':
      return diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.entryCount', { expected: fact.expected, observed: fact.observed });
    case 'entries':
      return diagnosticText(t, `diagnostic.detail.tavernApplyEvidence.entries.${fact.difference}`, {
        ids: list(fact.ids.map(diagnosticCode), fact.omittedCount),
      });
    case 'kind':
      return diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.kind', {
        entries: list(fact.entries.map((entry) => diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.kindEntry', {
          entryId: diagnosticCode(entry.entryId),
          expected: t(`diagnostic.detail.tavernApplyEvidence.entryKind.${entry.expectedKind}`),
          observed: t(`diagnostic.detail.tavernApplyEvidence.entryKind.${entry.observedKind}`),
        })), fact.omittedCount),
      });
    case 'order':
      return diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.order');
    case 'unavailable':
      return diagnosticText(t, 'diagnostic.detail.tavernApplyEvidence.unavailable', {
        inputs: list(fact.inputs.map((input) => [t(`diagnostic.detail.tavernApplyEvidence.input.${input}`)]), 0),
      });
  }
}
