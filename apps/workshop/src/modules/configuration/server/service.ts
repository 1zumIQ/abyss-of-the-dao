import 'server-only';

import semver from 'semver';
import { v7 as uuidV7 } from 'uuid';

import {
  applyConfigurationUpgradeCommandCodec,
  configurationResolvedClosureCodec,
  configurationRootIntentCodec,
  configurationUpgradePlanDataSchemaV1,
  configurationUpgradePlanResultSchemaV1,
  createConfigurationUpgradeGraphDiff,
  createConfigurationCommandCodec,
  DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
  decodeWorkshopConfigurationListCursor,
  deleteConfigurationCommandCodec,
  encodeWorkshopConfigurationListCursor,
  MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
  patchConfigurationCommandCodec,
  planConfigurationUpgradeCommandCodec,
  workshopConfigurationDetailSchemaV1,
  workshopConfigurationBootstrapSchemaV1,
  workshopConfigurationListDataSchemaV1,
  workshopConfigurationListQueryCodec,
  workshopConfigurationQuotaSchemaV1,
  workshopConfigurationDeletionResultSchemaV1,
  workshopConfigurationIdSchema,
  workshopConfigurationReadModelSchemaV1,
  workshopConfigurationSummarySchemaV1,
  WorkshopConfigurationError,
  type ApplyConfigurationUpgradeCommandV1,
  type ConfigurationResolvedClosureDataV1,
  type ConfigurationRootIntentDataV1,
  type ConfigurationUpgradePlanDataV1,
  type ConfigurationUpgradePlanResultV1,
  type CreateConfigurationCommandV1,
  type DeleteConfigurationCommandV1,
  type PatchConfigurationCommandV1,
  type PlanConfigurationUpgradeCommandV1,
  type WorkshopConfigurationDetailV1,
  type WorkshopConfigurationBootstrapV1,
  type WorkshopConfigurationDeletionResultV1,
  type WorkshopConfigurationListDataV1,
  type WorkshopConfigurationListQueryV1,
  type WorkshopConfigurationReadModelV1,
  type WorkshopConfigurationSummaryV1,
} from '@/modules/configuration/domain';
import { WorkshopIdentityError, type WorkshopActor } from '@/modules/identity/domain';
import {
  resolveWorkshopConfiguration,
  parseCardNameCoreVersion,
  resolverRequestDataSchemaV1,
  selectableCardComponentIdSchemaV1,
  type ResolverRequestDataV1,
  type ResolvedResponseDataV1,
  type TrustedCatalogSnapshotDataV1,
} from '@/modules/resolution/domain';

import type {
  WorkshopConfigurationReplacement,
  WorkshopConfigurationRepository,
  WorkshopConfigurationStoredRecord,
  WorkshopConfigurationSummaryRecord,
} from './repository';
import type { WorkshopConfigurationPresentationPort } from './presentation';
import { assertWorkshopConfigurationBrowserResponseSize } from './browser-response';
import {
  decodeConfigurationClosure,
  decodeConfigurationRootIntent,
  encodeConfigurationClosure,
  encodeConfigurationRootIntent,
  encodeConfigurationUpgradePlan,
  hashWorkshopTrustedCatalog,
} from './storage';

type WorkshopConfigurationIdGenerator = () => string;

export type WorkshopConfigurationCatalogPort<Transaction> = Readonly<{
  readCurrent: (transaction: Transaction) => Promise<TrustedCatalogSnapshotDataV1>;
}>;

export type WorkshopConfigurationService<Transaction> = Readonly<{
  list: (
    actor: WorkshopActor,
    transaction: Transaction,
    query?: WorkshopConfigurationListQueryV1 | unknown,
  ) => Promise<WorkshopConfigurationListDataV1>;
  get: (
    actor: WorkshopActor,
    transaction: Transaction,
    configurationId: string,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  bootstrap: (
    transaction: Transaction,
    command: CreateConfigurationCommandV1 | unknown,
  ) => Promise<WorkshopConfigurationBootstrapV1>;
  create: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: CreateConfigurationCommandV1 | unknown,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  patch: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: PatchConfigurationCommandV1 | unknown,
  ) => Promise<WorkshopConfigurationReadModelV1>;
  delete: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: DeleteConfigurationCommandV1 | unknown,
  ) => Promise<WorkshopConfigurationDeletionResultV1>;
  planUpgrade: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: PlanConfigurationUpgradeCommandV1 | unknown,
  ) => Promise<ConfigurationUpgradePlanResultV1>;
  applyUpgrade: (
    actor: WorkshopActor,
    transaction: Transaction,
    command: ApplyConfigurationUpgradeCommandV1 | unknown,
  ) => Promise<WorkshopConfigurationReadModelV1>;
}>;

