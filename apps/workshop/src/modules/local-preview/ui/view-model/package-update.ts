import parse from 'semver/functions/parse';

/** An update is offered only while the plan still retains the installed release. */
export function availablePackageUpdateVersion({
  actualVersion,
  proposedVersion,
  latestAvailableVersion,
}: Readonly<{
  actualVersion: string | null;
  proposedVersion: string | null;
  latestAvailableVersion: string | null;
}>): string | null {
  if (actualVersion === null || proposedVersion !== actualVersion) return null;
  const installed = parse(actualVersion);
  const latest = parse(latestAvailableVersion);
  return installed !== null && latest !== null && latest.compare(installed) > 0
    ? latestAvailableVersion
    : null;
}
