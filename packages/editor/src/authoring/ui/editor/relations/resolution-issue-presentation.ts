import { translateDiagnosticCode, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import type { ResolverIssue } from '@daoyuan/domain/resolution/contracts';

import { messages } from './messages';

export function declarationsText(declarations: readonly Readonly<{ declaredById: string; targetId: string; range: string }>[]): string {
  return declarations.map(({ declaredById, targetId, range }) => `${declaredById} → ${targetId} ${range}`).join(' · ');
}

/** Resolver prose remains diagnostic; only structured identities and ranges enter UI templates. */
export function presentResolutionIssue(issue: ResolverIssue, locale: Locale): string {
  let parameters: MessageParameters | undefined;
  switch (issue.code) {
    case 'CORE_VERSION_UNSUPPORTED':
      parameters = { coreVersion: issue.coreVersion };
      break;
    case 'REQUESTED_PACKAGE_UNAVAILABLE':
    case 'NO_COMPATIBLE_RELEASE':
    case 'PACKAGE_EXCLUDED':
      parameters = { packageId: issue.packageId };
      break;
    case 'PINNED_RELEASE_UNAVAILABLE':
    case 'RETAINED_RELEASE_UNAVAILABLE':
      parameters = { packageId: issue.packageId, version: issue.version };
      break;
    case 'RELEASE_INELIGIBLE':
      parameters = { packageId: issue.packageId, version: issue.version, components: issue.componentIds.join(' · ') };
      break;
    case 'DEPENDENCY_TARGET_UNAVAILABLE':
    case 'DEPENDENCY_RANGE_UNSATISFIED':
      parameters = { targetId: issue.declaration.targetId, range: issue.declaration.range,
        declaredById: issue.declaration.declaredById };
      break;
    case 'NODE_CONFLICT':
    case 'DEPENDENCY_CYCLE':
      parameters = { declarations: declarationsText(issue.declarations) };
      break;
    case 'CORE_UNREACHABLE':
      parameters = { nodeId: issue.nodeId };
      break;
  }
  return translateDiagnosticCode(messages, locale, issue.code, 'resolutionIssueUnknown', parameters);
}
