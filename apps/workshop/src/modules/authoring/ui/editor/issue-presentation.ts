import type { ValidationLocatorV1 } from '@/modules/content/domain';

import { editorSectionForLocator, type DraftEditorSection } from '../routes';
import type { DraftSectionSnapshot } from '../state/draft-mutation-coordinator';

function locatorPointer(locator: ValidationLocatorV1): string | undefined {
  return 'pointer' in locator ? locator.pointer : undefined;
}

function pointerSegments(pointer: string | undefined): readonly string[] {
  if (!pointer) return [];
  return pointer.slice(1).split('/').map((segment) => (
    segment.replaceAll('~1', '/').replaceAll('~0', '~')
  ));
}

/** Short human label for one issue's deep link, e.g. 「条目 · xxx」「样式文件 · path」。 */
export function locatorLinkLabel(locator: ValidationLocatorV1): string {
  const { target } = locator;
  if (target.kind === 'entry') return `条目 · ${target.entryId}`;
  if (target.kind === 'asset') return `图片 · ${target.assetId}`;
  if (target.kind === 'relation') {
    return `${target.relation === 'dependency' ? '依赖' : '冲突'} · ${target.targetId}`;
  }
  if (target.kind === 'file') {
    return locator.area === 'styles' ? `样式文件 · ${target.path}` : `文档 · ${target.path}`;
  }
  if (locator.area === 'version') return '基本信息 · 版本号';
  const [root, targetId] = pointerSegments(locatorPointer(locator));
  if ((root === 'dependencies' || root === 'conflicts') && targetId) {
    return `${root === 'dependencies' ? '依赖' : '冲突'} · ${targetId}`;
  }
  return '基本信息';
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