type DecodedStoredConfiguration = Readonly<{
  record: WorkshopConfigurationStoredRecord;
  rootIntent: ConfigurationRootIntentDataV1;
  closure: ConfigurationResolvedClosureDataV1;
}>;

function compareBinary(left: string, right: string): number {
  return left < right ? -1 : left > right ? 1 : 0;
}

function assertMutationAllowed(actor: WorkshopActor): void {
  if (actor.status === 'banned') {
    throw new WorkshopIdentityError(
      'PROFILE_BANNED',
      'Banned profiles cannot access Workshop configurations',
    );
  }
}

function summary(
  record: WorkshopConfigurationStoredRecord | WorkshopConfigurationSummaryRecord,
): WorkshopConfigurationSummaryV1 {
  return workshopConfigurationSummarySchemaV1.parse({
    configurationId: record.configurationId,
    revision: record.revision,
    coreVersion: record.coreVersion,
    cardManifestHash: record.cardManifestHash,
    enabledComponentCount: record.enabledComponentCount,
    activePackageCount: record.activePackageCount,
    createdAt: record.createdAt.toISOString(),
    updatedAt: record.updatedAt.toISOString(),
  });
}

function quotaProjection(input: Readonly<{
  activeConfigurationCount: number;
  persistedEnvelopeBytes: number;
}>) {
  return workshopConfigurationQuotaSchemaV1.parse({
    ...input,
    maxActiveConfigurations: MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE,
    maxPersistedEnvelopeBytes: MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
    exceeded: input.activeConfigurationCount > MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE
      || input.persistedEnvelopeBytes
        > MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES,
  });
}

function assertWithinQuota(input: Readonly<{
  activeConfigurationCount: number;
  persistedEnvelopeBytes: number;
}>): void {
  // Configuration mutations run inside identity.withMutationActor, which holds
  // the active profile row lock. The aggregate read and following CAS/insert/
  // delete are therefore serialized per owner without a second quota ledger.
  if (
    input.activeConfigurationCount > MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE
    || input.persistedEnvelopeBytes
      > MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES
  ) {
    throw new WorkshopConfigurationError(
      'CONFIGURATION_QUOTA_EXCEEDED',
      'The Workshop configuration profile quota would be exceeded',
    );
  }
}

function persistedEnvelopeBytes(value: Readonly<{
  rootIntentBytes: number;
  closureBytes: number;
}>): number {
  return value.rootIntentBytes + value.closureBytes;
}

function decode(record: WorkshopConfigurationStoredRecord): DecodedStoredConfiguration {
  const rootIntent = decodeConfigurationRootIntent(
    record.rootIntentEnvelope,
    record.rootIntentHash,
    record.rootIntentBytes,
  );
  const closure = decodeConfigurationClosure(
    record.lastValidClosureEnvelope,
    record.closureHash,
    record.closureBytes,
  );
  if (
    closure.data.core.version !== record.coreVersion
    || closure.data.core.cardManifestHash !== record.cardManifestHash
    || closure.data.components.filter(({ enabled }) => enabled).length
      !== record.enabledComponentCount
    || closure.data.packages.length !== record.activePackageCount
  ) {
    throw new WorkshopConfigurationError(
      'CONFIGURATION_DATA_INVALID',
      'The stored Workshop configuration projection is inconsistent',
    );
  }
  return Object.freeze({
    record,
    rootIntent: rootIntent.data,
    closure: closure.data,
  });
}

function detail(decoded: DecodedStoredConfiguration): WorkshopConfigurationDetailV1 {
  const { record } = decoded;
  return workshopConfigurationDetailSchemaV1.parse({
    ...summary(record),
    rootIntent: configurationRootIntentCodec.encode(decoded.rootIntent),
    rootIntentHash: record.rootIntentHash,
    rootIntentBytes: record.rootIntentBytes,
    lastValidClosure: configurationResolvedClosureCodec.encode(decoded.closure),
    closureHash: record.closureHash,
    closureBytes: record.closureBytes,
    catalogHash: record.catalogHash,
  });
}

function notFound(): WorkshopConfigurationError {
  return new WorkshopConfigurationError(
    'CONFIGURATION_NOT_FOUND',
    'The requested Workshop configuration does not exist',
  );
}

function revisionConflict(currentRevision?: number): WorkshopConfigurationError {
  return new WorkshopConfigurationError(
    'CONFIGURATION_REVISION_CONFLICT',
    currentRevision === undefined
      ? 'The Workshop configuration revision changed concurrently'
      : `The Workshop configuration revision is ${currentRevision}`,
    [],
    { currentRevision },
  );
}

