import 'server-only';

import {
  isWorkshopEntryResourceReference,
  workshopEntryResourceDiffContent,
  type WorkshopEntryResourceReference,
} from '@daoyuan/domain/entry-content/resource';

/**
 * What review shows of one submitted entry: inline content, or a Regex/script
 * reference's metadata and resource identity.
 */
export function reviewEntryContent(
  entry: Readonly<{ type: string }> & (Readonly<{ content: unknown }> | WorkshopEntryResourceReference),
): unknown {
  return isWorkshopEntryResourceReference(entry)
    ? workshopEntryResourceDiffContent(entry as WorkshopEntryResourceReference)
    : (entry as Readonly<{ content: unknown }>).content;
}
