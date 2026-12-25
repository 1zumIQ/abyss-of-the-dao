import type { WorkshopDraftAddedEntry } from '@daoyuan/domain/entry-content';
import { requireNativeWorkshopEntry } from '@daoyuan/domain/entry-content/facts';

import type { AuthoringEntryFinding } from './behavior';
import { analyzeTavernHelperScriptCode } from './script-code';

/**
 * The diagnostics of a script entry's inline module; these do not block
 * publication. Kept out of the kind registry, which the browser loads without
 * this parser.
 */
export function scriptCodeFindings(entry: WorkshopDraftAddedEntry): readonly AuthoringEntryFinding[] {
  if (entry.type !== 'script') return [];
  return analyzeTavernHelperScriptCode(
    requireNativeWorkshopEntry(entry, 'Script code analysis').content.content,
  ).map((finding) => ({
    code: finding.code,
    message: finding.message,
    path: ['content', 'content'],
    textRange: finding.textRange,
  }));
}