function assertMutableRevision(revision: number): void {
  if (revision >= Number.MAX_SAFE_INTEGER) {
    throw new WorkshopConfigurationError(
      'CONFIGURATION_REVISION_EXHAUSTED',
      'The Workshop configuration revision can no longer be incremented',
      [],
      { currentRevision: revision },
    );
  }
}

function resolveOrThrow(
  request: ResolverRequestDataV1,
  catalog: TrustedCatalogSnapshotDataV1,
): ResolvedResponseDataV1 {
  const result = resolveWorkshopConfiguration(request, catalog);
  if (result.status === 'failed') {
    throw new WorkshopConfigurationError(
      'CONFIGURATION_RESOLUTION_FAILED',
      'The requested Workshop configuration cannot be resolved',
      result.issues,
    );
  }
  return result;
}

function packagePin(workshopPackage: Readonly<{
  version: string;
  artifactSha256: string;
}>) {
  return Object.freeze({
    kind: 'pin' as const,
    version: workshopPackage.version,
    artifactSha256: workshopPackage.artifactSha256,
  });
}

function entriesForOwner(
  closure: ResolvedResponseDataV1,
  ownerId: string,
) {
  return closure.entryStates
    .filter(({ owner }) => owner.id === ownerId)
    .map(({ entryId, enabled }) => ({ entryId, enabled }))
    .sort((left, right) => compareBinary(left.entryId, right.entryId));
}

function preservePolicy(
  closure: ResolvedResponseDataV1 | undefined,
  ownerId: string,
) {
  if (!closure) return null;
  const component = closure.components.find(({ id, enabled }) => id === ownerId && enabled);
  if (component) {
    return {
      kind: 'preserve-current' as const,
      source: {
        kind: 'component' as const,
        coreVersion: closure.core.version,
        cardManifestHash: closure.core.cardManifestHash,
      },
      entries: entriesForOwner(closure, ownerId),
    };
  }
  const workshopPackage = closure.packages.find(({ id }) => id === ownerId);
  if (!workshopPackage) return null;
  return {
    kind: 'preserve-current' as const,
    source: {
      kind: 'package' as const,
      version: workshopPackage.version,
      artifactSha256: workshopPackage.artifactSha256,
    },
    entries: entriesForOwner(closure, ownerId),
  };
}

function currentPackage(
  current: ResolvedResponseDataV1 | undefined,
  packageId: string,
) {
  return current?.packages.find(({ id }) => id === packageId)
    ?? current?.disabledPackages.find(({ id }) => id === packageId);
}

function provisionalRequest(input: ResolverRequestDataV1, options: Readonly<{
  current?: ResolvedResponseDataV1;
  upgradeTargets?: ReadonlySet<string>;
}>): ResolverRequestDataV1 {
  const rootIds = new Set(input.packages.map(({ id }) => id));
  const disabledIds = new Set(input.disabledPackages.map(({ id }) => id));
  const inputPolicies = new Map(input.entryPolicies.map(({ ownerId, policy }) => (
    [ownerId, policy]
  )));
  const selection = (packageId: string) => {
    if (options.upgradeTargets?.has(packageId)) return { kind: 'solve' as const };
    const existing = currentPackage(options.current, packageId);
    return existing ? packagePin(existing) : { kind: 'solve' as const };
  };

  const packages = input.packages.map(({ id }) => ({
    id,
    selection: selection(id),
  }));
  const candidates = new Map(input.candidateSelections
    .filter(({ id }) => !disabledIds.has(id))
    .map(({ id }) => [id, selection(id)] as const));
  for (const workshopPackage of options.current?.packages ?? []) {
    if (!rootIds.has(workshopPackage.id) && !disabledIds.has(workshopPackage.id)) {
      candidates.set(
        workshopPackage.id,
        options.upgradeTargets?.has(workshopPackage.id)
          ? { kind: 'solve' }
          : packagePin(workshopPackage),
      );
    }
  }

  const policies = [
    ...input.enabledComponentIds,
    ...input.packages.map(({ id }) => id),
  ].sort(compareBinary).map((ownerId) => {
    const previous = preservePolicy(options.current, ownerId);
    const explicitlyRequested = inputPolicies.get(ownerId);
    const isUpgradeTarget = options.upgradeTargets?.has(ownerId) ?? false;
    return {
      ownerId,
      policy: previous && !isUpgradeTarget
        ? explicitlyRequested?.kind === 'preserve-current'
          || explicitlyRequested?.kind === 'reset-to-defaults'
          ? explicitlyRequested
          : previous
        : { kind: 'reset-to-defaults' as const },
    };
  });

  return resolverRequestDataSchemaV1.parse({
    ...input,
    packages: packages.sort((left, right) => compareBinary(left.id, right.id)),
    candidateSelections: [...candidates].map(([id, candidateSelection]) => ({
      id,
      selection: candidateSelection,
    })).sort((left, right) => compareBinary(left.id, right.id)),
    disabledPackages: input.disabledPackages.flatMap((disabledPackage) => {
      const existing = currentPackage(options.current, disabledPackage.id);
      return existing ? [{
        id: disabledPackage.id,
        version: existing.version,
        artifactSha256: existing.artifactSha256,
      }] : [];
    }).sort((left, right) => compareBinary(left.id, right.id)),
    entryPolicies: policies,
  });
}

