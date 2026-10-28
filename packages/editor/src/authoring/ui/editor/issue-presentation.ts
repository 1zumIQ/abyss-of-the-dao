import { messages } from './messages';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';
import type { ValidationFindingV1, ValidationLocatorV1 } from '@daoyuan/rules/findings';
import { presentScriptCodeFinding } from '@daoyuan/editor/ui/script-code-finding';

import {
  editorSectionForLocator,
  pointerSegments,
  type DraftEditorSection,
} from '../routes';
import type { DraftSectionSnapshot } from '../state/draft-mutation-coordinator';

function locatorPointer(locator: ValidationLocatorV1): string | undefined {
  return 'pointer' in locator ? locator.pointer : undefined;
}

/** Short human label for an issue deep link, such as Entry · ID or Style file · path. */
export function locatorLinkLabel(locator: ValidationLocatorV1, locale: Locale = DEFAULT_LOCALE): string {
  const { target } = locator;
  if (target.kind === 'entry') return translate(messages, locale, "locatorlinklabel.entry", { value1: String(target.entryId) });
  if (target.kind === 'asset') return translate(messages, locale, "locatorlinklabel.image", { value1: String(target.assetId) });
  if (target.kind === 'relation') {
    return `${target.relation === 'dependency' ? translate(messages, locale, "commonrelationshortcuts.dependency") : translate(messages, locale, "commonrelationshortcuts.conflict")} · ${target.targetId}`;
  }
  if (target.kind === 'file') {
    return locator.area === 'styles' ? translate(messages, locale, "locatorlinklabel.styleFile", { value1: String(target.path) }) : translate(messages, locale, "locatorlinklabel.document", { value1: String(target.path) });
  }
  if (locator.area === 'version') return translate(messages, locale, "locatorlinklabel.basicInformationVersion");
  const [root, targetId] = pointerSegments(locatorPointer(locator));
  if (root === 'openingPresets') return targetId ? translate(messages, locale, "locatorlinklabel.openingPreset", { value1: String(targetId) }) : translate(messages, locale, "openingpresetsworkspace.openingPresets");
  if (root === 'dependencies' || root === 'conflicts') {
    const relationLabel = root === 'dependencies' ? translate(messages, locale, "commonrelationshortcuts.dependency") : translate(messages, locale, "commonrelationshortcuts.conflict");
    return targetId ? `${relationLabel} · ${targetId}` : translate(messages, locale, "locatorlinklabel.dependenciesAndConflicts", { value1: String(relationLabel) });
  }
  return translate(messages, locale, "basicinformationform.basicInformation");
}

/**
 * Schema validators keep their original diagnostic message in the report, but
 * those implementation details are not useful in the editor. Present stable,
 * task-oriented copy from the finding code and locator instead, including for
 * reports that were persisted before this UI existed.
 */
export function validationFindingMessage(finding: ValidationFindingV1, locale: Locale = DEFAULT_LOCALE): string {
  if (finding.code !== 'submission_schema_invalid') {
    return presentScriptCodeFinding({
      code: finding.code,
      message: finding.message,
      ...('textRange' in finding.locator && finding.locator.textRange
        ? { textRange: finding.locator.textRange }
        : {}),
    }, locale) ?? finding.message;
  }

  const [field] = pointerSegments(locatorPointer(finding.locator));
  if (finding.locator.area === 'package') {
    if (field === 'displayName') return translate(messages, locale, "validationfindingmessage.enterAWorkNameWithinTheLengthLimit");
    if (field === 'summary') return translate(messages, locale, "validationfindingmessage.enterAWorkDescriptionWithinTheLengthLimit");
    if (field === 'slug') return translate(messages, locale, "validationfindingmessage.invalidIdFormatUseLowercaseLettersNumbersAndUnderscores");
    if (field === 'openingPresets') return translate(messages, locale, "validationfindingmessage.theOpeningPresetIsIncompleteCheckRequiredFieldsDuplicate");
    return translate(messages, locale, "validationfindingmessage.basicInformationIsIncompleteCheckRequiredFieldsAndFormats");
  }
  if (finding.locator.area === 'version') {
    return translate(messages, locale, "validationfindingmessage.invalidVersionFormatUseMajorMinorPatchSuchAs");
  }
  if (finding.locator.area === 'entries') {
    return translate(messages, locale, "validationfindingmessage.thisEntryIsIncompleteCheckRequiredFieldsAndFormats");
  }
  if (finding.locator.area === 'assets') {
    return translate(messages, locale, "validationfindingmessage.thisImageInformationIsIncompleteSelectItAgainOr");
  }
  if (finding.locator.area === 'styles') {
    return translate(messages, locale, "validationfindingmessage.thisStyleFileDoesNotMeetPublicationRequirementsCheck");
  }
  if (finding.locator.area === 'readme') {
    return translate(messages, locale, "validationfindingmessage.readmeDoesNotMeetPublicationRequirementsCheckItsFormat");
  }
  if (finding.locator.area === 'relations') {
    return translate(messages, locale, "validationfindingmessage.theDependencyOrConflictDeclarationIsIncompleteCheckIts");
  }
  return translate(messages, locale, "validationfindingmessage.contentIsIncompleteCheckRequiredFieldsAndFormats");
}

/** Issue counts bucketed by editor section; sections without issues are absent. */
export function countIssuesBySection(
  issues: readonly Readonly<{ locator: ValidationLocatorV1 }>[],
): Readonly<Partial<Record<DraftEditorSection, number>>> {
  const counts: Partial<Record<DraftEditorSection, number>> = {};
  for (const issue of issues) {
    const section = editorSectionForLocator(issue.locator);
    counts[section] = (counts[section] ?? 0) + 1;
  }
  return counts;
}

/**
 * Coordinator section ids owned by one editor section. Workspaces register
 * list-level ids ('entries') plus per-document ids ('entry:<id>', 'style:<path>').
 */
const SECTION_DRAFT_ID_MATCHERS: Readonly<Record<DraftEditorSection, readonly string[]>> = {
  basic: ['basic'],
  entries: ['entries', 'entry:'],
  'opening-presets': ['opening-presets'],
  assets: ['assets', 'style-list', 'style:'],
  readme: ['readme'],
  relations: ['relations'],
  release: ['release'],
};

function sectionOwnsDraftId(section: DraftEditorSection, sectionId: string): boolean {
  return SECTION_DRAFT_ID_MATCHERS[section].some((matcher) => (
    matcher.endsWith(':')
      ? sectionId.startsWith(matcher)
      : sectionId === matcher
  ));
}

/** True while any coordinator section owned by the editor section is not clean. */
export function sectionHasUnsavedChanges(
  sections: Readonly<Record<string, DraftSectionSnapshot>>,
  section: DraftEditorSection,
): boolean {
  return Object.entries(sections).some(([sectionId, snapshot]) => (
    sectionOwnsDraftId(section, sectionId)
    && (snapshot.state !== 'clean' || snapshot.generation !== snapshot.savedGeneration)
  ));
}
