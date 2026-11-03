import { describe, expect, it } from 'vitest';

import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualStateV1,
} from './actual-state';
import {
  createLocalPreviewProposalStateV1,
  executeLocalPreviewProposalActionV1,
  type LocalPreviewExactReleaseV1,
  type LocalPreviewProposalStateV1,
} from './proposal';
import { LOCAL_FILE_SNAPSHOT_COVERAGE_V1 } from './local-snapshot';
import {
  evaluateLocalPreviewVerdictV1,
  isLocalPreviewRepairAvailableV1,
  isLocalPreviewVerdictApplicableV1,
} from './verdict';

const PACKAGE_ID = 'dlc:daoyuan.verdict';
const ENTRY_ID = 'entry_01890d57-02d8-7cc1-98a1-123456789abc';
const HASH_A = 'a'.repeat(64);
const HASH_B = 'b'.repeat(64);
const COMPLETE_COVERAGE = Object.freeze({
  primaryWorldbook: true,
  managedWorldbooks: true,
  characterRegexes: true,
  globalRegexes: true,
  presetRegexes: true,
  runtime: true,
  extensions: true,
  regexExecution: true,
  characterScripts: true,
  scriptExecution: true,
});

function actual(overrides: Partial<LocalPreviewActualStateV1> = {}): LocalPreviewActualStateV1 {
  return deepFreezeLocalPreviewValue({
    coverage: LOCAL_FILE_SNAPSHOT_COVERAGE_V1,
    regexExecution: null,
    scriptExecution: null,
    cardContext: 'exact',
    coreVersion: '5.2.0',
    cardManifestHash: `sha256:${'a'.repeat(64)}`,
    closureStatus: 'complete',
    availableComponents: [],
    components: [],
    packages: [],
    diagnostics: [],
    ...overrides,
  }) as LocalPreviewActualStateV1;
}

function withResolution(
  state: LocalPreviewProposalStateV1,
  resolution: LocalPreviewProposalStateV1['resolution'],
): LocalPreviewProposalStateV1 {
  return deepFreezeLocalPreviewValue({ ...state, resolution }) as LocalPreviewProposalStateV1;
}

function actualWithBrokenPackage(): LocalPreviewActualStateV1 {
  const packageDiagnostic = {
    code: 'PACKAGE_RELEASE_ENTRY_MISSING' as const,
    effect: 'blocking' as const,
  };
  return actual({
    closureStatus: 'incomplete',
    packages: [{
      kind: 'package',
      id: PACKAGE_ID,
      packageType: 'dlc',
      installationOwnership: 'manual',
      selectedRelease: {
        version: '1.0.0',
        artifactSha256: HASH_A,
        availability: 'available',
      },
      observedReleases: [{
        version: '1.0.0',
        artifactSha256: HASH_A,
        availability: 'available',
      }],
      entries: [{
        entryId: ENTRY_ID,
        kind: 'regex',
        enabled: null,
        effectiveEnabled: null,
        defaultEnabled: true,
        bindingStatus: 'recognized',
        diagnostics: [packageDiagnostic],
      }],
      diagnostics: [packageDiagnostic],
    }],
    diagnostics: [packageDiagnostic],
  });
}

function exactRelease(
  version = '1.0.0',
  artifactSha256 = HASH_A,
): LocalPreviewExactReleaseV1 {
  return {
    packageId: PACKAGE_ID,
    packageType: 'dlc',
    version,
    artifactSha256,
    entries: [{ entryId: ENTRY_ID, kind: 'regex', defaultEnabled: true }],
  };
}

function resolvedActionPorts(releases: readonly LocalPreviewExactReleaseV1[]) {
  return {
    resolver: {
      resolve: async () => ({
        status: 'resolved' as const,
        components: [],
        packages: releases.map(({ entries: _entries, ...release }) => release),
        diagnosticCodes: [],
      }),
    },
    releaseDefaults: {
      hydrate: async () => ({
        status: 'complete' as const,
        releases: [...releases],
      }),
    },
  };
}