function createBaselineRootIntent(
  cardDataName: string,
  catalog: TrustedCatalogSnapshotDataV1,
): ResolverRequestDataV1 {
  const parsed = parseCardNameCoreVersion(
    cardDataName,
    new Set(catalog.cardManifests.map(({ coreVersion }) => coreVersion)),
  );
  if (!parsed.success) {
    return {
      cardDataName,
      enabledComponentIds: [],
      disabledComponentIds: [],
      packages: [],
      candidateSelections: [],
      disabledPackages: [],
      entryPolicies: [],
    };
  }
  const manifest = catalog.cardManifests.find(
    ({ coreVersion }) => coreVersion === parsed.coreVersion,
  );
  if (!manifest) throw new TypeError('Recognized CardManifest is unavailable');
  const optionalComponents = manifest.components
    .filter(({ id }) => id !== 'daoyuan.core')
    .map((component) => ({
      ...component,
      id: selectableCardComponentIdSchemaV1.parse(component.id),
    }));
  const enabledComponentIds = optionalComponents
    .filter(({ required, entries }) => (
      required || entries.some(({ defaultEnabled }) => defaultEnabled)
    ))
    .map(({ id }) => id)
    .sort(compareBinary);
  const enabled = new Set(enabledComponentIds);
  return resolverRequestDataSchemaV1.parse({
    cardDataName,
    enabledComponentIds,
    disabledComponentIds: optionalComponents
      .filter(({ id, required }) => !required && !enabled.has(id))
      .map(({ id }) => id)
      .sort(compareBinary),
    packages: [],
    candidateSelections: [],
    disabledPackages: [],
    entryPolicies: enabledComponentIds.map((ownerId) => ({
      ownerId,
      policy: { kind: 'reset-to-defaults' },
    })),
  });
}

function canonicalResolvedRequest(input: ResolverRequestDataV1, options: Readonly<{
  resolved: ResolvedResponseDataV1;
  current?: ResolvedResponseDataV1;
  upgrade: boolean;
}>): ResolverRequestDataV1 {
  const rootIds = new Set(input.packages.map(({ id }) => id));
  const suppliedPolicies = new Map(input.entryPolicies.map(({ ownerId, policy }) => (
    [ownerId, policy]
  )));
  const activePackageById = new Map(options.resolved.packages.map((value) => [value.id, value]));

  const policyFor = (ownerId: string) => {
    const previous = preservePolicy(options.current ?? options.resolved, ownerId);
    const selectedPackage = activePackageById.get(ownerId);
    const oldPackage = options.current?.packages.find(({ id }) => id === ownerId);
    if (
      options.upgrade
      && selectedPackage
      && oldPackage
      && (
        selectedPackage.version !== oldPackage.version
        || selectedPackage.artifactSha256 !== oldPackage.artifactSha256
      )
    ) {
      if (!semver.gt(selectedPackage.version, oldPackage.version)) {
        throw new WorkshopConfigurationError(
          'UPGRADE_TARGET_INVALID',
          `Upgrade would not move ${ownerId} to a newer release`,
        );
      }
      return {
        kind: 'migrate-package-release' as const,
        fromVersion: oldPackage.version,
        fromArtifactSha256: oldPackage.artifactSha256,
        entries: entriesForOwner(options.current!, ownerId),
      };
    }
    if (previous) {
      if (!options.upgrade) {
        const supplied = suppliedPolicies.get(ownerId);
        if (
          supplied?.kind === 'preserve-current'
          || supplied?.kind === 'reset-to-defaults'
        ) return supplied;
      }
      return previous;
    }
    return { kind: 'reset-to-defaults' as const };
  };

  const selectedOwners = [
    ...options.resolved.components.filter(({ enabled }) => enabled).map(({ id }) => id),
    ...options.resolved.packages.map(({ id }) => id),
  ].sort(compareBinary);

  return {
    cardDataName: input.cardDataName,
    enabledComponentIds: [...input.enabledComponentIds].sort(compareBinary),
    disabledComponentIds: [...input.disabledComponentIds].sort(compareBinary),
    packages: [...rootIds].map((id) => {
      const workshopPackage = activePackageById.get(id);
      if (!workshopPackage) {
        throw new WorkshopConfigurationError(
          'CONFIGURATION_DATA_INVALID',
          `Resolved graph is missing requested root package ${id}`,
        );
      }
      return { id: workshopPackage.id, selection: packagePin(workshopPackage) };
    }).sort((left, right) => compareBinary(left.id, right.id)),
    candidateSelections: options.resolved.packages
      .filter(({ id }) => !rootIds.has(id))
      .map((workshopPackage) => ({
        id: workshopPackage.id,
        selection: packagePin(workshopPackage),
      })),
    disabledPackages: options.resolved.disabledPackages.map((workshopPackage) => ({
      id: workshopPackage.id,
      version: workshopPackage.version,
      artifactSha256: workshopPackage.artifactSha256,
    })),
    entryPolicies: selectedOwners.map((ownerId) => ({
      ownerId,
      policy: policyFor(ownerId),
    })),
  };
}

