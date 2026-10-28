import type { ConsumerReleaseEntrySourcePageV1 } from './behavior';

/** Complete single-page source JSON, or undefined when the source is paginated or malformed. */
export function parseCompleteSource(detail: ConsumerReleaseEntrySourcePageV1): unknown {
  if (detail.page.offset !== 0 || detail.page.nextOffset !== null) return undefined;
  try {
    return JSON.parse(detail.page.source);
  } catch {
    return undefined;
  }
}
