import type { ValidationFindingV1, ValidationLocatorV1 } from '@/modules/content/domain';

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
  if (root === 'openingPresets') return targetId ? `开局预设 · ${targetId}` : '开局预设';
  if (root === 'dependencies' || root === 'conflicts') {
    const relationLabel = root === 'dependencies' ? '依赖' : '冲突';
    return targetId ? `${relationLabel} · ${targetId}` : `依赖与冲突 · ${relationLabel}`;
  }
  return '基本信息';
}

/**
 * Schema validators keep their original diagnostic message in the report, but
 * those implementation details are not useful in the editor. Present stable,
 * task-oriented copy from the finding code and locator instead, including for
 * reports that were persisted before this UI existed.
 */
export function validationFindingMessage(finding: ValidationFindingV1): string {
  if (finding.code !== 'submission_schema_invalid') return finding.message;

  const [field] = pointerSegments(locatorPointer(finding.locator));
  if (finding.locator.area === 'package') {
    if (field === 'displayName') return '请填写作品名称，并确认长度符合要求。';
    if (field === 'summary') return '请填写作品简介，并确认长度符合要求。';
    if (field === 'slug') return 'ID格式不正确，请使用小写字母、数字和下划线。';
    if (field === 'openingPresets') return '开局预设不完整，请检查必填字段、重复名称和内容长度。';
    return '基本信息不完整，请检查必填项和格式。';
  }
  if (finding.locator.area === 'version') {
    return '版本号格式不正确，请使用“主.次.修”格式，例如 1.2.0。';
  }
  if (finding.locator.area === 'entries') {
    return '这个条目的内容不完整，请检查必填项和格式。';
  }
  if (finding.locator.area === 'assets') {
    return '这张图片的信息不完整，请重新选择或补充。';
  }
  if (finding.locator.area === 'styles') {
    return '这个样式文件不符合发布要求，请检查内容。';
  }
  if (finding.locator.area === 'readme') {
    return 'README 内容不符合发布要求，请检查格式。';
  }
  if (finding.locator.area === 'relations') {
    return '依赖或冲突声明不完整，请检查目标和版本范围。';
  }
  return '内容不完整，请检查必填项和格式。';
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