function solveMutation(input: ResolverRequestDataV1, options: Readonly<{
  catalog: TrustedCatalogSnapshotDataV1;
  current?: ResolvedResponseDataV1;
  upgradeTargets?: ReadonlySet<string>;
}>): Readonly<{
  rootIntent: ConfigurationRootIntentDataV1;
  closure: ConfigurationResolvedClosureDataV1;
}> {
  const provisional = provisionalRequest(input, options);
  const first = resolveOrThrow(provisional, options.catalog);
  if (options.current && first.core.version !== options.current.core.version) {
    throw new WorkshopConfigurationError(
      'CONFIGURATION_CORE_IMMUTABLE',
      'Core versions use independent Workshop configurations',
    );
  }
  const canonical = canonicalResolvedRequest(input, {
    resolved: first,
    current: options.current,
    upgrade: options.upgradeTargets !== undefined,
  });
  const closure = resolveOrThrow(canonical, options.catalog);
  return Object.freeze({ rootIntent: canonical, closure });
}

function replacement(
  solved: Readonly<{
    rootIntent: ConfigurationRootIntentDataV1;
    closure: ConfigurationResolvedClosureDataV1;
  }>,
  catalogHash: string,
): WorkshopConfigurationReplacement {
  const root = encodeConfigurationRootIntent(solved.rootIntent);
  const closure = encodeConfigurationClosure(solved.closure);
  return Object.freeze({
    coreVersion: solved.closure.core.version,
    cardManifestHash: solved.closure.core.cardManifestHash,
    rootIntentEnvelope: root.envelope,
    rootIntentHash: root.sha256,
    rootIntentBytes: root.byteLength,
    lastValidClosureEnvelope: closure.envelope,
    closureHash: closure.sha256,
    closureBytes: closure.byteLength,
    catalogHash,
    enabledComponentCount: solved.closure.components.filter(({ enabled }) => enabled).length,
    activePackageCount: solved.closure.packages.length,
  });
}

function entryMigrations(
  packageId: string,
  before: ResolvedResponseDataV1 | undefined,
  after: ResolvedResponseDataV1 | undefined,
) {
  const beforeEntries = new Map((before?.entryStates ?? [])
    .filter(({ owner }) => owner.kind === 'package' && owner.id === packageId)
    .map((entry) => [entry.entryId, entry]));
  const afterEntries = new Map((after?.entryStates ?? [])
    .filter(({ owner }) => owner.kind === 'package' && owner.id === packageId)
    .map((entry) => [entry.entryId, entry]));
  return [...new Set([...beforeEntries.keys(), ...afterEntries.keys()])]
    .sort(compareBinary)
    .map((entryId) => {
      const oldEntry = beforeEntries.get(entryId);
      const nextEntry = afterEntries.get(entryId);
      if (oldEntry && nextEntry) return {
        status: 'preserved' as const,
        entryId: nextEntry.entryId,
        kind: nextEntry.kind,
        beforeEnabled: oldEntry.enabled,
        afterEnabled: nextEntry.enabled,
      };
      if (nextEntry) return {
        status: 'added' as const,
        entryId: nextEntry.entryId,
        kind: nextEntry.kind,
        afterEnabled: nextEntry.enabled,
      };
      if (!oldEntry) throw new TypeError('Upgrade entry projection is incomplete');
      return {
        status: 'removed' as const,
        entryId: oldEntry.entryId,
        kind: oldEntry.kind,
        beforeEnabled: oldEntry.enabled,
      };
    });
}