describe('local preview verdict', () => {
  it.each([
    ['valid', true],
    ['valid-with-warnings', true],
    ['invalid', false],
  ] as const)('treats the %s verdict as applicable: %s', (verdict, expected) => {
    expect(isLocalPreviewVerdictApplicableV1({
      status: 'verdict',
      verdict,
    })).toBe(expected);
  });

  it('does not treat an incomplete check as applicable', () => {
    expect(isLocalPreviewVerdictApplicableV1({
      status: 'no-verdict',
      verdict: null,
    })).toBe(false);
    expect(isLocalPreviewVerdictApplicableV1({
      status: 'checking',
      verdict: null,
    })).toBe(false);
  });

  it('offers repair only while a writable exact proposal can change the result', () => {
    const unchecked = createLocalPreviewProposalStateV1(actual());
    const invalid = {
      status: 'verdict' as const,
      verdict: 'invalid' as const,
      reason: null,
      diagnosticCodes: ['DEPENDENCY_MISSING' as const],
    };
    expect(isLocalPreviewRepairAvailableV1({
      state: unchecked,
      verdict: invalid,
      readOnly: false,
    })).toBe(true);
    expect(isLocalPreviewRepairAvailableV1({
      state: withResolution(unchecked, {
        status: 'unsatisfiable',
        diagnosticCodes: ['DEPENDENCY_UNSATISFIABLE'],
        incompleteReason: null,
        reasons: [{
          schemaVersion: 1,
          kind: 'no-versions',
          nodeId: PACKAGE_ID,
          allowedVersions: [],
        }],
      }),
      verdict: invalid,
      readOnly: false,
    })).toBe(false);
    expect(isLocalPreviewRepairAvailableV1({
      state: unchecked,
      verdict: {
        ...invalid,
        diagnosticCodes: ['PREPARED_ENTRY_NOT_UNIQUE'],
      },
      readOnly: false,
    })).toBe(false);

    for (const reason of ['resolution-incomplete', 'closure-incomplete'] as const) {
      expect(isLocalPreviewRepairAvailableV1({
        state: unchecked,
        verdict: {
          status: 'no-verdict',
          verdict: null,
          reason,
          diagnosticCodes: [],
        },
        readOnly: false,
      })).toBe(true);
    }
    expect(isLocalPreviewRepairAvailableV1({
      state: unchecked,
      verdict: invalid,
      readOnly: true,
    })).toBe(false);
  });

  it('returns a V1 warning verdict only after the complete closure is checked', () => {
    const result = evaluateLocalPreviewVerdictV1({
      state: createLocalPreviewProposalStateV1(actual()),
      phase: 'complete',
      closureComplete: true,
    });

    expect(result).toEqual({
      status: 'verdict',
      verdict: 'valid-with-warnings',
      reason: null,
      diagnosticCodes: [],
    });
  });

  it('returns a clean verdict when every Tavern environment capability was captured', () => {
    expect(evaluateLocalPreviewVerdictV1({
      state: createLocalPreviewProposalStateV1(actual({
        coverage: COMPLETE_COVERAGE,
      })),
      phase: 'complete',
      closureComplete: true,
    })).toEqual({
      status: 'verdict',
      verdict: 'valid',
      reason: null,
      diagnosticCodes: [],
    });
  });

  it.each(['globalRegexes', 'presetRegexes'] as const)(
    'withholds a clean verdict while only the %s scope is partly read', (scope) => {
      expect(evaluateLocalPreviewVerdictV1({
        state: createLocalPreviewProposalStateV1(actual({
          coverage: { ...COMPLETE_COVERAGE, [scope]: false },
        })),
        phase: 'complete',
        closureComplete: true,
      })).toMatchObject({ verdict: 'valid-with-warnings', diagnosticCodes: [] });
    },
  );

  it('classifies completed blocking checks as invalid and warnings as non-blocking', () => {
    const state = createLocalPreviewProposalStateV1(actual());
    expect(evaluateLocalPreviewVerdictV1({
      state,
      phase: 'complete',
      closureComplete: true,
      diagnostics: [{ code: 'DEPENDENCY_MISSING' }, { code: 'MODIFIED_LOCAL_CONTENT' }],
    })).toEqual({
      status: 'verdict',
      verdict: 'invalid',
      reason: null,
      diagnosticCodes: ['DEPENDENCY_MISSING', 'MODIFIED_LOCAL_CONTENT'],
    });
  });

  it.each([
    ['checking', 'checking'],
    ['snapshot-expired', 'snapshot-expired'],
    ['cancelled', 'cancelled'],
    ['network-incomplete', 'network-incomplete'],
    ['client-profile-limit-exceeded', 'client-profile-limit-exceeded'],
    ['resolution-incomplete', 'resolution-incomplete'],
  ] as const)('keeps %s operational state verdict-free', (phase, reason) => {
    expect(evaluateLocalPreviewVerdictV1({
      state: createLocalPreviewProposalStateV1(actual()),
      phase,
      closureComplete: true,
    })).toMatchObject({ status: 'no-verdict', verdict: null, reason });
  });

  it('keeps unsupported cards, newer releases, and incomplete closure verdict-free', () => {
    const unsupported = createLocalPreviewProposalStateV1(actual({
      cardContext: 'unsupported-card',
      coreVersion: null,
      cardManifestHash: null,
      diagnostics: [{ code: 'CARD_MANIFEST_NAME_MISMATCH', effect: 'no-verdict' }],
    }));
    expect(evaluateLocalPreviewVerdictV1({
      state: unsupported,
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({ reason: 'unsupported-card', verdict: null });

    const newerRelease = createLocalPreviewProposalStateV1(actual({
      diagnostics: [{ code: 'PACKAGE_RELEASE_NOT_IN_SNAPSHOT', effect: 'no-verdict' }],
    }));
    expect(evaluateLocalPreviewVerdictV1({
      state: newerRelease,
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({ reason: 'package-release-not-in-snapshot', verdict: null });

    expect(evaluateLocalPreviewVerdictV1({
      state: createLocalPreviewProposalStateV1(actual()),
      phase: 'complete',
      closureComplete: false,
    })).toMatchObject({ reason: 'closure-incomplete', verdict: null });
  });

  it('maps cancellation, network, profile, and resolver exhaustion to no-verdict', () => {
    const base = createLocalPreviewProposalStateV1(actual());
    for (const [incompleteReason, expected] of [
      ['cancelled', 'cancelled'],
      ['network-incomplete', 'network-incomplete'],
      ['client-profile-limit-exceeded', 'client-profile-limit-exceeded'],
      ['resource-exhausted', 'resolution-incomplete'],
      ['resolution-incomplete', 'resolution-incomplete'],
    ] as const) {
      const state = withResolution(base, {
        status: 'incomplete',
        diagnosticCodes: [],
        incompleteReason,
      });
      expect(evaluateLocalPreviewVerdictV1({
        state,
        phase: 'complete',
        closureComplete: true,
      })).toMatchObject({ reason: expected, verdict: null });
    }
  });

  it('rejects yanked and withdrawn selections after checks complete', () => {
    for (const availability of ['yanked', 'withdrawn'] as const) {
      const baseline = actual({
        packages: [{
          kind: 'package',
          id: PACKAGE_ID,
          packageType: 'dlc',
          installationOwnership: 'manual',
          selectedRelease: {
            version: '1.0.0',
            artifactSha256: 'b'.repeat(64),
            availability,
          },
          observedReleases: [{
            version: '1.0.0',
            artifactSha256: 'b'.repeat(64),
            availability,
          }],
          entries: [],
          diagnostics: [],
        }],
      });
      expect(evaluateLocalPreviewVerdictV1({
        state: createLocalPreviewProposalStateV1(baseline),
        phase: 'complete',
        closureComplete: true,
      })).toMatchObject({ status: 'verdict', verdict: 'invalid' });
    }
  });

  it.each([
    ['retained optional', false, true, 'invalid'],
    ['removed optional', false, false, 'valid-with-warnings'],
    ['retained required', true, true, 'invalid'],
    ['omitted required', true, false, 'invalid'],
  ] as const)('keeps unavailable-component findings for %s components', (
    _label, required, retained, verdict,
  ) => {
    const diagnostic = {
      code: 'CARD_COMPONENT_SELECTED_UNAVAILABLE' as const,
      effect: 'blocking' as const,
    };
    const baseline = createLocalPreviewProposalStateV1(actual({
      components: [{
        kind: 'component',
        id: 'daoyuan.unavailable',
        version: '5.2.0',
        required,
        entries: [],
        diagnostics: [diagnostic],
      }],
      diagnostics: [diagnostic],
    }));

    expect(evaluateLocalPreviewVerdictV1({
      state: retained ? baseline : { ...baseline, components: [] },
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({ status: 'verdict', verdict });
  });

  it('scopes obsolete package findings after repair, removal, or replacement', async () => {
    const baseline = createLocalPreviewProposalStateV1(actualWithBrokenPackage());
    expect(evaluateLocalPreviewVerdictV1({
      state: baseline,
      phase: 'complete',
      closureComplete: true,
    })).toMatchObject({
      verdict: 'invalid',
      diagnosticCodes: ['PACKAGE_RELEASE_ENTRY_MISSING'],
    });

    const repaired = await executeLocalPreviewProposalActionV1(baseline, {
      actionId: 'repair-broken-package',
      action: { kind: 'repair' },
      ...resolvedActionPorts([exactRelease()]),
    });
    expect(repaired.packages[0]?.entries[0]).toMatchObject({
      editable: true,
      enabled: true,
      source: 'release-default',
    });

    const removed = await executeLocalPreviewProposalActionV1(baseline, {
      actionId: 'remove-broken-package',
      action: { kind: 'remove-package', packageId: PACKAGE_ID },
      ...resolvedActionPorts([]),
    });
    const replaced = await executeLocalPreviewProposalActionV1(baseline, {
      actionId: 'replace-broken-package',
      action: { kind: 'select-exact-release', release: exactRelease('2.0.0', HASH_B) },
      ...resolvedActionPorts([exactRelease('2.0.0', HASH_B)]),
    });

    for (const state of [repaired, removed, replaced]) {
      expect(evaluateLocalPreviewVerdictV1({
        state,
        phase: 'complete',
        closureComplete: true,
      })).toEqual({
        status: 'verdict',
        verdict: 'valid-with-warnings',
        reason: null,
        diagnosticCodes: [],
      });
    }
  });
});
