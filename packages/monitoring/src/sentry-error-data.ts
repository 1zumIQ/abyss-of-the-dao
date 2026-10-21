import { extraErrorDataIntegration, isError, type Integration } from '@sentry/core';

import { SENTRY_NORMALIZE_DEPTH } from '@daoyuan/monitoring/sentry';

/** Match LinkedErrors' default: at most five causes beyond the reported error. */
const MAX_LINKED_CAUSES = 5;

/** ExtraErrorData extracts properties from only the root and its direct cause. */
export function linkedErrorDataIntegration(): Integration {
  const root = extraErrorDataIntegration({ depth: SENTRY_NORMALIZE_DEPTH });
  const causeData = extraErrorDataIntegration({ depth: SENTRY_NORMALIZE_DEPTH, captureErrorCause: false });
  return {
    ...root,
    async processEvent(event, hint, client) {
      const enriched = await root.processEvent!(event, hint, client);
      if (enriched === null) return null;
      const seen = new Set<unknown>();
      const pending = [{ error: hint.originalException, depth: 0, branch: '' }];
      while (pending.length > 0 && seen.size <= MAX_LINKED_CAUSES) {
        const { error: current, depth, branch } = pending.shift()!;
        if (!isError(current) || seen.has(current)) continue;
        seen.add(current);
        // The root integration already owns the first two errors' properties.
        if (branch !== '' || depth >= 2) {
          const extracted = await causeData.processEvent!({}, { originalException: current }, client);
          for (const [name, data] of Object.entries(extracted?.contexts ?? {})) {
            if (data === undefined || Object.keys(data).length === 0) continue;
            const path = branch === '' ? `cause_${depth}`
              : depth === 0 ? branch : `${branch}_cause_${depth}`;
            enriched.contexts = { ...enriched.contexts, [`${path}_${name}`]: data };
          }
        }
        const cause: unknown = Object.getOwnPropertyDescriptor(current, 'cause')?.value;
        if (isError(cause) && !seen.has(cause)) {
          pending.push({ error: cause, depth: depth + 1, branch });
        }
        const children: unknown = Object.getOwnPropertyDescriptor(current, 'errors')?.value;
        if (Array.isArray(children)) {
          for (let index = 0; index < Math.min(children.length, MAX_LINKED_CAUSES); index += 1) {
            if (pending.length + seen.size > MAX_LINKED_CAUSES) break;
            const child: unknown = children[index];
            if (isError(child) && !seen.has(child)) {
              pending.push({ error: child, depth: 0,
                branch: `${branch || `cause_${depth}`}_errors_${index}` });
            }
          }
        }
      }
      return enriched;
    },
  };
}