function upgradeChanges(before: ResolvedResponseDataV1, after: ResolvedResponseDataV1) {
  const oldPackages = new Map(before.packages.map((value) => [value.id, value]));
  const newPackages = new Map(after.packages.map((value) => [value.id, value]));
  const changes: ConfigurationUpgradePlanDataV1['changes'] = [];
  for (const packageId of [...new Set([...oldPackages.keys(), ...newPackages.keys()])]
    .sort(compareBinary)) {
    const oldPackage = oldPackages.get(packageId);
    const nextPackage = newPackages.get(packageId);
    const migrations = entryMigrations(packageId, before, after);
    if (!oldPackage && nextPackage) {
      changes.push({
        kind: 'added' as const,
        packageId: nextPackage.id,
        toVersion: nextPackage.version,
        toArtifactSha256: nextPackage.artifactSha256,
        entryMigrations: migrations,
      });
      continue;
    }
    if (oldPackage && !nextPackage) {
      changes.push({
        kind: 'removed' as const,
        packageId: oldPackage.id,
        fromVersion: oldPackage.version,
        fromArtifactSha256: oldPackage.artifactSha256,
        entryMigrations: migrations,
      });
      continue;
    }
    if (
      !oldPackage
      || !nextPackage
      || (
        oldPackage.version === nextPackage.version
        && oldPackage.artifactSha256 === nextPackage.artifactSha256
      )
    ) continue;
    changes.push({
        kind: 'version_changed' as const,
        packageId: nextPackage.id,
        fromVersion: oldPackage.version,
        fromArtifactSha256: oldPackage.artifactSha256,
        toVersion: nextPackage.version,
        toArtifactSha256: nextPackage.artifactSha256,
        entryMigrations: migrations,
    });
  }
  return changes;
}

