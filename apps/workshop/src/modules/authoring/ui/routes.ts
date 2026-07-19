import type { Route } from 'next';

import {
  workshopDraftEditorPath,
  type WorkshopDraftEditorSection,
} from '@/modules/authoring/domain';
import type { ValidationLocatorV1 } from '@/modules/content/domain';

export const authoringDashboardPath = '/workshop/dashboard' as Route;
export const createModPath = '/workshop/create' as Route;
export const createDlcPath = '/workshop/create/dlc' as Route;

export type DraftEditorSection = WorkshopDraftEditorSection;

export function draftEditorPath(draftId: string, section: DraftEditorSection): Route {
  return workshopDraftEditorPath(draftId, section) as Route;
}

function pointerSegments(pointer: string | undefined): readonly string[] {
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
  if (root === 'entries' || root === 'ordering') return 'entries';
  if (root === 'readme') return 'readme';
  return 'basic';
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
