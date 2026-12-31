import { jsonPointerSegments } from '@daoyuan/schema/json-pointer';
import { DEFAULT_LOCALE, translate, type Locale } from '@daoyuan/i18n/core';
import { messages } from './messages';

import type { Route } from 'next';

import {
  authoringModeSection,
  workshopDraftEditorPath,
  type WorkshopAuthoringMode,
  type WorkshopDraftEditorSection,
} from '@daoyuan/editor/authoring/domain';
import type { ValidationLocatorV1 } from '@daoyuan/rules/findings';

export const authoringDashboardPath = '/workshop/dashboard' as Route;
export const createModPath = '/workshop/create' as Route;
export const createCharacterPath = '/workshop/create/character' as Route;
export const createDlcPath = '/workshop/create/dlc' as Route;

export type DraftEditorSection = WorkshopDraftEditorSection;

type EditorSectionGroupKey = 'content' | 'assets' | 'publish' | 'create';

export type DraftEditorSectionDescriptor = Readonly<{
  id: DraftEditorSection;
  label: string;
  group: EditorSectionGroupKey;
  /** Sections whose edits and findings are presented at this destination. */
  statusSections?: readonly DraftEditorSection[];
}>;

export type DraftEditorSectionGroup = Readonly<{
  key: EditorSectionGroupKey;
  label: string;
  sections: readonly DraftEditorSectionDescriptor[];
}>;

/** Canonical editor sections in sidebar order, grouped for navigation. */
export const EDITOR_SECTIONS: readonly DraftEditorSectionDescriptor[] = [
  { id: 'basic', label: translate(messages, DEFAULT_LOCALE, 'route.basic'), group: 'content' },
  { id: 'entries', label: translate(messages, DEFAULT_LOCALE, 'route.entries'), group: 'content' },
  { id: 'opening-presets', label: translate(messages, DEFAULT_LOCALE, 'route.opening-presets'), group: 'content' },
  { id: 'readme', label: translate(messages, DEFAULT_LOCALE, 'route.readme'), group: 'content' },
  { id: 'assets', label: translate(messages, DEFAULT_LOCALE, 'route.assets'), group: 'assets' },
  { id: 'relations', label: translate(messages, DEFAULT_LOCALE, 'route.relations'), group: 'publish' },
  { id: 'release', label: translate(messages, DEFAULT_LOCALE, 'route.release'), group: 'publish' },
];

export function getEditorSections(locale: Locale = DEFAULT_LOCALE): readonly DraftEditorSectionDescriptor[] {
  return EDITOR_SECTIONS.map((section) => ({
    ...section,
    label: translate(messages, locale, `route.${section.id}`),
  }));
}

/** Navigation groups for the sections a draft's authoring mode shows. */
export function getEditorSectionGroups(
  locale: Locale = DEFAULT_LOCALE,
  mode: WorkshopAuthoringMode = 'full',
  canManageRelations = false,
): readonly DraftEditorSectionGroup[] {
  const sections = getEditorSections(locale).filter(({ id }) => (
    authoringModeSection(mode, id, canManageRelations) === id
  ));
  if (mode === 'single_character') {
    return [{
      key: 'create',
      label: translate(messages, locale, 'group.create'),
      sections: sections.map((section) => (section.id === 'relations'
        ? { ...section, group: 'publish' }
        : section.id === 'basic'
        ? {
          ...section,
          label: translate(messages, locale, 'route.character'),
          group: 'create',
          statusSections: ['basic', 'entries', 'assets'],
        }
        : { ...section, group: 'create' })),
    }];
  }
  return (['content', 'assets', 'publish'] as const).map((key) => ({
    key,
    label: translate(messages, locale, `group.${key}`),
    sections: sections.filter(({ group }) => group === key),
  }));
}

export function draftEditorPath(draftId: string, section: DraftEditorSection): Route {
  return workshopDraftEditorPath(draftId, section) as Route;
}

/** Resolve the editor section owned by a draft pathname for every navigation surface. */
export function editorSectionFromPathname(pathname: string): DraftEditorSectionDescriptor {
  const routeSection = pathname.split('/').filter(Boolean).at(-1);
  return EDITOR_SECTIONS.find(({ id }) => id === routeSection) ?? EDITOR_SECTIONS[0]!;
}

function locatorSection(locator: ValidationLocatorV1): DraftEditorSection {
  if (locator.area === 'version') return 'basic';
  if (locator.area !== 'package') return locator.area === 'styles' ? 'assets' : locator.area;
  const [root, orderedCollection] = jsonPointerSegments(locator.pointer);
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
    const [root, targetId] = jsonPointerSegments(locator.pointer);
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
