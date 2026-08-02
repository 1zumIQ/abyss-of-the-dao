import { extractDaoYuanCoreVersion } from '@daoyuan/catalog/versioning/core-version';

export type CardNameVersionFailureReason =
  | 'missing_marker'
  | 'missing_version'
  | 'invalid_version'
  | 'unsupported_version';

export type CardNameVersionResult =
  | {
      success: true;
      coreVersion: string;
    }
  | {
      success: false;
      reason: CardNameVersionFailureReason;
    };

export type SupportedCoreVersions =
  | ReadonlySet<string>
  | ((coreVersion: string) => boolean);

function isSupportedCoreVersion(
  coreVersion: string,
  supportedCoreVersions: SupportedCoreVersions,
): boolean {
  return typeof supportedCoreVersions === 'function'
    ? supportedCoreVersions(coreVersion)
    : supportedCoreVersions.has(coreVersion);
}

/**
 * Resolves the exact supported core version encoded in a role card data.name.
 * The caller must provide the authoritative admission gate; this function does
 * not infer aliases, ranges, defaults, or fallback manifests.
 */
export function parseCardNameCoreVersion(
  cardName: string,
  supportedCoreVersions: SupportedCoreVersions,
): CardNameVersionResult {
  const extraction = extractDaoYuanCoreVersion(cardName);
  if (!extraction.success) return extraction;

  const { coreVersion } = extraction;

  if (!isSupportedCoreVersion(coreVersion, supportedCoreVersions)) {
    return { success: false, reason: 'unsupported_version' };
  }

  return { success: true, coreVersion };
}
