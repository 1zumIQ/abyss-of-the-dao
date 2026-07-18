import semver from 'semver';

const DAOYUAN_MARKER = '道渊';
const COMPLETE_CORE_VERSION_PATTERN = /^\d+\.\d+(?:\.\d+)?$/;

/**
 * Finds a dotted numeric token or an explicitly v-prefixed numeric token.
 * The broad token alphabet makes the first malformed candidate authoritative:
 * prerelease, build, and four-part versions must fail instead of being skipped.
 */
const VERSION_TOKEN_PATTERN = /(?:^|[^0-9A-Za-z])(?:(v)\s*)?(\d[0-9A-Za-z._+.-]*)/gi;

export type DaoYuanCoreVersionExtractionFailureReason =
  | 'missing_marker'
  | 'missing_version'
  | 'invalid_version';

export type DaoYuanCoreVersionExtractionResult =
  | {
      success: true;
      coreVersion: string;
    }
  | {
      success: false;
      reason: DaoYuanCoreVersionExtractionFailureReason;
    };

function findFirstVersionToken(value: string): string | null {
  for (const match of value.matchAll(VERSION_TOKEN_PATTERN)) {
    const hasVersionPrefix = match[1] !== undefined;
    const token = match[2];

    if (token !== undefined && (hasVersionPrefix || token.includes('.'))) {
      return token;
    }
  }

  return null;
}

/**
 * Extracts a canonical release SemVer from a DaoYuan role-card data.name.
 * This pure parser does not admit versions against Registry publication policy.
 */
export function extractDaoYuanCoreVersion(
  cardName: string,
): DaoYuanCoreVersionExtractionResult {
  const markerIndex = cardName.indexOf(DAOYUAN_MARKER);
  if (markerIndex === -1) {
    return { success: false, reason: 'missing_marker' };
  }

  const candidate = findFirstVersionToken(
    cardName.slice(markerIndex + DAOYUAN_MARKER.length),
  );
  if (candidate === null) {
    return { success: false, reason: 'missing_version' };
  }

  if (!COMPLETE_CORE_VERSION_PATTERN.test(candidate)) {
    return { success: false, reason: 'invalid_version' };
  }

  const normalizedCandidate = candidate.split('.').length === 2
    ? `${candidate}.0`
    : candidate;
  const coreVersion = semver.valid(normalizedCandidate);

  return coreVersion === null
    ? { success: false, reason: 'invalid_version' }
    : { success: true, coreVersion };
}
