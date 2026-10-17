import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from './messages';

import type { Route } from 'next';

import {
  workshopDraftEditorPath,
  type WorkshopDraftEditorSection,
} from '@/modules/authoring/domain';
import type { ValidationLocatorV1 } from '@/modules/content/domain';

export const authoringDashboardPath = '/workshop/dashboard' as Route;
export const createModPath = '/workshop/create' as Route;
export const createCharacterPath = '/workshop/create/character' as Route;
export const createDlcPath = '/workshop/create/dlc' as Route;

export type DraftEditorSection = WorkshopDraftEditorSection;

export type DraftEditorSectionDescriptor = Readonly<{
  id: DraftEditorSection;
  label: string;
  group: string;
  /** Sections whose edits and findings are presented at this destination. */
  statusSections?: readonly DraftEditorSection[];
}>;

/** Canonical editor sections in sidebar order, grouped for navigation. */
export const EDITOR_SECTIONS: readonly DraftEditorSectionDescriptor[] = [
  { id: 'basic', label: "Basic information", group: "Content" },
  { id: 'entries', label: "Content entries", group: "Content" },
  { id: 'opening-presets', label: "Opening presets", group: "Content" },
  { id: 'readme', label: 'README', group: "Content" },
  { id: 'assets', label: "Images and styles", group: "Assets" },
  { id: 'relations', label: "Dependencies and conflicts", group: "Publish" },
  { id: 'release', label: "Versions and submission", group: "Publish" },
];

export const EDITOR_SECTION_GROUPS: readonly Readonly<{
  label: string;
  sections: readonly DraftEditorSectionDescriptor[];
}>[] = ["Content", "Assets", "Publish"].map((label) => ({
  label,
  sections: EDITOR_SECTIONS.filter((section) => section.group === label),
}));

export const CHARACTER_EDITOR_SECTION_GROUPS: typeof EDITOR_SECTION_GROUPS = [
  { label: "Create", sections: [
    { id: 'basic', label: "Character content", group: "Create", statusSections: ['basic', 'entries', 'assets'] },
    { id: 'release', label: "Versions and submission", group: "Create" },
  ] },
];

export function getEditorSections(locale: Locale = DEFAULT_LOCALE): readonly DraftEditorSectionDescriptor[] {
  return EDITOR_SECTIONS.map((section) => ({
    ...section,
    label: translate(messages, locale, `route.${section.id}`),
    group: translate(messages, locale, section.group === 'Content' ? 'group.content' : section.group === 'Assets' ? 'group.assets' : 'group.publish'),
  }));
}

export function getEditorSectionGroups(locale: Locale = DEFAULT_LOCALE, mode: 'full' | 'single_character' = 'full'): typeof EDITOR_SECTION_GROUPS {
  if (mode === 'single_character') {
    const group = translate(messages, locale, 'group.create');
    return [{ label: group, sections: CHARACTER_EDITOR_SECTION_GROUPS[0]!.sections.map((section) => ({
      ...section,
      label: translate(messages, locale, section.id === 'basic' ? 'route.character' : `route.${section.id}`),
      group,
    })) }];
  }
  const sections = getEditorSections(locale);
  return ['group.content', 'group.assets', 'group.publish'].map((key) => {
    const label = translate(messages, locale, key as 'group.content' | 'group.assets' | 'group.publish');
    return { label, sections: sections.filter((section) => section.group === label) };
  });
}

export function draftEditorPath(draftId: string, section: DraftEditorSection): Route {
  return workshopDraftEditorPath(draftId, section) as Route;
}

/** Resolve the editor section owned by a draft pathname for every navigation surface. */
export function editorSectionFromPathname(pathname: string): DraftEditorSectionDescriptor {
  const routeSection = pathname.split('/').filter(Boolean).at(-1);
  return EDITOR_SECTIONS.find(({ id }) => id === routeSection) ?? EDITOR_SECTIONS[0]!;
}

/** Decodes RFC 6901 pointer segments; an absent pointer has no segments. */
export function pointerSegments(pointer: string | undefined): readonly string[] {
  if (!pointer) return [];
  return pointer.slice(1).split('/').map((segment) => (
    segment.replaceAll('~1', '/').replaceAll('~0', '~')
  ));
}

function locatorSection(locator: ValidationLocatorV1): DraftEditorSection {
  if (locator.area === 'version') return 'basic';
  if (locator.area !== 'package') return locator.area === 'styles' ? 'assets' : locator.area;
  const [root, orderedCollection] = pointerSegments(locator.pointer);
  if (root === 'dependencies' || root === 'conflicts') return 'relations';
  if (root === 'assets' || (root === 'ordering' && orderedCollection === 'styleOrder')) {
    return 'assets';
  }
  if (root === 'openingPresets' || (root === 'ordering' && orderedCollection === 'openingPresetOrder')) {
    return 'opening-presets';
  }
  if (root === 'entries' || root === 'ordering') return 'entries';
  if (root === 'readme') return 'readme';
  return 'basic';
}

/** Owning editor section for one validation locator (issue bucketing + deep links). */
export function editorSectionForLocator(locator: ValidationLocatorV1): DraftEditorSection {
  return locatorSection(locator);
}

export function validationLocatorPath(draftId: string, locator: ValidationLocatorV1): Route {
  const section = locatorSection(locator);
  const search = new URLSearchParams();
  if (locator.target.kind === 'entry') search.set('entry', locator.target.entryId);
  if (locator.target.kind === 'asset') search.set('asset', locator.target.assetId);
  if (locator.target.kind === 'relation') {
    search.set('relation', locator.target.relation);
    search.set('target', locator.target.targetId);
  }
  if (locator.area === 'package') {
    const [root, targetId] = pointerSegments(locator.pointer);
    if ((root === 'dependencies' || root === 'conflicts') && targetId) {
      search.set('relation', root === 'dependencies' ? 'dependency' : 'conflict');
      search.set('target', targetId);
    }
    if (root === 'openingPresets' && targetId) search.set('preset', targetId);
  }
  if (locator.area === 'styles') search.set('style', locator.target.path);
  if ('pointer' in locator && locator.pointer) search.set('focus', locator.pointer);
  if ('textRange' in locator && locator.textRange) {
    search.set('line', String(locator.textRange.start.line));
    search.set('column', String(locator.textRange.start.column));
  } else if (locator.area === 'readme' || locator.area === 'styles') {
    search.set('line', '1');
    search.set('column', '1');
  }
  const suffix = search.size > 0 ? `?${search.toString()}` : '';
  return `${draftEditorPath(draftId, section)}${suffix}` as Route;
}
