import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import type { RegexEntryV1, WorldbookEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { prepareWorkshopDymodTavernProjection, tavernInstallabilityFindings } from '@daoyuan/rules/tavern-projection';

import type { AuthoringEntryFinding, RulesDraftEntry } from './behavior';

export function characterContentFindings(worldbook: RulesDraftEntry<'character'>['content']['worldbook']): AuthoringEntryFinding[] {
  if (!worldbook.enabled) return [];
  const findings: AuthoringEntryFinding[] = [];
  if (
    !worldbook.constant
    && !worldbook.extensions.vectorized
    && !worldbook.keys.some((key) => key.trim().length > 0)
  ) {
    findings.push({
      code: 'character_keyword_trigger_requires_primary_keyword',
      message: 'Enabled keyword-triggered Characters require at least one primary keyword.',
      path: ['content', 'worldbook', 'keys'],
    });
  }
  if (worldbook.content.trim().length === 0) {
    findings.push({
      code: 'character_body_required',
      message: 'Enabled Characters require non-whitespace body content.',
      path: ['content', 'worldbook', 'content'],
    });
  }
  return findings;
}

/** Only a structurally valid body reaches the Tavern projection, from either an addition or a patch. */
export function entryTavernProjections(kind: WorkshopEntryKind, body: unknown) {
  if (kind === 'script') return [];
  if (kind === 'regex') return [{
    input: prepareWorkshopDymodTavernProjection({ kind, content: body as RegexEntryV1 }),
    scope: ['content'],
  }];
  return [{
    input: prepareWorkshopDymodTavernProjection({ kind, content: (body as { worldbook: WorldbookEntryV1 }).worldbook }),
    scope: ['content', 'worldbook'],
  }];
}

export function effectiveContentFindings(kind: WorkshopEntryKind, body: unknown): AuthoringEntryFinding[] {
  const findings = kind === 'character'
    ? characterContentFindings((body as { worldbook: WorldbookEntryV1 }).worldbook)
    : [];
  for (const { input, scope } of entryTavernProjections(kind, body)) {
    for (const finding of tavernInstallabilityFindings(input)) {
      findings.push({ ...finding, path: [...scope, ...finding.path] });
    }
  }
  return findings;
}