export function createWorkshopConfigurationService<Transaction>(options: Readonly<{
  repository: WorkshopConfigurationRepository<Transaction>;
  catalog: WorkshopConfigurationCatalogPort<Transaction>;
  presentation: WorkshopConfigurationPresentationPort<Transaction>;
  generateId?: WorkshopConfigurationIdGenerator;
}>): WorkshopConfigurationService<Transaction> {
  const generateId = options.generateId ?? uuidV7;

  async function readOwned(
    actor: WorkshopActor,
    transaction: Transaction,
    configurationId: string,
  ): Promise<DecodedStoredConfiguration> {
    const record = await options.repository.findOwned(
      transaction,
      actor.profileId,
      configurationId,
    );
    if (!record) throw notFound();
    return decode(record);
  }

  async function readModel(
    transaction: Transaction,
    configuration: DecodedStoredConfiguration,
  ): Promise<WorkshopConfigurationReadModelV1> {
    return assertWorkshopConfigurationBrowserResponseSize(
      workshopConfigurationReadModelSchemaV1.parse({
      configuration: detail(configuration),
      presentation: await options.presentation.project(transaction, configuration.closure),
      }),
    );
  }

  async function prepareBaseline(
    transaction: Transaction,
    rawCommand: CreateConfigurationCommandV1 | unknown,
  ) {
    const command = createConfigurationCommandCodec.decode(rawCommand).data;
    const catalog = await options.catalog.readCurrent(transaction);
    const solved = solveMutation(
      createBaselineRootIntent(command.cardDataName, catalog),
      { catalog },
    );
    return Object.freeze({
      solved,
      catalogHash: hashWorkshopTrustedCatalog(catalog),
    });
  }

  async function bootstrapReadModel(
    transaction: Transaction,
    rawCommand: CreateConfigurationCommandV1 | unknown,
  ): Promise<WorkshopConfigurationBootstrapV1> {
    const prepared = await prepareBaseline(transaction, rawCommand);
    return assertWorkshopConfigurationBrowserResponseSize(
      workshopConfigurationBootstrapSchemaV1.parse({
      coreVersion: prepared.solved.closure.core.version,
      cardManifestHash: prepared.solved.closure.core.cardManifestHash,
      rootIntent: configurationRootIntentCodec.encode(prepared.solved.rootIntent),
      lastValidClosure: configurationResolvedClosureCodec.encode(prepared.solved.closure),
      catalogHash: prepared.catalogHash,
      presentation: await options.presentation.project(transaction, prepared.solved.closure),
      }),
    );
  }

  async function makePlan(
    actor: WorkshopActor,
    transaction: Transaction,
    command: PlanConfigurationUpgradeCommandV1,
  ): Promise<ConfigurationUpgradePlanResultV1> {
    const input = planConfigurationUpgradeCommandCodec.decode(command).data;
    const current = await readOwned(actor, transaction, input.configurationId);
    if (current.record.revision !== input.expectedRevision) {
      throw revisionConflict(current.record.revision);
    }
    assertMutableRevision(current.record.revision);
    const currentPackageIds = new Set(current.closure.packages.map(({ id }) => id));
    if (input.packageIds.some((packageId) => !currentPackageIds.has(packageId))) {
      throw new WorkshopConfigurationError(
        'UPGRADE_TARGET_INVALID',
        'Only active packages in the current configuration can be upgraded',
      );
    }
    const catalog = await options.catalog.readCurrent(transaction);
    const catalogHash = hashWorkshopTrustedCatalog(catalog);
    const targets = new Set(input.packageIds);
    const solved = solveMutation(current.rootIntent, {
      catalog,
      current: current.closure,
      upgradeTargets: targets,
    });
    // A plan must never advertise state that the durable per-envelope limits
    // would reject during apply. The plan itself has a separate larger budget
    // because it also carries the complete diff.
    replacement(solved, catalogHash);
    for (const packageId of input.packageIds) {
      const before = current.closure.packages.find(({ id }) => id === packageId);
      const after = solved.closure.packages.find(({ id }) => id === packageId);
      if (!before || !after || !semver.gt(after.version, before.version)) {
        throw new WorkshopConfigurationError(
          'UPGRADE_TARGET_INVALID',
          `No newer compatible release is available for ${packageId}`,
        );
      }
    }
    const changes = upgradeChanges(current.closure, solved.closure);
    if (changes.length === 0) {
      throw new WorkshopConfigurationError(
        'UPGRADE_PLAN_EMPTY',
        'The requested upgrade would not change the configuration',
      );
    }
    const planData = configurationUpgradePlanDataSchemaV1.parse({
      configurationId: current.record.configurationId,
      baseRevision: current.record.revision,
      baseClosureHash: current.record.closureHash,
      catalogHash,
      packageIds: [...input.packageIds].sort(compareBinary),
      changes,
      graphDiff: createConfigurationUpgradeGraphDiff(
        current.closure,
        solved.closure,
        catalog,
      ),
      nextRootIntent: configurationRootIntentCodec.encode(solved.rootIntent),
      nextClosure: configurationResolvedClosureCodec.encode(solved.closure),
    });
    const encoded = encodeConfigurationUpgradePlan(planData);
    return assertWorkshopConfigurationBrowserResponseSize(
      configurationUpgradePlanResultSchemaV1.parse({
      plan: encoded.envelope,
      planHash: encoded.sha256,
      }),
    );
  }

  return Object.freeze({
    async list(actor, transaction, rawQuery = workshopConfigurationListQueryCodec.encode({
      cursor: null,
      limit: DEFAULT_WORKSHOP_CONFIGURATION_LIST_PAGE_SIZE,
    })) {
      const query = workshopConfigurationListQueryCodec.decode(rawQuery).data;
      const page = await options.repository.listOwnedPage(
        transaction,
        actor.profileId,
        {
          after: query.cursor
            ? decodeWorkshopConfigurationListCursor(query.cursor)
            : null,
          limit: query.limit,
        },
      );
      const usage = await options.repository.readOwnedUsage(transaction, actor.profileId);
      return workshopConfigurationListDataSchemaV1.parse({
        configurations: page.records.map(summary),
        nextCursor: page.nextPosition
          ? encodeWorkshopConfigurationListCursor(page.nextPosition)
          : null,
        quota: quotaProjection(usage),
      });
    },

    async get(actor, transaction, configurationId) {
      return readModel(
        transaction,
        await readOwned(actor, transaction, configurationId),
      );
    },

    bootstrap: bootstrapReadModel,

    async create(actor, transaction, rawCommand) {
      assertMutationAllowed(actor);
      const usage = await options.repository.readOwnedUsage(transaction, actor.profileId);
      if (
        usage.activeConfigurationCount >= MAX_WORKSHOP_CONFIGURATIONS_PER_PROFILE
        || usage.persistedEnvelopeBytes
          >= MAX_WORKSHOP_CONFIGURATION_PROFILE_ENVELOPE_BYTES
      ) {
        throw new WorkshopConfigurationError(
          'CONFIGURATION_QUOTA_EXCEEDED',
          'The Workshop configuration profile quota has been reached',
        );
      }
      const prepared = await prepareBaseline(transaction, rawCommand);
      const projection = replacement(prepared.solved, prepared.catalogHash);
      assertWithinQuota({
        activeConfigurationCount: usage.activeConfigurationCount + 1,
        persistedEnvelopeBytes: usage.persistedEnvelopeBytes
          + persistedEnvelopeBytes(projection),
      });
      const record = await options.repository.insert(transaction, {
        configurationId: workshopConfigurationIdSchema.parse(generateId()),
        ownerProfileId: actor.profileId,
        revision: 0,
        ...projection,
      });
      return readModel(transaction, decode(record));
    },

    async patch(actor, transaction, rawCommand) {
      assertMutationAllowed(actor);
      const command = patchConfigurationCommandCodec.decode(rawCommand).data;
      const current = await readOwned(actor, transaction, command.configurationId);
      if (current.record.revision !== command.expectedRevision) {
        throw revisionConflict(current.record.revision);
      }
      assertMutableRevision(current.record.revision);
      const catalog = await options.catalog.readCurrent(transaction);
      const solved = solveMutation(
        configurationRootIntentCodec.decode(command.rootIntent).data,
        { catalog, current: current.closure },
      );
      const next = replacement(solved, hashWorkshopTrustedCatalog(catalog));
      const usage = await options.repository.readOwnedUsage(transaction, actor.profileId);
      assertWithinQuota({
        activeConfigurationCount: usage.activeConfigurationCount,
        persistedEnvelopeBytes: usage.persistedEnvelopeBytes
          - persistedEnvelopeBytes(current.record)
          + persistedEnvelopeBytes(next),
      });
      const updated = await options.repository.replaceIfRevision(transaction, {
        ownerProfileId: actor.profileId,
        configurationId: command.configurationId,
        expectedRevision: command.expectedRevision,
        replacement: next,
      });
      if (!updated) throw revisionConflict();
      return readModel(transaction, decode(updated));
    },

    async delete(actor, transaction, rawCommand) {
      assertMutationAllowed(actor);
      const command = deleteConfigurationCommandCodec.decode(rawCommand).data;
      const current = await readOwned(actor, transaction, command.configurationId);
      if (current.record.revision !== command.expectedRevision) {
        throw revisionConflict(current.record.revision);
      }
      if (!await options.repository.deleteIfRevision(transaction, {
        ownerProfileId: actor.profileId,
        configurationId: command.configurationId,
        expectedRevision: command.expectedRevision,
      })) {
        throw revisionConflict();
      }
      return workshopConfigurationDeletionResultSchemaV1.parse({
        configurationId: command.configurationId,
        deletedRevision: command.expectedRevision,
      });
    },

    async planUpgrade(actor, transaction, rawCommand) {
      assertMutationAllowed(actor);
      const command = planConfigurationUpgradeCommandCodec.decode(rawCommand);
      return makePlan(actor, transaction, command);
    },

    async applyUpgrade(actor, transaction, rawCommand) {
      assertMutationAllowed(actor);
      const command = applyConfigurationUpgradeCommandCodec.decode(rawCommand).data;
      const recomputed = await makePlan(actor, transaction, {
        schemaVersion: 1,
        data: {
          configurationId: command.configurationId,
          expectedRevision: command.expectedRevision,
          packageIds: command.packageIds,
        },
      });
      if (recomputed.planHash !== command.expectedPlanHash) {
        throw new WorkshopConfigurationError(
          'UPGRADE_PLAN_STALE',
          'The Workshop configuration upgrade plan is stale',
        );
      }
      const plan = configurationUpgradePlanDataSchemaV1.parse(recomputed.plan.data);
      const solved = {
        rootIntent: configurationRootIntentCodec.decode(plan.nextRootIntent).data,
        closure: configurationResolvedClosureCodec.decode(plan.nextClosure).data,
      };
      const current = await readOwned(actor, transaction, command.configurationId);
      if (current.record.revision !== command.expectedRevision) {
        throw revisionConflict(current.record.revision);
      }
      const next = replacement(solved, plan.catalogHash);
      const usage = await options.repository.readOwnedUsage(transaction, actor.profileId);
      assertWithinQuota({
        activeConfigurationCount: usage.activeConfigurationCount,
        persistedEnvelopeBytes: usage.persistedEnvelopeBytes
          - persistedEnvelopeBytes(current.record)
          + persistedEnvelopeBytes(next),
      });
      const updated = await options.repository.replaceIfRevision(transaction, {
        ownerProfileId: actor.profileId,
        configurationId: command.configurationId,
        expectedRevision: command.expectedRevision,
        replacement: next,
      });
      if (!updated) throw revisionConflict();
      return readModel(transaction, decode(updated));
    },
  });
}
